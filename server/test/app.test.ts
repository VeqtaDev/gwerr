/** Tout le parcours de la communauté, sur une vraie base et de vrais fichiers. Seuls l'e-mail et Stripe sont imités. */
import { createHmac } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { forget } from '../src/admin.ts'
import { createApp, type Env } from '../src/app.ts'
import { openBase } from '../src/db.ts'

const open: (() => void)[] = []
afterEach(() => { for (const f of open.splice(0)) f() })

function world(answers: Record<string, unknown> = {}) {
  const files = mkdtempSync(join(tmpdir(), 'gwerr-commu-'))
  const db = openBase(':memory:')
  open.push(() => { db.close(); rmSync(files, { recursive: true, force: true }) })
  const w = { now: 1_800_000_000_000, mails: [] as { to: string; text: string }[], calls: [] as { url: string; form: URLSearchParams }[], mailWorks: true }
  const env: Env = {
    db, files, url: 'https://c.exemple.fr', reportTo: 'moi@exemple.fr', now: () => w.now,
    stripe: { key: 'sk', webhookSecret: 'whsec, whsec2', commission: 10 },
    mail: async (to, _subject, text) => { if (!w.mailWorks) throw new Error('refusé'); w.mails.push({ to, text }) },
    fetch: (async (url: string, init: RequestInit) => {
      w.calls.push({ url, form: init.body as URLSearchParams })
      return Response.json(Object.entries({ 'checkout/sessions': { url: 'https://checkout.stripe.com/x' }, account_links: { url: 'https://connect.stripe.com/x' }, accounts: { id: 'acct_1' }, ...answers }).find(([k]) => url.includes(k))?.[1] ?? {})
    }) as typeof fetch,
  }
  const app = createApp(env)
  let ip = 0
  const call = async (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) => {
    const raw = body instanceof Uint8Array || typeof body === 'string'
    const r = await app.handle(new Request(`https://c.exemple.fr${path}`, { method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...headers }, body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body) }), headers.ip ?? `ip${ip++}`)
    return { status: r.status, headers: r.headers, data: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }
  }
  const join_ = async (name: string) => {
    const email = `${name.toLowerCase()}@exemple.fr`
    w.now += 60_000
    expect((await call('POST', '/v1/code', { email })).status).toBe(204)
    const code = /\d{6}/.exec(w.mails.at(-1)!.text)![0]
    const { data } = await call('POST', '/v1/verify', { email, code })
    expect((await call('PUT', '/v1/me', { name }, data.token)).status).toBe(200)
    return { token: data.token as string, id: data.me.id as string }
  }
  const event = (type: string, object: object, secret = 'whsec', t = w.now / 1000) => {
    const body = JSON.stringify({ type, data: { object } })
    return call('POST', '/v1/stripe', body, undefined, { 'stripe-signature': `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}` })
  }
  const seller = (id: string) => db.prepare("insert into sellers (person, account, ready) values (?, 'acct_1', 1)").run(id)
  return { w, db, files, app, call, join: join_, event, seller, env }
}
type World = ReturnType<typeof world>
const FILE = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(500, 7)])
const SOUND = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE', 'latin1'), Buffer.alloc(988, 1)])
const META = { title: 'Nuit d’été', description: '', price: 0, bpm: 120, seconds: 60, cover: { beats: 4, tracks: [] }, previewFrom: 0 }
async function publish({ call }: World, token: string, meta: object = {}) {
  const made = await call('POST', '/v1/works', { ...META, ...meta }, token)
  expect(made.status).toBe(201)
  const id = made.data.id as string
  expect((await call('PUT', `/v1/works/${id}/file`, FILE, token)).status).toBe(204)
  expect((await call('PUT', `/v1/works/${id}/preview`, SOUND, token)).status).toBe(204)
  expect((await call('POST', `/v1/works/${id}/live`, undefined, token)).status).toBe(204)
  return id
}

test('se connecter : un code par e-mail, cinq essais, un quart d’heure, une fois', async () => {
  const { w, call } = world()
  const email = 'Anna@Exemple.fr'
  const ask = async () => { w.now += 60_000; await call('POST', '/v1/code', { email }); return /\d{6}/.exec(w.mails.at(-1)!.text)![0] }
  const enter = (code: string) => call('POST', '/v1/verify', { email, code })
  const code = await ask()
  expect((await call('POST', '/v1/code', { email })).status).toBe(429)
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 5; i++) expect((await enter(wrong)).data.error).toBe('bad_code')
  expect((await enter(code)).data.error).toBe('bad_code')
  const second = await ask()
  w.now += 16 * 60_000
  expect((await enter(second)).status).toBe(400)
  const third = await ask()
  const { data } = await enter(third)
  expect(data.me).toMatchObject({ email: 'anna@exemple.fr', name: null })
  expect((await enter(third)).status).toBe(400)
  expect((await call('GET', '/v1/me', undefined, data.token)).data.id).toBe(data.me.id)
  await call('DELETE', '/v1/session', undefined, data.token)
  expect((await call('GET', '/v1/me', undefined, data.token)).status).toBe(401)
  for (const bad of ['', 'a@b', 'a b@c.fr', 'a@c.fr\nBcc: x@y.fr', 'a@b.fr,c@d.fr']) expect((await call('POST', '/v1/code', { email: bad })).data.error).toBe('bad_email')
  w.mailWorks = false
  w.now += 60_000
  expect((await call('POST', '/v1/code', { email })).data.error).toBe('mail_failed')
})

test('une adresse internet ne peut pas arroser tout le monde de codes', async () => {
  const { call } = world()
  const sent = await Promise.all(Array.from({ length: 25 }, (_, i) => call('POST', '/v1/code', { email: `p${i}@exemple.fr` }, undefined, { ip: 'x' })))
  expect(sent.filter((r) => r.status === 204)).toHaveLength(20)
})

test('les noms : bornés, et deux personnes ne se ressemblent pas', async () => {
  const t = world()
  await t.join('Cléo')
  const b = await t.join('Bilal')
  const rename = async (name: unknown) => (await t.call('PUT', '/v1/me', { name }, b.token)).data
  for (const n of ['cleo', 'CLÉO ', ' cléo']) expect((await rename(n)).error).toBe('name_taken')
  for (const n of ['x', '', 'a'.repeat(31), 'A\u202Ebc', 4]) expect((await rename(n)).error).toBe('bad_name')
  expect((await rename('bilal')).name).toBe('bilal')
})

test('publier un projet gratuit : visible, cherché sans accents, téléchargé, compté une fois par personne', async () => {
  const t = world()
  const anna = await t.join('Anna'), bilal = await t.join('Bilal')
  const id = await publish(t, anna.token)
  const find = async (q: string, token?: string) => (await t.call('GET', `/v1/works?q=${encodeURIComponent(q)}`, undefined, token)).data
  expect(await find('ETE')).toMatchObject([{ id, title: 'Nuit d’été', author: { name: 'Anna' }, price: 0, downloads: 0, owned: false }])
  expect(await find('%')).toHaveLength(0)
  for (const who of [undefined, bilal.token, bilal.token, anna.token]) {
    const r = await t.call('GET', `/v1/works/${id}/file`, undefined, who)
    expect(r.data.equals(FILE)).toBe(true)
  }
  expect((await find(''))[0].downloads).toBe(1)
  const part = await t.call('GET', `/v1/works/${id}/preview`, undefined, undefined, { range: 'bytes=0-11' })
  expect([part.status, part.headers.get('content-range'), part.data.length]).toEqual([206, 'bytes 0-11/1000', 12])
  await t.call('DELETE', `/v1/works/${id}`, undefined, anna.token)
  expect(await find('')).toHaveLength(0)
  expect((await t.call('GET', `/v1/works/${id}/file`)).status).toBe(404)
})

test('personne n’agit à la place d’un autre, ni sur un fichier déjà en ligne', async () => {
  const t = world()
  const anna = await t.join('Anna'), bilal = await t.join('Bilal')
  const id = await publish(t, anna.token)
  const draft = (await t.call('POST', '/v1/works', META, anna.token)).data.id
  expect((await t.call('DELETE', `/v1/works/${id}`, undefined, bilal.token)).status).toBe(404)
  expect((await t.call('PUT', `/v1/works/${draft}/file`, FILE, bilal.token)).status).toBe(404)
  expect((await t.call('PUT', `/v1/works/${id}/file`, FILE, anna.token)).data.error).toBe('already_live')
  expect((await t.call('GET', `/v1/works/${draft}/file`, undefined, anna.token)).status).toBe(404)
  for (const [m, p] of [['POST', '/v1/works'], ['PUT', '/v1/me'], ['GET', '/v1/seller'], ['POST', '/v1/seller'], ['DELETE', `/v1/works/${id}`], ['POST', `/v1/works/${id}/buy`], ['GET', `/v1/works/${id}/bought`], ['POST', `/v1/works/${id}/report`], ['PUT', `/v1/works/${draft}/file`]] as const)
    expect((await t.call(m, p, m === 'GET' || m === 'DELETE' ? undefined : {})).status, `${m} ${p}`).toBe(401)
  for (const p of ['/v1/works/../../etc/passwd', '/v1/works/%2e%2e%2fgwerr.db/file', '/v1/works/x/file', '/v1/rien', '/autre']) expect((await t.call('GET', p)).status).toBe(404)
})

test('un brouillon incomplet, un faux fichier ou des valeurs folles ne passent pas', async () => {
  const t = world()
  const { token } = await t.join('Anna')
  const id = (await t.call('POST', '/v1/works', META, token)).data.id
  expect((await t.call('POST', `/v1/works/${id}/live`, undefined, token)).data.error).toBe('missing_files')
  expect((await t.call('PUT', `/v1/works/${id}/file`, Buffer.from('MZ virus'), token)).data.error).toBe('bad_file')
  expect((await t.call('PUT', `/v1/works/${id}/preview`, FILE, token)).data.error).toBe('bad_file')
  expect((await t.call('PUT', `/v1/works/${id}/preview`, Buffer.concat([SOUND, Buffer.alloc(6_000_000)]), token)).status).toBe(413)
  expect(readdirSync(t.files)).toEqual([])
  for (const bad of [{ title: ' ' }, { title: 'a'.repeat(81) }, { bpm: 0 }, { bpm: '120' }, { seconds: -1 }, { cover: [] }, { cover: { x: 'a'.repeat(60_000) } }, { price: 0.5 }, { price: -4 }, { price: 501 }, { previewFrom: null }])
    expect((await t.call('POST', '/v1/works', { ...META, ...bad }, token)).status, JSON.stringify(bad).slice(0, 40)).toBe(400)
  expect((await t.call('POST', '/v1/works', 'pas du json', token)).status).toBe(400)
  expect((await t.call('POST', '/v1/works', 'x'.repeat(200_000), token)).status).toBe(413)
  // Un jour plus tard, le brouillon abandonné est effacé.
  await t.call('PUT', `/v1/works/${id}/file`, FILE, token)
  t.w.now += 25 * 3_600_000
  t.app.tidy()
  expect(readdirSync(t.files)).toEqual([])
  expect(t.db.prepare('select count(*) as n from works').get()).toEqual({ n: 0 })
})

test('vendre et acheter : le prix vient de la base, la commission est retenue, seul Stripe donne le projet', async () => {
  const t = world()
  const anna = await t.join('Anna'), bilal = await t.join('Bilal'), cleo = await t.join('Cleo')
  expect((await t.call('POST', '/v1/works', { ...META, price: 4.99 }, anna.token)).data.error).toBe('seller_not_ready')
  expect((await t.call('POST', '/v1/seller', undefined, anna.token)).data.url).toContain('connect.stripe.com')
  await t.call('POST', '/v1/seller', undefined, anna.token)
  expect(t.w.calls.filter((c) => c.url.endsWith('/v1/accounts'))).toHaveLength(1)
  expect((await t.call('GET', '/v1/seller', undefined, anna.token)).data.ready).toBe(false)
  await t.event('account.updated', { id: 'acct_1', charges_enabled: true, payouts_enabled: true }, 'whsec2')
  expect((await t.call('GET', '/v1/seller', undefined, anna.token)).data.ready).toBe(true)

  const id = await publish(t, anna.token, { price: 4.99 })
  const get = async (token?: string) => (await t.call('GET', `/v1/works/${id}/file`, undefined, token)).status
  expect([await get(), await get(bilal.token), await get(anna.token)]).toEqual([403, 403, 200])
  expect((await t.call('POST', `/v1/works/${id}/buy`, undefined, anna.token)).data.error).toBe('own_work')
  expect((await t.call('POST', `/v1/works/${id}/buy`, { price: 1 }, bilal.token)).data.url).toContain('checkout.stripe.com')
  expect(Object.fromEntries(t.w.calls.at(-1)!.form)).toMatchObject({ 'line_items[0][price_data][unit_amount]': '499', 'payment_intent_data[application_fee_amount]': '50', 'payment_intent_data[transfer_data][destination]': 'acct_1', 'metadata[work]': id, 'metadata[buyer]': bilal.id })

  const paid = { id: 'cs_1', payment_status: 'paid', amount_total: 499, payment_intent: 'pi_1', metadata: { work: id, buyer: bilal.id } }
  expect((await t.event('checkout.session.completed', paid, 'autre')).status).toBe(400)
  expect((await t.event('checkout.session.completed', paid, 'whsec', t.w.now / 1000 - 3600)).status).toBe(400)
  await t.event('checkout.session.completed', { ...paid, payment_status: 'unpaid' })
  expect(await get(bilal.token)).toBe(403)
  // Stripe répète ses messages : un seul achat, aucun remboursement.
  for (let i = 0; i < 2; i++) expect((await t.event('checkout.session.completed', paid)).status).toBe(200)
  expect([await get(bilal.token), await get(cleo.token)]).toEqual([200, 403])
  expect(t.w.calls.some((c) => c.url.includes('refunds'))).toBe(false)
  expect((await t.call('GET', `/v1/works/${id}/bought`, undefined, bilal.token)).data.bought).toBe(true)
  expect((await t.call('GET', '/v1/works', undefined, bilal.token)).data[0].owned).toBe(true)
  expect((await t.call('POST', `/v1/works/${id}/buy`, undefined, bilal.token)).data.error).toBe('already_bought')
  // Payé deux fois : le second paiement est rendu, le premier achat reste.
  await t.event('checkout.session.completed', { ...paid, id: 'cs_2', payment_intent: 'pi_2' })
  expect(Object.fromEntries(t.w.calls.at(-1)!.form)).toMatchObject({ payment_intent: 'pi_2', reverse_transfer: 'true' })
  await t.event('charge.refunded', { refunded: true, payment_intent: 'pi_2' })
  // Retiré de la vente, il reste à ceux qui l'ont payé.
  await t.call('DELETE', `/v1/works/${id}`, undefined, anna.token)
  expect([await get(), await get(bilal.token)]).toEqual([404, 200])
  await t.event('charge.refunded', { refunded: true, payment_intent: 'pi_1' })
  expect(await get(bilal.token)).toBe(404)
})

test('sans clé Stripe, le gratuit marche et la vente dit qu’elle est fermée', async () => {
  const t = world()
  t.env.stripe = undefined
  const { token } = await t.join('Anna')
  await publish(t, token)
  expect((await t.call('POST', '/v1/seller', undefined, token)).data.error).toBe('shop_closed')
  expect((await t.event('account.updated', {})).status).toBe(400)
})

test('signaler prévient, une fois par personne ; un projet banni ne revient pas', async () => {
  const t = world()
  const anna = await t.join('Anna'), bilal = await t.join('Bilal')
  const id = await publish(t, anna.token)
  const report = (token: string) => t.call('POST', `/v1/works/${id}/report`, { reason: 'C’est mon morceau' }, token)
  expect([(await report(bilal.token)).status, (await report(bilal.token)).status, (await report(anna.token)).status]).toEqual([204, 409, 404])
  expect(t.w.mails.at(-1)).toMatchObject({ to: 'moi@exemple.fr' })
  t.db.prepare("update works set status = 'banned' where id = ?").run(id)
  expect((await t.call('POST', `/v1/works/${id}/live`, undefined, anna.token)).status).toBe(404)
  expect((await t.call('GET', `/v1/works/${id}/file`, undefined, anna.token)).status).toBe(404)
  expect((await t.call('GET', `/v1/works/${id}/preview`)).status).toBe(404)
})

test('effacer un compte : tout part, sauf ce que d’autres ont acheté', async () => {
  const t = world()
  const anna = await t.join('Anna'), bilal = await t.join('Bilal')
  t.seller(anna.id)
  const free = await publish(t, anna.token), sold = await publish(t, anna.token, { price: 5 })
  await t.event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid', amount_total: 500, payment_intent: 'pi_1', metadata: { work: sold, buyer: bilal.id } })
  await t.call('GET', `/v1/works/${free}/file`, undefined, bilal.token)
  expect(forget(t.db, t.files, 'ANNA@exemple.fr')).toBe(true)
  expect(readdirSync(t.files).sort()).toEqual([`${sold}.gwerr`, `${sold}.wav`])
  expect((await t.call('GET', '/v1/me', undefined, anna.token)).status).toBe(401)
  expect((await t.call('GET', '/v1/works')).data).toEqual([])
  expect((await t.call('GET', `/v1/works/${sold}/file`, undefined, bilal.token)).status).toBe(200)
  expect(JSON.stringify(t.db.prepare('select * from people').all())).not.toMatch(/anna/i)
  expect(forget(t.db, t.files, 'anna@exemple.fr')).toBe(false)
})
