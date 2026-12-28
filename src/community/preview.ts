/** Des projets d'exemple pour l'aperçu dans un navigateur. Rien n'est envoyé, rien n'est vendu. */
import { demoProject } from '@/project/demo'
import { silence } from '@/lib/preview'
import { Refusal, coverOf, type Community, type Me, type Work } from './api'

const only = () => { throw new Refusal('Disponible seulement dans l’application Gwerr.') }

export function previewCommunity(): Community {
  let me: Me | null = null
  const p = demoProject()
  const work = (i: number, title: string, price: number, keep: number[], bpm: number, description: string): Work => ({
    id: String(i), title, description, author: { id: `e${i % 3}`, name: `Exemple ${(i % 3) + 1}` }, price, bpm, seconds: (64 * 60) / bpm, previewFrom: 0, downloads: 0, created: new Date(Date.now() - i * 86_400_000).toISOString(), owned: false,
    cover: coverOf({ ...p, tracks: p.tracks.filter((_, k) => keep.includes(k)).map((t, k) => ({ ...t, clips: t.clips.map((c) => ({ ...c, start: c.start + ((i * 4 * k) % 12) })) })) }),
  })
  const works = [
    work(1, 'Projet d’exemple gratuit', 0, [0, 1, 2, 3], 92, 'Voici à quoi ressemble la fiche d’un projet donné à la communauté.'),
    work(2, 'Projet d’exemple payant', 4.99, [0, 1, 2, 4], 124, 'Un projet vendu : on écoute l’extrait avant d’acheter.'),
    work(3, 'Boucle d’exemple', 0, [0, 1], 140, ''),
    work(4, 'Nappes d’exemple', 12, [2, 4, 3], 70, ''),
  ]
  return {
    me: async () => me,
    sendCode: async () => {},
    verify: async (email) => (me = { id: 'moi', email, name: null }),
    setName: async (name) => (me = { ...me!, name }),
    signOut: async () => void (me = null),
    list: async ({ query, price, from }) => (from ? [] : works.filter((w) => w.title.toLowerCase().includes(query.trim().toLowerCase()) && (price === 'all' || (price === 'free') === !w.price))),
    previewUrl: async () => silence(),
    download: only, buy: only, bought: async () => false, publish: only, withdraw: only, report: only, canSell: async () => false, sellerPage: only,
  }
}
