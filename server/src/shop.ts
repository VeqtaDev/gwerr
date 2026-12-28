/** Acheter et vendre avec Stripe. Le prix, l'acheteur et l'état du vendeur viennent toujours de la base ou de Stripe, jamais de l'application. */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { No, json, type Env, type Person } from './app.ts'

async function stripe<T>(env: Env, path: string, form: Record<string, string>, key?: string): Promise<T> {
  if (!env.stripe) throw new No(409, 'shop_closed')
  const r = await env.fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${env.stripe.key}`, 'content-type': 'application/x-www-form-urlencoded', ...(key ? { 'idempotency-key': key } : {}) },
  })
  const body = (await r.json()) as T & { error?: { message?: string } }
  if (!r.ok) throw new Error(`stripe ${path} ${r.status} : ${body?.error?.message}`)
  return body
}

export async function buy(env: Env, buyer: Person, id: string): Promise<string> {
  const work = env.db.prepare("select w.title, w.cents, w.author, s.account from works w left join sellers s on s.person = w.author and s.ready = 1 where w.id = ? and w.status = 'live' and w.cents > 0").get(id) as { title: string; cents: number; author: string; account: string | null } | undefined
  if (!work) throw new No(404, 'not_for_sale')
  if (work.author === buyer.id) throw new No(409, 'own_work')
  if (env.db.prepare('select 1 from purchases where work = ? and buyer = ?').get(id, buyer.id)) throw new No(409, 'already_bought')
  if (!work.account || !env.stripe) throw new No(409, 'not_for_sale')
  const back = `${env.url}/fini`
  const session = await stripe<{ url: string }>(env, 'checkout/sessions', {
    mode: 'payment', success_url: back, cancel_url: back, client_reference_id: buyer.id,
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'eur', 'line_items[0][price_data][unit_amount]': String(work.cents), 'line_items[0][price_data][product_data][name]': work.title,
    'payment_intent_data[transfer_data][destination]': work.account, 'payment_intent_data[application_fee_amount]': String(Math.round((work.cents * env.stripe.commission) / 100)),
    'metadata[work]': id, 'metadata[buyer]': buyer.id,
  }, `buy-${id}-${buyer.id}-${work.cents}-${Math.floor(env.now() / 600_000)}`)
  return session.url
}

/** Ouvre ou reprend l'inscription du vendeur chez Stripe. Gwerr ne voit jamais son identité ni son compte bancaire. */
export async function sell(env: Env, person: Person): Promise<string> {
  let account = (env.db.prepare('select account from sellers where person = ?').get(person.id) as { account: string } | undefined)?.account
  if (!account) {
    account = (await stripe<{ id: string }>(env, 'accounts', { type: 'express', 'capabilities[transfers][requested]': 'true', 'capabilities[card_payments][requested]': 'true', 'metadata[person]': person.id }, `seller-${person.id}`)).id
    env.db.prepare('insert into sellers (person, account) values (?, ?) on conflict do nothing').run(person.id, account)
  }
  const back = `${env.url}/fini`
  return (await stripe<{ url: string }>(env, 'account_links', { account, type: 'account_onboarding', refresh_url: back, return_url: back })).url
}

/** Vérifie la signature de Stripe (HMAC-SHA256, cinq minutes de validité). */
export function signed(body: string, header: string | null, secret: string, now: number): boolean {
  const parts = (header ?? '').split(',').map((p) => p.split('='))
  const time = Number(parts.find(([k]) => k === 't')?.[1])
  if (!secret || !time || Math.abs(now / 1000 - time) > 300) return false
  const good = createHmac('sha256', secret).update(`${time}.${body}`).digest()
  return parts.some(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '') && timingSafeEqual(Buffer.from(v, 'hex'), good))
}

export async function webhook(env: Env, req: Request): Promise<Response> {
  if (Number(req.headers.get('content-length') ?? 0) > 1_000_000) throw new No(413, 'too_big')
  const body = await req.text()
  // Stripe donne une clé par destination : une pour Gwerr, une pour les comptes des vendeurs.
  if (!env.stripe?.webhookSecret.split(',').some((key) => signed(body, req.headers.get('stripe-signature'), key.trim(), env.now()))) throw new No(400, 'bad_signature')
  const event = JSON.parse(body)
  const o = event.data.object
  switch (event.type) {
    // Certains moyens de paiement confirment plus tard : les deux événements comptent, l'achat ne s'écrit qu'une fois.
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (o.payment_status === 'paid' && o.metadata?.work && o.metadata?.buyer) {
        env.db.prepare('insert into purchases (work, buyer, cents, session, payment, created) values (?, ?, ?, ?, ?, ?) on conflict do nothing').run(o.metadata.work, o.metadata.buyer, o.amount_total, o.id, o.payment_intent, env.now())
        // Deux pages de paiement ouvertes, toutes deux payées : la seconde est rendue en entier.
        const kept = env.db.prepare('select session from purchases where work = ? and buyer = ?').get(o.metadata.work, o.metadata.buyer) as { session: string } | undefined
        if (kept && kept.session !== o.id) await stripe(env, 'refunds', { payment_intent: o.payment_intent, reverse_transfer: 'true', refund_application_fee: 'true' }, `twice-${o.id}`)
      }
      break
    case 'charge.refunded':
      if (o.refunded && o.payment_intent) env.db.prepare('delete from purchases where payment = ?').run(o.payment_intent)
      break
    case 'account.updated':
      env.db.prepare('update sellers set ready = ? where account = ?').run(o.charges_enabled && o.payouts_enabled ? 1 : 0, o.id)
      break
  }
  return json({ received: true })
}
