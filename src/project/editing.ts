/** Ce que les raccourcis et les menus font au projet : presse-papiers, notes choisies, pistes, tempo, écoute d'un seul clip. */
import { freshPlugs } from './plugs'
import { beatNow, clock, engine } from '@/lib/engine'
import { tell, undoable, whisper } from '@/lib/say'
import { addNotes, pulls, slide, spanOf, type NoteTool } from './notes'
import { duplicateSelection, edit, editClip, editTrack, findClip, freeSlot, get, openClip, removeSelection, selectTrack, set } from './store'
import { clamp, readTempo, uid, playedAs, type Clip, type Note, type Track } from './types'
import { combo } from '@/lib/mac'

const opened = () => findClip(get().project, get().open)
const renew = (n: Note, by = 0): Note => ({ ...n, id: uid(), start: n.start + by })
const copyClip = (c: Clip, start = c.start): Clip => ({ ...c, id: uid(), start, notes: c.notes.map((n) => renew(n)) })
/** Les notes choisies ; aucune : toutes celles du clip ouvert. */
const picked = () => {
  const clip = opened()?.clip
  if (!clip) return []
  const some = clip.notes.filter((n) => get().notes.includes(n.id))
  return some.length ? some : clip.notes
}
/** La place libre entre la fin d'un clip et le suivant de sa piste. */
const roomAfter = (track: Track, clip: Clip) => Math.max(0, Math.min(Infinity, ...track.clips.filter((c) => c.id !== clip.id && c.start >= clip.start + clip.length - 0.01).map((c) => c.start)) - clip.start - clip.length)

export function applyTool(tool: NoteTool) {
  const found = opened()
  const notes = picked()
  if (!found || !notes.length) return
  const chosen = get().notes.length > 0
  const made = tool(notes, get().snap, found.clip.pattern || found.clip.length)
  if (made === notes) return void tell('Rien à changer ici', 'Il faut un accord : au moins deux notes qui partent ensemble.')
  const before = new Set(notes.map((n) => n.id))
  editClip(found.clip.id, (c) => void (c.notes = [...c.notes.filter((n) => !before.has(n.id)), ...made]))
  if (chosen) set({ notes: made.map((n) => n.id) })
}

/** Les notes choisies tirent la note tenue au lieu de se jouer ; encore une fois, et elles se rejouent. */
export function toggleSlide() {
  const found = opened()
  const chosen = found?.clip.notes.filter((n) => get().notes.includes(n.id)) ?? []
  if (!found) return
  if (playedAs(found.track) !== 'synth') return void tell('Pas de glissé ici', 'Il faut une piste de synthé : une batterie ou un son enregistré n’a pas de note tenue.')
  if (!chosen.length) return void tell('Choisis d’abord les notes à faire glisser', 'Un glissé tire la note tenue juste avant jusqu’à sa hauteur.')
  applyTool(slide)
  const clip = opened()!.clip
  const pulled = new Set(pulls(clip.notes, clip.pattern || clip.length).map((p) => p.id))
  if (clip.notes.some((n) => get().notes.includes(n.id) && n.slide && !pulled.has(n.id))) tell('Rien à faire glisser à cet endroit', 'Pose une note qui dure jusqu’au glissé. En attendant, il se joue comme une note normale.')
}

/** Au-delà, un son étiré n'est plus que du bruit. */
const FURTHEST = 4
/** Étire un clip audio : le même passage du son, joué à un autre tempo. Modifie `c` à partir de `from`, son état avant le geste. */
export function stretchClip(c: Clip, from: Clip, tempo: number, bpm: number) {
  const goal = clamp(tempo, bpm / FURTHEST, bpm * FURTHEST)
  const ratio = goal / readTempo(from, bpm)
  Object.assign(c, { tempo: goal, length: from.length * ratio, offset: from.offset * ratio })
}
/** Rend au clip la vitesse de son fichier. */
export function unstretchClip(c: Clip, bpm: number) {
  const ratio = bpm / readTempo(c, bpm)
  c.length *= ratio
  c.offset *= ratio
  delete c.tempo
}
/** Le tempo probable d'une boucle : celui écrit dans son nom, sinon celui qui la fait durer 1, 2, 4, 8… noires, au plus près du projet. */
export function guessTempo(name: string, seconds: number, bpm: number) {
  const written = Number(/(?:^|\D)(\d{2,3}(?:[.,]\d+)?)\s*bpm/i.exec(name)?.[1].replace(',', '.'))
  if (written >= 40 && written <= 300) return written
  return (2 ** Math.round(Math.log2((seconds * bpm) / 60)) * 60) / seconds
}

let board: { kind: 'clips'; items: { track: number; clip: Clip }[] } | { kind: 'notes'; from: string; notes: Note[] } | null = null

/** Copier avec un mot pour le confirmer : rien d'autre ne bouge à l'écran. */
export function copyAloud(inNotes: boolean) {
  if (!copy(inNotes)) return void tell('Rien à copier', inNotes ? 'Ce clip n’a pas de notes.' : 'Choisis d’abord un clip.')
  const n = board!.kind === 'notes' ? board!.notes.length : board!.items.length
  whisper(`${n} ${inNotes ? 'note' : 'clip'}${n > 1 ? 's' : ''} copié${inNotes ? 'e' : ''}${n > 1 ? 's' : ''}`)
}
export function copy(inNotes: boolean) {
  const { project, clips, open } = get()
  if (inNotes) {
    const notes = picked()
    if (notes.length && open) board = { kind: 'notes', from: open, notes }
    return notes.length > 0
  }
  const items = project.tracks.flatMap((t) => t.clips.filter((c) => clips.includes(c.id)).map((clip) => ({ track: t.id, clip })))
  if (items.length) board = { kind: 'clips', items }
  return items.length > 0
}
/** Supprime les clips choisis ; à plusieurs, propose de revenir dessus. */
export function removeClips() {
  const n = get().clips.length
  if (!n) return
  removeSelection()
  if (n > 1) undoable(`${n} clips supprimés`)
}
export const removeNotes = () => {
  const { notes, open } = get()
  if (open && notes.length) editClip(open, (c) => void (c.notes = c.notes.filter((n) => !notes.includes(n.id))))
  set({ notes: [] })
}
export function cut(inNotes: boolean) {
  // Couper sans rien choisir viderait le clip entier.
  if (inNotes && !get().notes.length) return
  if (copy(inNotes)) (inNotes ? removeNotes : removeClips)()
}
function insert(notes: Note[]) {
  const found = opened()
  if (!found || !notes.length) return
  let ids: string[] = []
  editClip(found.clip.id, (c) => void (ids = addNotes(c, notes, roomAfter(found.track, found.clip))))
  set({ notes: ids })
}
export const canPaste = (kind: 'clips' | 'notes') => board?.kind === kind
/** Les clips se collent à la tête de lecture ou à `at`, sur la piste choisie quand ils viennent d'une seule piste. Pour des notes, `at` compte depuis le début du motif. */
export function paste(at?: number) {
  if (!board) return void tell('Rien à coller', combo('Copie d’abord un clip ou des notes avec Ctrl C.'))
  if (board.kind === 'notes') {
    if (!opened()) return void tell('Ouvre d’abord un clip', 'Les notes copiées se collent dans le clip ouvert.')
    const same = board.from === get().open
    if (at !== undefined) { const first = Math.min(...board.notes.map((n) => n.start)); return insert(board.notes.map((n) => renew(n, at - first))) }
    return insert(board.notes.map((n) => renew(n, same ? spanOf((board as { notes: Note[] }).notes, get().snap) : 0)))
  }
  const { items } = board
  const by = Math.round(at ?? beatNow()) - Math.min(...items.map((x) => x.clip.start))
  const single = new Set(items.map((x) => x.track)).size === 1
  const made: string[] = []
  edit((p) => {
    const kindOf = (c: Clip) => (c.sample ? 'audio' : 'notes')
    const takes = (t: Track | undefined, c: Clip) => !!t && (t.instrument.kind === 'audio') === (kindOf(c) === 'audio')
    for (const x of items) {
      const home = p.tracks.find((t) => t.id === x.track)
      const chosen = p.tracks.find((t) => t.id === get().track)
      const goal = single && takes(chosen, x.clip) && playedAs(chosen!) === playedAs((home ?? chosen)!) ? chosen : home
      if (!goal || !takes(goal, x.clip)) continue
      const c = copyClip(x.clip, Math.max(0, x.clip.start + by))
      goal.clips.push(c)
      made.push(c.id)
    }
  })
  if (made.length) set({ clips: made, open: made[0] })
  else tell('Aucune piste ne peut les recevoir', 'Un clip audio va sur une piste audio, des notes sur un instrument.')
}
export function duplicate(inNotes: boolean) {
  if (!inNotes) return get().clips.length ? duplicateSelection() : void tell('Choisis d’abord un clip', combo('Puis Ctrl B le répète juste après.'))
  const notes = picked()
  if (notes.length) insert(notes.map((n) => renew(n, spanOf(notes, get().snap))))
}
export const selectAll = (inNotes: boolean) => (inNotes ? set({ notes: opened()?.clip.notes.map((n) => n.id) ?? [] }) : set({ clips: get().project.tracks.flatMap((t) => t.clips.map((c) => c.id)) }))

/** Rend les clips choisis muets, ou les réveille s'ils le sont tous. */
export function muteClips() {
  const { clips, project } = get()
  const some = project.tracks.flatMap((t) => t.clips.filter((c) => clips.includes(c.id)))
  if (!some.length) return
  const muted = !some.every((c) => c.muted)
  edit((p) => p.tracks.forEach((t) => t.clips.forEach((c) => { if (clips.includes(c.id)) c.muted = muted })))
}

export const toggleTrack = (index: number | null, key: 'mute' | 'solo') => {
  const { project, track } = get()
  const t = index === null ? project.tracks.find((t) => t.id === track) : project.tracks[index]
  if (t) editTrack(t.id, (t) => void (t[key] = !t[key]))
}
export function stepTrack(by: number) {
  const { project, track } = get()
  const next = project.tracks[clamp(project.tracks.findIndex((t) => t.id === track) + by, 0, project.tracks.length - 1)]
  if (next) selectTrack(next.id)
}
export function moveTrack(by: number) {
  const at = get().project.tracks.findIndex((t) => t.id === get().track)
  const to = at + by
  if (at < 0 || to < 0 || to >= get().project.tracks.length) return
  edit((p) => void p.tracks.splice(to, 0, ...p.tracks.splice(at, 1)))
}
export function duplicateTrack() {
  const { project, track } = get()
  const at = project.tracks.findIndex((t) => t.id === track)
  const slot = freeSlot(project)
  if (at < 0 || slot === null) return false
  const from = project.tracks[at]
  const clips = from.clips.map((c) => copyClip(c))
  edit((p) => void p.tracks.splice(at + 1, 0, { ...structuredClone(from), ...freshPlugs(from), id: slot, name: `${from.name} 2`.slice(0, 40), clips }))
  set({ track: slot, clips: [], open: clips[0]?.id ?? null })
  return true
}

/** Remplit ou vide une ligne du séquenceur. `every` : un coup tous les tant de pas ; 0 : rien. */
export function fillRow(every: number, chance = 1) {
  const found = opened()
  if (found?.track.instrument.kind !== 'drums') return
  const row = clamp(get().pad, 0, found.track.instrument.pads.length - 1)
  editClip(found.clip.id, (c) => {
    c.notes = c.notes.filter((n) => n.pitch !== row)
    const steps = Math.round((c.pattern || c.length) * 4)
    for (let i = 0; every && i < steps; i += every) if (Math.random() < chance) c.notes.push({ id: uid(), start: i / 4, length: 0.25, pitch: row, velocity: chance < 1 && Math.random() < 0.4 ? 0.5 : 0.9 })
  })
}

let taps: number[] = []
/** Taper le tempo : la moyenne des derniers coups. */
export function tapTempo(now = performance.now()) {
  if (now - (taps.at(-1) ?? -Infinity) > 2_000) taps = []
  taps = [...taps.slice(-7), now]
  if (taps.length < 3) return
  const bpm = Math.round(60_000 / ((now - taps[0]) / (taps.length - 1)))
  edit((p) => void (p.bpm = clamp(bpm, 20, 400)), 'bpm')
}

/** N'écouter que le clip ouvert, en boucle. */
export function toggleOnly() {
  const found = opened()
  const only = !get().only && !!found
  set({ only })
  if (only && found && (beatNow() < found.clip.start || beatNow() >= found.clip.start + found.clip.length)) engine.seek(found.clip.start)
}
export const jumpBars = (by: number) => {
  const bar = beatNow() / 4
  engine.seek(Math.max(0, (by > 0 ? Math.floor(bar + 0.01) + by : Math.ceil(bar - (clock.playing ? 0.3 : 0.01)) + by) * 4))
}
export const deselect = () => set({ clips: [], notes: [] })
export { openClip }

/** Pose un repère à la tête de lecture et demande son nom. S'il y en a déjà un là, on le renomme. */
export function addMarker(at = Math.round(beatNow())) {
  const here = get().project.markers?.find((m) => Math.abs(m.beat - at) < 0.01)
  if (here) return set({ renaming: here.id })
  if ((get().project.markers?.length ?? 0) >= 200) return void tell('Un projet a 200 repères au plus')
  const id = uid()
  edit((p) => void (p.markers = [...(p.markers ?? []), { id, beat: at, name: `Repère ${(p.markers?.length ?? 0) + 1}` }].sort((a, b) => a.beat - b.beat)))
  set({ renaming: id })
}
export const removeMarker = (id: string) => edit((p) => void (p.markers = p.markers?.filter((m) => m.id !== id)))
/** Va au repère d'avant ou d'après. */
export function jumpMarker(way: 1 | -1) {
  const list = get().project.markers ?? []
  const now = beatNow()
  const to = way > 0 ? list.find((m) => m.beat > now + 0.01) : list.findLast((m) => m.beat < now - (clock.playing ? 1 : 0.01))
  if (to) engine.seek(to.beat)
  else if (!list.length) tell('Aucun repère', 'Alt T en pose un à la tête de lecture.')
}
