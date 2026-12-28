/** La communauté de Gwerr. Une fonction ordinaire, de la demande à la réponse : testée sans réseau dans test/app.test.ts. */
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { createWriteStream, openAsBlob, rmSync } from 'node:fs'
import { rename, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Base } from './db.ts'
import { buy, sell, webhook } from './shop.ts'

export type Env = {
  db: Base
  /** Dossier des projets et des extraits. */
  files: string
  /** L'adresse publique du serveur, sans barre à la fin. */
  url: string
  mail: (to: string, subject: string, text: string, html?: string) => Promise<void>
  /** Qui prévenir d'un signalement. */
  reportTo?: string
  /** Absent : la vente est fermée, tout le reste marche. */
  stripe?: { key: string; webhookSecret: string; commission: number }
  fetch: typeof fetch
  now: () => number
}
export type Person = { id: string; email: string; name: string | null }
type Work = { id: string; author: string; status: string; cents: number; bytes: number }

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const SESSION = 180 * DAY
const CODE = 15 * MINUTE
const PAGE = 24
const FILE_MAX = 50 * 1024 * 1024
const PREVIEW_MAX = 5 * 1024 * 1024
/** Par personne. */
const SPACE = 2 * 1024 ** 3
/** On garde cette place libre sur le disque, pour que la base puisse toujours écrire. */
const SPARE = 1024 ** 3
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

/** Un refus attendu : l'application traduit `code` en français. */
export class No extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}
// La connexion passe par un jeton, jamais par un cookie : ouvrir à toutes les origines n'expose personne.
const COMMON = { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...COMMON, 'content-type': 'application/json', 'cache-control': 'no-store' } })
const nothing = () => new Response(null, { status: 204, headers: COMMON })
const plain = (text: string) => new Response(text, { headers: { ...COMMON, 'content-type': 'text/plain; charset=utf-8' } })

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const projectPath = (env: Pick<Env, 'files'>, id: string) => join(env.files, `${id}.gwerr`)
export const previewPath = (env: Pick<Env, 'files'>, id: string) => join(env.files, `${id}.wav`)
export function dropFiles(env: Pick<Env, 'files'>, id: string) {
  for (const p of [projectPath(env, id), previewPath(env, id)]) for (const end of ['', '.part']) rmSync(p + end, { force: true })
}

export function createApp(env: Env) {
  const { db } = env
  const get = <T>(sql: string, ...v: (string | number | null)[]) => db.prepare(sql).get(...v) as T | undefined
  const all = <T>(sql: string, ...v: (string | number | null)[]) => db.prepare(sql).all(...v) as T[]
  const run = (sql: string, ...v: (string | number | null)[]) => Number(db.prepare(sql).run(...v).changes)

  /** Fenêtres glissantes, en mémoire : un redémarrage les vide, ce qui ne donne presque rien à un attaquant. */
  const hits = new Map<string, number[]>()
  function limit(key: string, max: number, span: number) {
    const now = env.now()
    const recent = (hits.get(key) ?? []).filter((t) => now - t < span)
    if (recent.length >= max) throw new No(429, 'slow_down')
    hits.set(key, [...recent, now])
  }

  async function body(req: Request): Promise<Record<string, unknown>> {
    let size = 0
    const parts: Uint8Array[] = []
    for await (const chunk of req.body ?? []) {
      size += chunk.length
      if (size > 100_000) throw new No(413, 'too_big')
      parts.push(chunk)
    }
    try {
      const x = JSON.parse(Buffer.concat(parts).toString('utf8'))
      if (x && typeof x === 'object' && !Array.isArray(x)) return x
    } catch { /* refusé juste dessous */ }
    throw new No(400, 'bad_request')
  }
  const text = (x: unknown, min: number, max: number, code = 'bad_request') => {
    const s = typeof x === 'string' ? x.normalize('NFC').trim() : ''
    if ([...s].length < min || [...s].length > max || /[\p{Cc}\p{Bidi_C}]/u.test(s.replaceAll('\n', ''))) throw new No(400, code)
    return s
  }
  const number = (x: unknown, min: number, max: number) => {
    if (typeof x !== 'number' || !(x >= min && x <= max)) throw new No(400, 'bad_request')
    return x
  }
  const email = (x: unknown) => {
    const s = typeof x === 'string' ? x.trim().toLowerCase() : ''
    if (s.length > 254 || !/^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/.test(s)) throw new No(400, 'bad_email')
    return s
  }

  const token = (req: Request) => /^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization') ?? '')?.[1]
  function who(req: Request): Person | null {
    const t = token(req)
    if (!t) return null
    const row = get<Person & { expires: number }>('select p.id, p.email, p.name, s.expires from sessions s join people p on p.id = s.person where s.hash = ? and s.expires > ?', sha(t), env.now())
    if (!row) return null
    // Une session qui sert ne s'arrête pas.
    if (row.expires - env.now() < SESSION / 2) run('update sessions set expires = ? where hash = ?', env.now() + SESSION, sha(t))
    return { id: row.id, email: row.email, name: row.name }
  }
  function signedIn(req: Request): Person {
    const p = who(req)
    if (!p) throw new No(401, 'signed_out')
    return p
  }
  function named(req: Request) {
    const p = signedIn(req)
    if (!p.name) throw new No(409, 'no_name')
    return p
  }

  async function sendCode(req: Request, ip: string) {
    const to = email((await body(req)).email)
    limit(`code ip ${ip}`, 20, 60 * MINUTE)
    limit(`code ${to}`, 1, 45_000)
    limit(`code heure ${to}`, 6, 60 * MINUTE)
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    run('insert into codes (email, hash, expires, tries) values (?, ?, ?, 0) on conflict (email) do update set hash = excluded.hash, expires = excluded.expires, tries = 0', to, sha(`${to} ${code}`), env.now() + CODE)
    try {
      await env.mail(to, `${code} : ton code Gwerr`, `Ton code pour Gwerr : ${code}\n\nIl est valable 15 minutes. Si tu n’as rien demandé, ignore ce message.`,
        `<p>Ton code pour Gwerr :</p><p style="font-size:28px;font-weight:600;letter-spacing:4px">${code}</p><p>Il est valable 15 minutes. Si tu n’as rien demandé, ignore ce message.</p>`)
    } catch (e) {
      console.error('e-mail refusé', e instanceof Error ? e.message : e)
      throw new No(502, 'mail_failed')
    }
    return nothing()
  }
  async function verify(req: Request, ip: string) {
    const b = await body(req)
    const from = email(b.email)
    limit(`essai ip ${ip}`, 40, 60 * MINUTE)
    const row = get<{ hash: string; tries: number }>('select hash, tries from codes where email = ? and expires > ?', from, env.now())
    // Cinq essais par code : deviner un nombre à six chiffres reste hors de portée.
    if (!row || row.tries >= 5) throw new No(400, 'bad_code')
    run('update codes set tries = tries + 1 where email = ?', from)
    if (!timingSafeEqual(Buffer.from(sha(`${from} ${String(b.code).replace(/\s/g, '')}`)), Buffer.from(row.hash))) throw new No(400, 'bad_code')
    run('delete from codes where email = ?', from)
    run('insert into people (id, email, created) values (?, ?, ?) on conflict (email) do nothing', randomUUID(), from, env.now())
    const me = get<Person>('select id, email, name from people where email = ?', from)!
    const t = randomBytes(32).toString('base64url')
    run('insert into sessions (hash, person, expires) values (?, ?, ?)', sha(t), me.id, env.now() + SESSION)
    return json({ token: t, me })
  }
  async function setName(req: Request) {
    const me = signedIn(req)
    const name = text((await body(req)).name, 2, 30, 'bad_name')
    const key = fold(name.normalize('NFKC')).replace(/\s+/g, ' ')
    if (get('select 1 from people where name_key = ? and id <> ?', key, me.id)) throw new No(409, 'name_taken')
    run('update people set name = ?, name_key = ? where id = ?', name, key, me.id)
    return json({ ...me, name })
  }

  function list(req: Request, url: URL) {
    const me = who(req)
    const find = fold(url.searchParams.get('q')?.trim().slice(0, 80) ?? '').replace(/[%_\\]/g, '\\$&')
    const price = url.searchParams.get('price')
    const from = Math.min(100_000, Math.max(0, Number.parseInt(url.searchParams.get('from') ?? '0', 10) || 0))
    const rows = all<Record<string, string | number>>(`
      select w.id, w.title, w.description, w.cents, w.bpm, w.seconds, w.cover, w.preview_from, w.downloads, w.created, w.author, p.name,
        exists (select 1 from purchases b where b.work = w.id and b.buyer = ?) as owned
      from works w join people p on p.id = w.author
      where w.status = 'live' and w.find like ? escape '\\' ${price === 'free' ? 'and w.cents = 0' : price === 'paid' ? 'and w.cents > 0' : ''}
      order by w.created desc, w.id limit ${PAGE} offset ?`, me?.id ?? '', `%${find}%`, from)
    return json(rows.map((w) => ({
      id: w.id, title: w.title, description: w.description, author: { id: w.author, name: w.name }, price: Number(w.cents) / 100, bpm: w.bpm, seconds: w.seconds,
      cover: JSON.parse(String(w.cover)), previewFrom: w.preview_from, downloads: w.downloads, created: new Date(Number(w.created)).toISOString(), owned: !!w.owned,
    })))
  }
  async function draft(req: Request) {
    const me = named(req)
    const b = await body(req)
    const title = text(b.title, 1, 80)
    const description = text(b.description ?? '', 0, 1000)
    const cents = Math.round(number(b.price, 0, 500) * 100)
    if (cents > 0 && cents < 100) throw new No(400, 'bad_request')
    if (cents > 0 && !get('select 1 from sellers where person = ? and ready = 1', me.id)) throw new No(409, 'seller_not_ready')
    const cover = JSON.stringify(b.cover)
    if (!b.cover || typeof b.cover !== 'object' || Array.isArray(b.cover) || cover.length >= 60_000) throw new No(400, 'bad_request')
    const used = get<{ today: number; bytes: number }>('select coalesce(sum(created > ?), 0) as today, coalesce(sum(bytes), 0) as bytes from works where author = ?', env.now() - DAY, me.id)!
    if (used.today >= 20) throw new No(429, 'too_many')
    if (used.bytes >= SPACE) throw new No(409, 'no_space')
    const id = randomUUID()
    run('insert into works (id, author, title, find, description, cents, bpm, seconds, cover, preview_from, created) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, me.id, title, fold(title), description, cents, number(b.bpm, 20, 400), number(b.seconds, 0, 36_000), cover, number(b.previewFrom, 0, 36_000), env.now())
    return json({ id }, 201)
  }
  const own = (id: string, me: Person) => {
    const w = get<Work>('select id, author, status, cents, bytes from works where id = ?', id)
    if (!w || w.author !== me.id || w.status === 'banned') throw new No(404, 'not_found')
    return w
  }
  /** Reçoit un fichier à côté, vérifie sa taille et sa nature, puis le met en place. */
  async function receive(req: Request, id: string, kind: 'project' | 'preview') {
    if (own(id, signedIn(req)).status !== 'draft') throw new No(409, 'already_live')
    const max = kind === 'project' ? FILE_MAX : PREVIEW_MAX
    if (Number(req.headers.get('content-length') ?? 0) > max) throw new No(413, 'too_big')
    if (!req.body) throw new No(400, 'bad_request')
    const disk = await statfs(env.files)
    if (disk.bavail * disk.bsize < SPARE) throw new No(507, 'no_space')
    const path = kind === 'project' ? projectPath(env, id) : previewPath(env, id)
    let size = 0
    let head = Buffer.alloc(0)
    try {
      await pipeline(Readable.fromWeb(req.body as import('node:stream/web').ReadableStream), async function* (source) {
        for await (const chunk of source) {
          size += chunk.length
          if (size > max) throw new No(413, 'too_big')
          if (head.length < 12) head = Buffer.concat([head, chunk]).subarray(0, 12)
          yield chunk
        }
      }, createWriteStream(`${path}.part`))
      const right = kind === 'project' ? head.toString('latin1', 0, 4) === 'PK\x03\x04' : head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WAVE'
      if (!right) throw new No(400, 'bad_file')
      await rename(`${path}.part`, path)
    } catch (e) {
      rmSync(`${path}.part`, { force: true })
      throw e
    }
    return nothing()
  }
  async function goLive(req: Request, id: string) {
    const me = named(req)
    const w = own(id, me)
    if (w.status === 'live') return nothing()
    if (w.status !== 'draft') throw new No(409, 'not_found')
    const sizes = await Promise.all([projectPath(env, id), previewPath(env, id)].map((p) => stat(p).then((s) => s.size, () => 0)))
    if (sizes.includes(0)) throw new No(409, 'missing_files')
    if (w.cents > 0 && !get('select 1 from sellers where person = ? and ready = 1', me.id)) throw new No(409, 'seller_not_ready')
    run("update works set status = 'live', bytes = ?, created = ? where id = ? and status = 'draft'", sizes[0] + sizes[1], env.now(), id)
    return nothing()
  }
  async function download(req: Request, id: string) {
    const me = who(req)
    const w = get<Work>("select id, author, status, cents, bytes from works where id = ? and status not in ('banned', 'draft')", id)
    if (!w) throw new No(404, 'not_found')
    const mine = me && (w.author === me.id || !!get('select 1 from purchases where work = ? and buyer = ?', id, me.id))
    if (!mine && !(w.status === 'live' && w.cents === 0)) throw w.status === 'live' ? new No(403, 'not_bought') : new No(404, 'not_found')
    const file = await openAsBlob(projectPath(env, id)).catch(() => null)
    if (!file) throw new No(404, 'not_found')
    if (me && me.id !== w.author && run('insert into downloads (work, person) values (?, ?) on conflict do nothing', id, me.id)) run('update works set downloads = downloads + 1 where id = ?', id)
    return new Response(file.stream(), { headers: { ...COMMON, 'content-type': 'application/zip', 'content-length': String(file.size), 'content-disposition': 'attachment; filename="projet.gwerr"', 'cache-control': 'private, no-store' } })
  }
  async function preview(req: Request, id: string) {
    const file = get("select 1 from works where id = ? and status = 'live'", id) ? await openAsBlob(previewPath(env, id)).catch(() => null) : null
    if (!file) throw new No(404, 'not_found')
    const headers: Record<string, string> = { ...COMMON, 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=3600', 'cross-origin-resource-policy': 'cross-origin' }
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
    if (!range || (!range[1] && !range[2])) return new Response(file.stream(), { headers: { ...headers, 'content-length': String(file.size) } })
    const start = range[1] ? Number(range[1]) : Math.max(0, file.size - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(file.size - 1, Number(range[2])) : file.size - 1
    if (start > end) return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${file.size}` } })
    return new Response(file.slice(start, end + 1).stream(), { status: 206, headers: { ...headers, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${file.size}` } })
  }
  function withdraw(req: Request, id: string) {
    own(id, signedIn(req))
    // Les fichiers restent : ceux qui l'ont acheté y ont droit, et son auteur aussi.
    run("update works set status = 'removed' where id = ? and status in ('draft', 'live')", id)
    return nothing()
  }
  async function report(req: Request, id: string) {
    const me = signedIn(req)
    limit(`signaler ${me.id}`, 10, 60 * MINUTE)
    const reason = text((await body(req)).reason, 3, 1000)
    const w = get<{ title: string; author: string }>("select title, author from works where id = ? and status = 'live'", id)
    if (!w || w.author === me.id) throw new No(404, 'not_found')
    if (!run('insert into reports (work, person, reason, created) values (?, ?, ?, ?) on conflict do nothing', id, me.id, reason, env.now())) throw new No(409, 'already_reported')
    // Le signalement est gardé : un e-mail qui ne part pas ne le perd pas.
    if (env.reportTo) void env.mail(env.reportTo, `Gwerr : projet signalé, « ${w.title} »`, `Projet : ${w.title}\nNuméro : ${id}\nMotif : ${reason}\n\nPour le retirer : docker compose exec gwerr node src/admin.ts bannir ${id}`).catch((e) => console.error('e-mail de signalement', e?.message))
    return nothing()
  }

  async function route(req: Request, ip: string): Promise<Response> {
    const url = new URL(req.url)
    const [, v, what, id, part, more] = url.pathname.split('/')
    const is = (method: string, ...path: (string | undefined)[]) => req.method === method && path[0] === what && path[1] === id && path[2] === part && more === undefined
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...COMMON, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-max-age': '86400' } })
    if (req.method === 'GET' && url.pathname === '/') return plain('Le serveur de la communauté Gwerr marche.')
    // La page où Stripe renvoie : du texte, l'application fait le reste.
    if (req.method === 'GET' && url.pathname === '/fini') return plain('C’est fini ici. Tu peux fermer cette page et retourner dans Gwerr.')
    if (req.method === 'GET' && url.pathname === '/sante') return get('select 1') ? plain('ok') : plain('')
    if (v !== 'v1') throw new No(404, 'not_found')
    limit(`tout ${ip}`, 600, MINUTE)

    if (is('POST', 'code')) return sendCode(req, ip)
    if (is('POST', 'verify')) return verify(req, ip)
    if (is('GET', 'me')) return json(signedIn(req))
    if (is('PUT', 'me')) return setName(req)
    if (is('DELETE', 'session')) {
      const t = token(req)
      if (t) run('delete from sessions where hash = ?', sha(t))
      return nothing()
    }
    if (is('GET', 'works')) return list(req, url)
    if (is('POST', 'works')) return draft(req)
    if (is('GET', 'seller')) return json({ ready: !!get('select 1 from sellers where person = ? and ready = 1', signedIn(req).id) })
    if (is('POST', 'seller')) return json({ url: await sell(env, named(req)) })
    if (is('POST', 'stripe')) return webhook(env, req)

    if (what !== 'works' || !UUID.test(id ?? '')) throw new No(404, 'not_found')
    if (is('PUT', 'works', id, 'file')) return receive(req, id, 'project')
    if (is('PUT', 'works', id, 'preview')) return receive(req, id, 'preview')
    if (is('POST', 'works', id, 'live')) return goLive(req, id)
    if (is('GET', 'works', id, 'file')) return download(req, id)
    if (is('GET', 'works', id, 'preview')) return preview(req, id)
    if (is('POST', 'works', id, 'buy')) return json({ url: await buy(env, named(req), id) })
    if (is('GET', 'works', id, 'bought')) return json({ bought: !!get('select 1 from purchases where work = ? and buyer = ?', id, signedIn(req).id) })
    if (is('POST', 'works', id, 'report')) return report(req, id)
    if (is('DELETE', 'works', id)) return withdraw(req, id)
    throw new No(404, 'not_found')
  }

  /** Une fois par heure : ce qui est périmé s'en va. */
  function tidy() {
    const now = env.now()
    run('delete from codes where expires < ?', now)
    run('delete from sessions where expires < ?', now)
    for (const { id } of all<{ id: string }>("select id from works where status = 'draft' and created < ?", now - DAY)) {
      dropFiles(env, id)
      run("delete from works where id = ? and status = 'draft'", id)
    }
    for (const [k, times] of hits) if (now - times.at(-1)! > 60 * MINUTE) hits.delete(k)
  }

  return {
    tidy,
    async handle(req: Request, ip: string): Promise<Response> {
      try {
        return await route(req, ip)
      } catch (e) {
        if (e instanceof No) return json({ error: e.message }, e.status)
        // Le détail reste ici ; l'application apprend seulement que ça n'a pas marché.
        console.error(req.method, new URL(req.url).pathname, e)
        return json({ error: 'server' }, 500)
      }
    },
  }
}
