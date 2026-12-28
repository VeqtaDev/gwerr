/** La communauté vue de l'application. Deux réalisations : notre serveur (server.ts) et des exemples pour l'aperçu. */
import { COLORS, clamp, projectEnd, type ColorName, type Project } from '@/project/types'

/** Miniature d'un arrangement : de quoi le dessiner sans le télécharger. */
export type Cover = { beats: number; tracks: { color: ColorName; clips: [start: number, length: number][] }[] }
export type Work = {
  id: string; title: string; description: string
  author: { id: string; name: string }
  /** 0 : gratuit. */
  price: number
  bpm: number; seconds: number; cover: Cover; previewFrom: number
  downloads: number; created: string
  owned: boolean
}
export type Me = { id: string; email: string; name: string | null }
export type Filter = { query: string; price: 'all' | 'free' | 'paid'; from: number }
export type Draft = { title: string; description: string; price: number; project: Project; previewFrom: number; file: ArrayBuffer; preview: ArrayBuffer }

export interface Community {
  me(): Promise<Me | null>
  sendCode(email: string): Promise<void>
  verify(email: string, code: string): Promise<Me>
  setName(name: string): Promise<Me>
  signOut(): Promise<void>
  list(filter: Filter): Promise<Work[]>
  previewUrl(work: Work): Promise<ArrayBuffer | string>
  download(work: Work): Promise<Uint8Array>
  /** Rend l'adresse de la page de paiement. */
  buy(work: Work): Promise<string>
  bought(work: Work): Promise<boolean>
  publish(draft: Draft): Promise<void>
  withdraw(work: Work): Promise<void>
  report(work: Work, reason: string): Promise<void>
  canSell(): Promise<boolean>
  sellerPage(): Promise<string>
}

export const PAGE = 24
/** Un message fait pour être lu par l'utilisateur. */
export class Refusal extends Error {}

export function coverOf(p: Project): Cover {
  return { beats: Math.max(4, projectEnd(p)), tracks: p.tracks.slice(0, 16).map((t) => ({ color: t.color, clips: t.clips.slice(0, 200).map((c) => [Math.round(c.start * 100) / 100, Math.round(c.length * 100) / 100]) })) }
}
/** Une miniature venue du réseau, remise dans ses bornes. */
export function safeCover(x: unknown): Cover {
  const c = (x ?? {}) as { beats?: unknown; tracks?: unknown }
  const n = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 100_000) : or)
  const tracks = Array.isArray(c.tracks) ? c.tracks.slice(0, 16) : []
  return {
    beats: Math.max(4, n(c.beats, 64)),
    tracks: tracks.map((t) => ({ color: COLORS.find((k) => k === t?.color) ?? 'blue', clips: (Array.isArray(t?.clips) ? t.clips.slice(0, 200) : []).map((k: unknown) => [n((k as number[])?.[0], 0), n((k as number[])?.[1], 0)]) })),
  }
}
export const formatPrice = (euros: number) => (euros ? euros.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(euros) ? 0 : 2 }) : 'Gratuit')
