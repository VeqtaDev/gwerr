/** Le démarrage : lit les réglages, ouvre la base, écoute. */
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createTransport } from 'nodemailer'
import { createApp, type Env } from './app.ts'
import { openBase } from './db.ts'

const set = (k: string) => process.env[k]?.trim() || undefined
const need = (k: string) => {
  const v = set(k)
  if (!v) {
    console.error(`Il manque ${k} dans le fichier .env : voir server/README.md.`)
    process.exit(1)
  }
  return v
}

const data = set('DATA') ?? '/data'
const files = join(data, 'projets')
const saved = join(data, 'sauvegardes')
for (const d of [files, saved]) mkdirSync(d, { recursive: true })

const url = need('PUBLIC_URL').replace(/\/+$/, '')
const port = Number(set('SMTP_PORT') ?? 465)
const host = need('SMTP_HOST')
const post = createTransport({
  // Hors du PC lui-même, un e-mail ne part jamais en clair.
  host, port, secure: port === 465, requireTLS: port !== 465 && host !== '127.0.0.1',
  auth: set('SMTP_USER') ? { user: need('SMTP_USER'), pass: need('SMTP_PASSWORD') } : undefined,
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
})
const from = need('MAIL_FROM')
const commission = Number(set('COMMISSION_PERCENT') ?? 10)
if (!(commission >= 0 && commission <= 50)) throw new Error('COMMISSION_PERCENT va de 0 à 50.')

const db = openBase(join(data, 'gwerr.db'))
const env: Env = {
  db, files, url, reportTo: set('REPORT_TO'), fetch, now: Date.now,
  mail: async (to, subject, text, html) => void (await post.sendMail({ from, to: { name: '', address: to }, subject, text, html })),
  stripe: set('STRIPE_SECRET_KEY') ? { key: need('STRIPE_SECRET_KEY'), webhookSecret: need('STRIPE_WEBHOOK_SECRET'), commission } : undefined,
}
const app = createApp(env)

/** Une copie de la base par jour, sept gardées. */
function backup() {
  const today = join(saved, `gwerr-${new Date().toISOString().slice(0, 10)}.db`)
  if (existsSync(today)) return
  db.prepare('vacuum into ?').run(today)
  for (const old of readdirSync(saved).filter((n) => /^gwerr-[\d-]{10}\.db$/.test(n)).sort().slice(0, -7)) rmSync(join(saved, old))
}
function hourly() {
  try {
    app.tidy()
    backup()
  } catch (e) {
    console.error('entretien', e)
  }
}
hourly()
setInterval(hourly, 3_600_000).unref()

const server = createServer(async (q, a) => {
  const began = Date.now()
  // Le serveur n'écoute que derrière un proxy, qui ajoute la vraie adresse en dernier.
  const ip = String(q.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() || q.socket.remoteAddress || '?'
  const gone = new AbortController()
  a.on('close', () => gone.abort())
  try {
    const headers = new Headers()
    for (const [k, v] of Object.entries(q.headers)) if (typeof v === 'string') headers.set(k, v)
    const body = q.method === 'GET' || q.method === 'HEAD' || q.method === 'OPTIONS' ? undefined : (Readable.toWeb(q) as ReadableStream)
    const r = await app.handle(new Request(new URL(q.url ?? '/', url), { method: q.method, headers, body, duplex: 'half', signal: gone.signal } as RequestInit), ip)
    // Une demande refusée avant d'être lue en entier : la connexion ne resservira pas.
    if (!q.complete) a.setHeader('connection', 'close')
    a.writeHead(r.status, Object.fromEntries(r.headers))
    if (r.body && q.method !== 'HEAD') await pipeline(Readable.fromWeb(r.body as import('node:stream/web').ReadableStream), a)
    else a.end()
  } catch (e) {
    // Une personne qui ferme Gwerr pendant un envoi n'est pas une panne.
    if (!gone.signal.aborted) console.error('réponse', e)
    if (!a.headersSent) a.writeHead(400)
    a.end()
  }
  // Ni adresse, ni e-mail, ni recherche dans le journal.
  if (q.url !== '/sante') console.log(JSON.stringify({ t: new Date().toISOString(), m: q.method, p: q.url?.split('?')[0], s: a.statusCode, ms: Date.now() - began }))
})
// 50 Mo sur une petite connexion prennent plusieurs minutes.
server.requestTimeout = 20 * 60_000
server.listen(Number(set('PORT') ?? 8787), set('LISTEN') ?? '0.0.0.0', () => console.log(`Communauté Gwerr : ${url}${env.stripe ? '' : ' (vente fermée : pas de clé Stripe)'}`))

for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => {
  server.close(() => { db.close(); process.exit(0) })
  setTimeout(() => process.exit(0), 8_000).unref()
})
