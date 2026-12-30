import { produce } from 'immer'
import { create } from 'zustand'
import { engine, sync, type AudioSettings } from '@/lib/engine'
import { shelf } from '@/lib/shelf'
import { demoProject } from './demo'
import { unpack } from './file'
import { withStates } from './plugs'
import { blankTrack, trackFrom, type Preset } from './presets'
import { clamp, COLORS, MAX_BUSES, MAX_TRACKS, uid, type Bus, type Clip, type Param, type Project, type Sound, type Track } from './types'

export type EditorTab = 'edit' | 'mixer'
export type Screen = 'home' | 'studio' | 'live'
type State = {
  project: Project
  past: Project[]
  future: Project[]
  path: string | null
  /** L'état du projet dans son fichier ; `null` : on ne le connaît plus (session reprise). */
  saved: Project | null
  dirty: boolean
  sounds: Record<string, Sound>
  playing: boolean
  recording: boolean
  /** Temps de décompte avant la prise. */
  count: number
  /** Pistes audio qui prennent la prochaine prise ; aucune : la piste choisie. */
  armed: number[]
  screen: Screen
  home: 'mine' | 'community'
  settings: boolean
  audio: AudioSettings
  live: { gain: number; onAir: number | null; muted: boolean }
  recent: string[]
  track: number | null
  clips: string[]
  /** Le bus que l'inspecteur montre à la place de la piste. */
  bus: number | null
  /** Le clip ouvert dans l'éditeur. */
  open: string | null
  library: boolean
  inspector: boolean
  editor: boolean
  tab: EditorTab
  editorHeight: number
  /** Pixels par noire dans l'arrangement. */
  zoom: number
  /** Pas de la grille, en noires. */
  snap: number
  /** Notes choisies dans l'éditeur. */
  notes: string[]
  /** Ligne choisie dans le séquenceur. */
  pad: number
  /** N'écouter que le clip ouvert. */
  only: boolean
  /** Le clavier de l'ordinateur joue, à cette octave. */
  typing: boolean
  octave: number
  help: boolean
  /** Ce qu'on renomme : le projet, ou un repère par son identifiant. */
  renaming: 'project' | (string & {}) | null
  /** Montrer les notes des autres pistes dans le piano roll. */
  ghosts: boolean
  scale: { root: number; kind: string } | null
  chord: string
  /** Le réglage dont l'arrangement montre les courbes ; `null` : il montre les clips. */
  curve: Param | null
}

const KEEP = 'gwerr.session'
const PREFS = 'gwerr.reglages'
/** La fenêtre se rouvre comme on l'a laissée. */
type Layout = Pick<State, 'library' | 'inspector' | 'editor' | 'tab' | 'editorHeight' | 'zoom' | 'snap' | 'ghosts'>
const LAYOUT: Layout = { library: true, inspector: true, editor: true, tab: 'edit', editorHeight: 316, zoom: 22, snap: 0.25, ghosts: true }
function layout(x: unknown): Layout {
  const kept = { ...LAYOUT, ...(x && typeof x === 'object' ? x : {}) } as Layout
  const sane = Object.fromEntries(Object.entries(LAYOUT).map(([k, v]) => [k, typeof kept[k as keyof Layout] === typeof v ? kept[k as keyof Layout] : v])) as Layout
  return { ...sane, tab: sane.tab === 'mixer' ? 'mixer' : 'edit', editorHeight: clamp(sane.editorHeight, 232, 900), zoom: clamp(sane.zoom, 3, 240), snap: [1, 0.5, 0.25, 0.125].includes(sane.snap) ? sane.snap : 0.25 }
}
const layoutOf = (s: State) => Object.fromEntries((Object.keys(LAYOUT) as (keyof Layout)[]).map((k) => [k, s[k]])) as Layout

function preferences(): Pick<State, 'audio' | 'recent'> & { gain: number; layout: Layout } {
  const audio: AudioSettings = { driver: null, output: null, input: null, live: null, buffer: null }
  try {
    const kept = JSON.parse(localStorage.getItem(PREFS) ?? '{}')
    return { audio: { ...audio, ...kept.audio }, recent: Array.isArray(kept.recent) ? kept.recent : [], gain: typeof kept.gain === 'number' ? kept.gain : 1, layout: layout(kept.layout) }
  } catch {
    return { audio, recent: [], gain: 1, layout: LAYOUT }
  }
}
const HISTORY = 200

type Session = Pick<State, 'project' | 'path' | 'dirty' | 'saved'>
function revive(kept: { project?: unknown; path?: unknown; dirty?: unknown } | null | undefined): Session | null {
  const project = kept && unpack(JSON.stringify(kept.project ?? null))
  return project ? { project, path: typeof kept.path === 'string' ? kept.path : null, dirty: !!kept.dirty, saved: kept.dirty ? null : project } : null
}
function restore(): Session {
  try {
    const kept = revive(JSON.parse(localStorage.getItem(KEEP) ?? 'null'))
    if (kept) return kept
  } catch {
    // Session illisible : on repart du morceau d'accueil.
  }
  const project = demoProject()
  return { project, path: null, dirty: false, saved: project }
}

const first = restore()
const prefs = preferences()
export const useStore = create<State>(() => ({
  ...first,
  past: [], future: [],
  sounds: {}, playing: false, recording: false, count: 0, armed: [],
  screen: 'home', home: 'mine', settings: false, audio: prefs.audio, recent: prefs.recent, live: { gain: prefs.gain, onAir: null, muted: false },
  track: first.project.tracks[0]?.id ?? null,
  clips: [], open: first.project.tracks[0]?.clips[1]?.id ?? first.project.tracks[0]?.clips[0]?.id ?? null,
  bus: null,
  ...prefs.layout,
  notes: [], pad: 0, only: false, typing: false, octave: 0, help: false, renaming: null, scale: null, chord: 'note', curve: null,
}))
export const set = useStore.setState
export const get = useStore.getState

let gesture = { key: '', at: 0 }
/** Modifie le projet. Les changements d'un même `key` rapprochés ne font qu'une étape d'annulation. */
export function edit(recipe: (p: Project) => void, key = '') {
  const s = get()
  const project = produce(s.project, recipe)
  if (project === s.project) return
  const now = performance.now()
  const same = key !== '' && key === gesture.key && now - gesture.at < 700
  gesture = { key, at: now }
  set({ project, past: same ? s.past : [...s.past.slice(-HISTORY), s.project], future: [], dirty: true })
}
/** Un geste fini : le suivant fera sa propre étape d'annulation, même s'il touche au même réglage. */
export const endGesture = () => void (gesture.key = '')
export const editTrack = (id: number, recipe: (t: Track) => void, key = '') =>
  edit((p) => {
    const t = p.tracks.find((t) => t.id === id)
    if (t) recipe(t)
  }, key && `${key}:${id}`)
export const editClip = (id: string, recipe: (c: Clip, t: Track) => void, key = '') =>
  edit((p) => {
    for (const t of p.tracks) {
      const c = t.clips.find((c) => c.id === id)
      if (c) return recipe(c, t)
    }
  }, key && `${key}:${id}`)

/** Ce qui était choisi peut ne plus exister : on ne garde que ce qui est encore là. */
function standing(s: State, project: Project): Partial<State> {
  const clips = new Map(project.tracks.flatMap((t) => t.clips.map((c) => [c.id, t] as const)))
  const track = project.tracks.some((t) => t.id === s.track) ? s.track : (project.tracks[0]?.id ?? null)
  const own = project.tracks.find((t) => t.id === track)
  return { track, bus: project.buses?.some((b) => b.id === s.bus) ? s.bus : null, clips: s.clips.filter((c) => clips.has(c)), open: s.open && clips.has(s.open) ? s.open : (own?.clips[0]?.id ?? null), armed: s.armed.filter((id) => project.tracks.some((t) => t.id === id)) }
}
/** Qui raconter ce qui vient d'être annulé ou rétabli. */
let told: (what: 'undo' | 'redo' | 'none', from: Project, to: Project) => void = () => {}
export const onHistory = (f: typeof told) => void (told = f)
/** `quiet` : un message l'a déjà proposé, inutile de le redire. */
export function undo(quiet = false) {
  const s = get()
  const { past, future, project } = s
  // Une prise se pose sur les pistes telles qu'elles étaient à son départ.
  if (!past.length || s.recording) return void (quiet !== true && told('none', project, project))
  gesture.key = ''
  const to = past[past.length - 1]
  set({ project: to, past: past.slice(0, -1), future: [project, ...future], dirty: to !== s.saved, ...standing(s, to) })
  if (quiet !== true) told('undo', to, project)
}
export function redo() {
  const s = get()
  const { past, future, project } = s
  if (!future.length || s.recording) return
  gesture.key = ''
  const to = future[0]
  set({ project: to, past: [...past, project], future: future.slice(1), dirty: to !== s.saved, ...standing(s, to) })
  told('redo', project, to)
}

export function load(project: Project, path: string | null) {
  const t = project.tracks[0]
  gesture.key = ''
  set({ bus: null, project, path, saved: project, dirty: false, past: [], future: [], track: t?.id ?? null, clips: [], open: t?.clips[0]?.id ?? null, armed: [], notes: [], only: false })
}

export const findClip = (p: Project, id: string | null) => {
  for (const track of p.tracks) for (const clip of track.clips) if (clip.id === id) return { track, clip }
  return null
}
export const selectTrack = (id: number) => {
  const { project, open, track, bus } = get()
  if (bus !== null) set({ bus: null })
  if (id === track) return
  const t = project.tracks.find((t) => t.id === id)
  set({ track: id, open: t?.clips.some((c) => c.id === open) ? open : (t?.clips[0]?.id ?? null) })
}
export const openClip = (id: string) => {
  const found = findClip(get().project, id)
  if (found) set({ open: id, track: found.track.id, clips: [id], editor: true, tab: 'edit' })
}

export const freeSlot = (p: Project) => {
  const used = new Set(p.tracks.map((t) => t.id))
  for (let i = 0; i < MAX_TRACKS; i++) if (!used.has(i)) return i
  return null
}
export function addTrack(make: (slot: number) => Track, clip?: Clip) {
  const slot = freeSlot(get().project)
  if (slot === null) return false
  edit((p) => void p.tracks.push({ ...make(slot), clips: clip ? [clip] : [] }))
  set({ track: slot, clips: clip ? [clip.id] : [], open: clip?.id ?? null })
  return true
}
/** Les sons du projet qui ne sont pas là. Les soundfonts se comptent à part (voir fonts.ts). */
export const missingSounds = (p: Project, sounds: Record<string, Sound>) =>
  [...new Set(p.tracks.flatMap((t) => [...t.clips.map((c) => c.sample), ...(t.instrument.kind === 'drums' ? t.instrument.pads.map((x) => x.sound) : [])]).filter((x): x is string => x !== undefined && !sounds[x]))]
export const addPreset = (preset: Preset) => addTrack((slot) => trackFrom(preset, slot))
export const soundClip = (s: Sound, start: number, bpm: number): Clip => ({ id: uid(), name: s.name, start, length: Math.max(0.05, (s.seconds * bpm) / 60), offset: 0, pattern: 0, notes: [], sample: s.id })
export const addSound = (s: Sound, start = 0) => addTrack((slot) => ({ ...blankTrack(slot), name: s.name, color: 'purple' }), soundClip(s, start, get().project.bpm))
export const addClip = (track: Track, start: number) => {
  const c: Clip = { id: uid(), name: track.name, start, length: 4, offset: 0, pattern: 4, notes: [] }
  editTrack(track.id, (t) => void t.clips.push(c))
  openClip(c.id)
}

export function removeSelection() {
  const { clips, track } = get()
  if (clips.length) {
    edit((p) => p.tracks.forEach((t) => void (t.clips = t.clips.filter((c) => !clips.includes(c.id)))))
    const left = get().project.tracks.find((t) => t.id === track)
    set({ clips: [], open: left?.clips[0]?.id ?? null })
  }
}
export function removeTrack(id: number) {
  const at = get().project.tracks.findIndex((t) => t.id === id)
  edit((p) => void p.tracks.splice(at, 1))
  set((s) => ({ armed: s.armed.filter((t) => t !== id) }))
  const next = get().project.tracks[Math.min(at, get().project.tracks.length - 1)]
  set({ track: next?.id ?? null, clips: [], open: next?.clips[0]?.id ?? null })
}
export const editBus = (id: number, recipe: (b: Bus) => void, key = '') =>
  edit((p) => {
    const b = p.buses?.find((b) => b.id === id)
    if (b) recipe(b)
  }, key && `${key}:bus${id}`)
/** Ajoute un bus et le montre ; `track` y sort aussitôt. Rend `false` s'il n'y a plus de place. */
export function addBus(track?: number) {
  const buses = get().project.buses ?? []
  const id = Array.from({ length: MAX_BUSES }, (_, i) => i).find((i) => !buses.some((b) => b.id === i))
  if (id === undefined) return false
  edit((p) => {
    // Un nom déjà pris se confondrait dans les menus.
    let n = 1
    while (buses.some((b) => b.name === `Bus ${n}`)) n++
    ;(p.buses ??= []).push({ id, name: `Bus ${n}`, color: COLORS[(id * 3 + 7) % COLORS.length], volume: 1, pan: 0, mute: false, eqLow: 0, eqMid: 0, eqHigh: 0, drive: 0, squeeze: 0, reverb: 0, delay: 0 })
    const t = p.tracks.find((t) => t.id === track)
    if (t) route(t, id)
  })
  if (track === undefined) set({ bus: id, inspector: true })
  return true
}
/** Choisit où sort une piste ; un envoi vers ce même bus ferait doublon. */
export function route(t: Track, bus: number | undefined) {
  if (bus === undefined) delete t.output
  else t.output = bus
  if (t.sends) t.sends = t.sends.filter((s) => s.bus !== bus)
}
export function removeBus(id: number) {
  edit((p) => {
    p.buses = p.buses?.filter((b) => b.id !== id)
    for (const t of p.tracks) {
      if (t.output === id) delete t.output
      if (t.sends) t.sends = t.sends.filter((s) => s.bus !== id)
    }
  })
  set({ bus: null })
}
export function duplicateSelection() {
  const { clips } = get()
  if (!clips.length) return
  const made: string[] = []
  edit((p) => {
    // La copie d'un groupe se pose juste après le groupe entier.
    const chosen = p.tracks.flatMap((t) => t.clips.filter((c) => clips.includes(c.id)))
    const span = Math.max(...chosen.map((c) => c.start + c.length)) - Math.min(...chosen.map((c) => c.start))
    for (const t of p.tracks)
      for (const c of t.clips.filter((c) => clips.includes(c.id))) {
        const copy = { ...c, id: uid(), start: c.start + span, notes: c.notes.map((n) => ({ ...n, id: uid() })) }
        made.push(copy.id)
        t.clips.push(copy)
      }
  })
  set({ clips: made, open: made[0] })
}
/** Coupe à la tête de lecture les clips choisis, ou à défaut ceux de la piste. */
export function splitAt(beat: number) {
  const { clips, track } = get()
  edit((p) => {
    for (const t of p.tracks)
      for (const c of t.clips.slice()) {
        if (!(clips.length ? clips.includes(c.id) : t.id === track)) continue
        const cut = beat - c.start
        if (cut < 0.02 || cut > c.length - 0.02) continue
        const offset = c.pattern > 0 ? (c.offset + cut) % c.pattern : c.offset + cut
        t.clips.push({ ...c, id: uid(), start: beat, length: c.length - cut, offset, notes: c.notes.map((n) => ({ ...n, id: uid() })) })
        c.length = cut
      }
  })
}

/** Ce que le moteur doit jouer : tout le morceau, ou le seul clip ouvert, en boucle. */
export function heard({ project, only, open }: Pick<State, 'project' | 'only' | 'open'>): Project {
  const found = only && findClip(project, open)
  if (!found) return project
  const { track, clip } = found
  return {
    ...project, looping: true, loopStart: clip.start, loopEnd: clip.start + Math.max(0.05, Math.min(clip.length, clip.pattern || clip.length)),
    tracks: project.tracks.map((t) => ({ ...t, solo: false, ...(t.id === track.id ? { mute: false, clips: [{ ...clip, muted: false }] } : { clips: [] }) })),
  }
}

/** Renvoie le projet au moteur, qui vient d'apprendre de nouveaux sons. */
export const resend = () => sync(heard(get()))

let timer = 0
/** Une seule fenêtre garde la session : une deuxième l'écraserait. */
let mine = false
export function claimSession() {
  mine = true
  keepSession()
}
let unkept: (e: unknown) => void = (e) => console.warn('Session non gardée', e)
export const onUnkept = (f: typeof unkept) => void (unkept = f)
/** Garde le travail en cours, enregistré ou non : une panne ou une coupure n'en perd rien. */
export function keepSession() {
  clearTimeout(timer)
  timer = 0
  if (!mine) return
  const { project, path, dirty } = get()
  const session = { project: withStates(project), path, dirty }
  try {
    localStorage.setItem(KEEP, JSON.stringify(session))
  } catch {
    // Trop gros pour la petite mémoire du navigateur : la grande prend le relais, et la petite s'en souvient.
    // Le mot d'abord : si la fenêtre se ferme avant la fin de l'écriture, on retrouve au moins la version d'avant.
    localStorage.setItem(KEEP, '{"grand":true}')
    shelf.put(KEEP, session).catch(unkept)
  }
}
export function keepSoon() {
  clearTimeout(timer)
  timer = window.setTimeout(keepSession, 400)
}
/** « Ne pas enregistrer » : la prochaine ouverture ne ramène pas ce qu'on a choisi d'abandonner. */
export function dropSession() {
  clearTimeout(timer)
  timer = 0
  mine = false
  localStorage.removeItem(KEEP)
}
/** À appeler avant d'afficher : reprend une session trop grosse pour être lue tout de suite. */
export async function reviveLarge() {
  try {
    if (!JSON.parse(localStorage.getItem(KEEP) ?? 'null')?.grand) return
    const kept = revive(await shelf.get<Session>(KEEP))
    if (kept) set({ ...kept, ...standing(get(), kept.project) })
  } catch (e) {
    console.warn('Session illisible', e)
  }
}

useStore.subscribe((s, before) => {
  // Choisir une piste, d'où que ce soit, quitte le bus.
  if (s.track !== before.track && s.bus !== null && s.bus === before.bus) set({ bus: null })
  if (s.project !== before.project || s.only !== before.only || (s.only && s.open !== before.open)) sync(heard(s))
  if (s.project !== before.project || s.path !== before.path || s.dirty !== before.dirty) {
    keepSoon()
  }
})

/** Le clavier joue la piste choisie ; une piste audio n'a pas de notes. */
const target = () => {
  const t = get().project.tracks.find((t) => t.id === get().track)
  return t && t.instrument.kind !== 'audio' ? t.id : null
}
let aimed: number | null | undefined
let settling = 0
const keepPreferences = () => {
  const s = get()
  try {
    localStorage.setItem(PREFS, JSON.stringify({ audio: s.audio, recent: s.recent, gain: s.live.gain, layout: layoutOf(s) }))
  } catch (e) {
    console.warn('Réglages non gardés', e)
  }
}
useStore.subscribe((s, before) => {
  const goal = target()
  if (goal !== aimed) engine.target((aimed = goal))
  if (s.audio !== before.audio) engine.setDevices(s.audio)
  if (s.live !== before.live) engine.setLive(s.live.onAir !== null && !s.live.muted, s.live.gain)
  if (s.audio !== before.audio || s.recent !== before.recent || s.live.gain !== before.live.gain || (Object.keys(LAYOUT) as (keyof Layout)[]).some((k) => s[k] !== before[k])) {
    clearTimeout(settling)
    settling = window.setTimeout(keepPreferences, 300)
  }
})
/** Au démarrage, une fois le moteur prêt. */
export const connect = () => {
  engine.setDevices(get().audio)
  engine.target((aimed = target()))
}
