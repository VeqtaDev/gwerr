/** La communauté servie par `server/`, hébergée où l'on veut. L'adresse vient de community.json. */
import { Refusal, coverOf, safeCover, type Community, type Me, type Work } from './api'

const KEY = 'gwerr.compte'
const OFFLINE = 'La communauté ne répond pas. Vérifie ta connexion, puis réessaie.'
const WHY: Record<string, string> = {
  slow_down: 'Trop d’essais. Attends une minute, puis recommence.',
  bad_email: 'Cette adresse n’est pas valable.',
  mail_failed: 'Le code n’a pas pu partir. Vérifie l’adresse, puis réessaie.',
  bad_code: 'Ce code est faux ou périmé.',
  signed_out: 'Connecte-toi d’abord.',
  no_name: 'Choisis d’abord ton nom.',
  bad_name: 'Choisis un nom de 2 à 30 caractères.',
  name_taken: 'Ce nom est déjà pris.',
  too_big: 'Ce projet dépasse 50 Mo : raccourcis ou retire des fichiers audio.',
  too_many: 'Tu as déjà beaucoup publié aujourd’hui. Reviens demain.',
  no_space: 'Il n’y a plus de place pour ce projet dans la communauté.',
  seller_not_ready: 'Ton compte de vendeur n’est pas encore vérifié par Stripe.',
  shop_closed: 'La vente n’est pas encore ouverte. Tu peux publier gratuitement.',
  already_bought: 'Tu as déjà acheté ce projet.',
  not_for_sale: 'Ce projet n’est plus en vente.',
  own_work: 'C’est ton propre projet.',
  not_bought: 'Achète ce projet pour l’ouvrir.',
  not_found: 'Ce projet n’est plus disponible.',
  already_reported: 'Tu as déjà signalé ce projet.',
}

export function serverCommunity(url: string): Community {
  const token = () => localStorage.getItem(KEY)
  async function ask(method: string, path: string, body?: unknown, wait = 20_000): Promise<Response> {
    const t = token()
    const file = body instanceof ArrayBuffer
    let r: Response
    try {
      r = await fetch(`${url}/v1/${path}`, {
        method, signal: AbortSignal.timeout(wait), body: body === undefined ? undefined : file ? body : JSON.stringify(body),
        headers: { ...(t && { authorization: `Bearer ${t}` }), ...(body !== undefined && { 'content-type': file ? 'application/octet-stream' : 'application/json' }) },
      })
    } catch (e) {
      console.warn('communauté', e)
      throw new Refusal(OFFLINE)
    }
    if (r.ok) return r
    const code = await r.json().then((x) => String(x?.error), () => '')
    // La session a expiré : on l'oublie, pour que la connexion se propose à nouveau.
    if (r.status === 401 && t === token()) localStorage.removeItem(KEY)
    if (!WHY[code]) console.error('communauté', method, path, r.status, code)
    throw new Refusal(WHY[code] ?? OFFLINE)
  }
  const read = async <T>(method: string, path: string, body?: unknown) => {
    const r = await ask(method, path, body)
    try {
      return (await r.json()) as T
    } catch {
      throw new Refusal(OFFLINE)
    }
  }
  const at = (w: Work) => `works/${encodeURIComponent(w.id)}`
  /** Un gros fichier sur une petite connexion prend plusieurs minutes. */
  const LONG = 20 * 60_000
  return {
    me: async () => {
      if (!token()) return null
      try {
        return await read<Me>('GET', 'me')
      } catch (e) {
        if (!token()) return null
        throw e
      }
    },
    sendCode: async (email) => void (await ask('POST', 'code', { email })),
    verify: async (email, code) => {
      const r = await read<{ token: string; me: Me }>('POST', 'verify', { email, code })
      localStorage.setItem(KEY, r.token)
      return r.me
    },
    setName: (name) => read<Me>('PUT', 'me', { name }),
    signOut: async () => {
      // Sur ce PC, on est déconnecté même sans réseau.
      const left = ask('DELETE', 'session').catch(() => {})
      localStorage.removeItem(KEY)
      await left
    },
    list: async ({ query, price, from }) => {
      const rows = await read<Work[]>('GET', `works?${new URLSearchParams({ q: query.trim(), price, from: String(from) })}`)
      return rows.map((w) => ({ ...w, cover: safeCover(w.cover) }))
    },
    previewUrl: async (w) => `${url}/v1/${at(w)}/preview`,
    download: async (w) => {
      const r = await ask('GET', `${at(w)}/file`, undefined, LONG)
      return r.arrayBuffer().then((b) => new Uint8Array(b), () => { throw new Refusal(OFFLINE) })
    },
    buy: async (w) => (await read<{ url: string }>('POST', `${at(w)}/buy`)).url,
    bought: async (w) => !!token() && (await read<{ bought: boolean }>('GET', `${at(w)}/bought`)).bought,
    publish: async (d) => {
      const cover = coverOf(d.project)
      const { id } = await read<{ id: string }>('POST', 'works', { title: d.title, description: d.description, price: d.price, bpm: d.project.bpm, seconds: Math.min(36_000, (cover.beats * 60) / d.project.bpm), cover, previewFrom: d.previewFrom })
      try {
        await ask('PUT', `works/${id}/file`, d.file, LONG)
        await ask('PUT', `works/${id}/preview`, d.preview, LONG)
        await ask('POST', `works/${id}/live`)
      } catch (e) {
        // Rien à moitié publié ne traîne.
        void ask('DELETE', `works/${id}`).catch(() => {})
        throw e
      }
    },
    withdraw: async (w) => void (await ask('DELETE', at(w))),
    report: async (w, reason) => void (await ask('POST', `${at(w)}/report`, { reason })),
    canSell: async () => !!token() && (await read<{ ready: boolean }>('GET', 'seller')).ready,
    sellerPage: async () => (await read<{ url: string }>('POST', 'seller')).url,
  }
}
