/** Gestes d'édition sur des notes : de simples fonctions, sans l'interface. */
import { clamp, uid, type Clip, type Note } from './types'

export type NoteTool = (notes: Note[], snap: number, pattern: number) => Note[]
const round = (v: number, step: number) => Math.round(v / step) * step

export const quantize: NoteTool = (notes, snap, pattern) => notes.map((n) => ({ ...n, start: clamp(round(n.start, snap), 0, Math.max(0, pattern - snap)) }))
/** Chaque note dure jusqu'à la suivante ; la dernière ne change pas. */
export const legato: NoteTool = (notes) => {
  const starts = [...new Set(notes.map((n) => n.start))].sort((a, b) => a - b)
  return notes.map((n) => {
    const next = starts[starts.indexOf(n.start) + 1]
    return next === undefined ? n : { ...n, length: next - n.start }
  })
}
/** Réunit les notes de même hauteur qui se touchent. */
export const glue: NoteTool = (notes) => {
  // Un glissé n'est pas un morceau de note : il reste à part.
  const out: Note[] = notes.filter((n) => n.slide)
  for (const n of notes.filter((n) => !n.slide).sort((a, b) => a.pitch - b.pitch || a.start - b.start)) {
    const last = out.at(-1)
    if (last && !last.slide && last.pitch === n.pitch && n.start <= last.start + last.length + 0.02) out[out.length - 1] = { ...last, length: Math.max(last.length, n.start + n.length - last.start) }
    else out.push(n)
  }
  return out
}
/** Tranche chaque note au pas de la grille. */
export const chop: NoteTool = (notes, snap) =>
  notes.flatMap((n) => {
    const parts = Math.min(256, Math.ceil(n.length / snap - 0.01))
    return parts < 2 ? [n] : Array.from({ length: parts }, (_, i) => ({ ...n, id: i ? uid() : n.id, start: n.start + i * snap, length: Math.min(snap, n.length - i * snap) }))
  })
/** Des forces un peu inégales, comme sous des doigts. */
export const humanize: NoteTool = (notes) => notes.map((n) => ({ ...n, velocity: clamp(n.velocity + (Math.random() - 0.5) * 0.3, 0.1, 1) }))
/** Les accords : des notes qui partent ensemble. */
function chords(notes: Note[]): Note[][] {
  const groups: Note[][] = []
  for (const n of [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    const last = groups.at(-1)
    if (last && n.start - last[0].start < 0.02) last.push(n)
    else groups.push([n])
  }
  return groups.map((g) => g.sort((a, b) => a.pitch - b.pitch))
}
/** Égrène chaque accord au pas de la grille, sur sa durée. Sans accord, les notes ne changent pas. */
export const arpeggiate = (way: 'up' | 'down' | 'both'): NoteTool => (notes, snap) => {
  const groups = chords(notes)
  if (groups.every((g) => g.length < 2)) return notes
  return groups.flatMap((g) => {
    if (g.length < 2) return g
    const order = way === 'up' ? g : way === 'down' ? [...g].reverse() : [...g, ...g.slice(1, -1).reverse()]
    const length = Math.max(...g.map((n) => n.length))
    const steps = clamp(Math.round(length / snap), 1, 256)
    return Array.from({ length: steps }, (_, i) => ({ ...order[i % order.length], id: i < g.length ? g[i].id : uid(), start: g[0].start + i * snap, length: Math.min(snap, length - i * snap) }))
  })
}
/** Décale un peu les notes d'un accord, comme une main sur des cordes. */
export const strum: NoteTool = (notes) => {
  const groups = chords(notes)
  if (groups.every((g) => g.length < 2)) return notes
  return groups.flatMap((g) => g.map((n, i) => { const late = Math.min(i * 0.04, n.length * 0.5); return { ...n, start: n.start + late, length: n.length - late } }))
}
/** Fait des notes des glissés, ou l'inverse si elles le sont déjà toutes. */
export const slide: NoteTool = (notes) => {
  const on = notes.some((n) => !n.slide)
  return notes.map(({ slide: _, ...n }) => (on ? { ...n, slide: true } : n))
}
export type Pull = { id: string; start: number; length: number; from: number; to: number }
/** Quelle note chaque glissé tire, et d'où : la même règle que `slides` dans engine/src/mixer.rs. Un glissé absent de la liste n'a rien à tirer. */
export function pulls(notes: Note[], pattern: number): Pull[] {
  const inside = notes.filter((n) => n.start < pattern)
  if (!inside.some((n) => n.slide)) return []
  const played = inside.filter((n) => !n.slide).map((n) => ({ start: n.start, end: n.start + n.length, at: n.pitch, taken: -Infinity }))
  const out: Pull[] = []
  for (const s of inside.filter((n) => n.slide).sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    const held = played.filter((p) => p.start <= s.start + 1e-6 && p.end >= s.start - 0.02 && p.taken < s.start - 1e-6)
    const end = s.start + s.length
    if (!held.length) {
      played.push({ start: s.start, end, at: s.pitch, taken: -Infinity })
      continue
    }
    const p = held.reduce((a, b) => (Math.abs(b.at - s.pitch) < Math.abs(a.at - s.pitch) ? b : a))
    out.push({ id: s.id, start: s.start, length: s.length, from: p.at, to: s.pitch })
    Object.assign(p, { at: s.pitch, taken: s.start, end: Math.max(p.end, end) })
  }
  return out
}
export const transpose = (semitones: number): NoteTool => (notes) => (notes.some((n) => n.pitch + semitones < 0 || n.pitch + semitones > 127) ? notes : notes.map((n) => ({ ...n, pitch: n.pitch + semitones })))
/** Décale en tournant : ce qui sort d'un côté rentre de l'autre. */
export const rotate = (steps: number): NoteTool => (notes, snap, pattern) => notes.map((n) => ({ ...n, start: (((n.start + steps * snap) % pattern) + pattern) % pattern }))

/** La longueur que des notes occupent, arrondie à la grille. */
export const spanOf = (notes: Note[], snap: number) => {
  const from = Math.min(...notes.map((n) => n.start))
  return Math.max(snap, Math.ceil((Math.max(...notes.map((n) => n.start + n.length)) - from) / snap - 0.01) * snap)
}
/** Ajoute des notes ; le motif s'allonge d'autant de mesures qu'il faut, jusqu'à 16. `room` : la place libre après le clip. */
export function addNotes(clip: Clip, notes: Note[], room: number) {
  const pattern = clip.pattern || clip.length
  const last = Math.max(...notes.map((n) => n.start)) + 0.01
  if (last > pattern && clip.pattern) {
    clip.pattern = Math.min(64, Math.ceil(last / 4) * 4)
    clip.length = Math.max(clip.length, Math.min(clip.pattern, clip.length + room))
  }
  const kept = notes.filter((n) => n.start < (clip.pattern || clip.length))
  clip.notes.push(...kept)
  return kept.map((n) => n.id)
}

export const CHORDS = [
  ['note', 'Note seule', [0]], ['maj', 'Majeur', [0, 4, 7]], ['min', 'Mineur', [0, 3, 7]], ['7', 'Septième', [0, 4, 7, 10]], ['maj7', 'Majeur 7', [0, 4, 7, 11]],
  ['min7', 'Mineur 7', [0, 3, 7, 10]], ['min9', 'Mineur 9', [0, 3, 7, 10, 14]], ['sus4', 'Sus 4', [0, 5, 7]], ['dim', 'Diminué', [0, 3, 6]], ['power', 'Quinte', [0, 7, 12]],
] as const satisfies readonly (readonly [string, string, readonly number[]])[]
export const SCALES = [
  ['major', 'Majeure', [0, 2, 4, 5, 7, 9, 11]], ['minor', 'Mineure', [0, 2, 3, 5, 7, 8, 10]], ['harmonic', 'Mineure harmonique', [0, 2, 3, 5, 7, 8, 11]], ['dorian', 'Dorienne', [0, 2, 3, 5, 7, 9, 10]],
  ['pentaMajor', 'Pentatonique majeure', [0, 2, 4, 7, 9]], ['pentaMinor', 'Pentatonique mineure', [0, 3, 5, 7, 10]], ['blues', 'Blues', [0, 3, 5, 6, 7, 10]],
] as const satisfies readonly (readonly [string, string, readonly number[]])[]
export const ROOTS = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si']
