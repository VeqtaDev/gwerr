import { create } from 'zustand'
import { native } from '@/lib/engine'
import address from '../../community.json'
import type { Community, Me } from './api'

/** `VITE_COMMUNITY_URL` sert aux essais : un serveur sur ce PC, sans toucher à community.json. */
const url = ((import.meta.env.VITE_COMMUNITY_URL as string | undefined) || address.url).replace(/\/+$/, '')

/** Des exemples, faute de serveur : seulement dans un navigateur. */
export const samples = !url && !native

/** `null` : aucune communauté n'est reliée à cette version de Gwerr. Chargée seulement quand on ouvre l'onglet. */
let loading: Promise<Community | null> | undefined
export const community = () =>
  (loading ??= url ? import('./server').then((m) => m.serverCommunity(url)) : native ? Promise.resolve(null) : import('./preview').then((m) => m.previewCommunity()))

type Account = { me: Me | null; /** Le dialogue de connexion, et ce qu'on voulait faire. */ asking: null | ((me: Me | null) => void) }
export const useAccount = create<Account>(() => ({ me: null, asking: null }))
export const refreshAccount = async () => useAccount.setState({ me: (await (await community())?.me()) ?? null })

/** Rend la personne connectée, avec un nom ; ouvre la connexion s'il le faut. `null` : elle a renoncé. */
export async function signIn(): Promise<Me | null> {
  const { me } = useAccount.getState()
  if (me?.name) return me
  return new Promise((asking) => useAccount.setState({ asking }))
}
