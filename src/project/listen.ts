/** Écouter un instrument avant de le choisir : une phrase d'essai, ou les notes de la piste ouverte, à part du morceau. */
import { create } from 'zustand'
import { engine } from '@/lib/engine'
import { stopPreview } from '@/lib/player'
import { fail, undoable } from '@/lib/say'
import { nameOf, originOf } from './fonts'
import { trackFrom, type Group, type Preset } from './presets'
import { editTrack, findClip, get } from './store'
import { playedAs, plays, uid, type Clip, type Note, type Project, type Sound, type Track } from './types'

/** Ce qu'on essaie : un instrument, ou un son tout seul. */
export type Tried = { key: string; name: string; preset?: Preset; sound?: Sound }
type Listen = { tried: Tried | null; playing: boolean; /** Avec les notes du clip ouvert, plutôt qu'une phrase toute faite. */ mine: boolean }
export const useListen = create<Listen>(() => ({ tried: null, playing: false, mine: false }))
let timer: ReturnType<typeof setTimeout> | undefined

type Raw = [start: number, length: number, pitch: number, velocity?: number]
const arpeggio: Raw[] = [[0, 1, 48, 0.75], [0, 0.5, 60, 0.7], [0.5, 0.5, 64, 0.62], [1, 0.5, 67, 0.7], [1.5, 0.5, 71, 0.75], [2, 2, 48, 0.7], [2, 2, 64, 0.72], [2, 2, 67, 0.72], [2, 2, 72, 0.85]]
/** Chaque famille se juge sur ce qu'on lui demande d'ordinaire. */
const PHRASES: Record<Exclude<Group, 'input'>, Raw[]> = {
  keys: [[0, 1.5, 48, 0.8], [0, 1.5, 60, 0.6], [0, 1.5, 64, 0.62], [0, 1.5, 67, 0.66], [0, 1.5, 71, 0.74], [1.5, 0.5, 74, 0.7], [2, 2, 45, 0.8], [2, 2, 60, 0.6], [2, 2, 64, 0.64], [2, 2, 67, 0.66], [2, 2, 72, 0.88]],
  bass: [[0, 0.7, 36, 0.95], [0.75, 0.22, 36, 0.7], [1, 0.45, 48, 0.85], [1.5, 0.45, 43, 0.8], [2, 0.7, 39, 0.95], [2.75, 0.22, 39, 0.7], [3, 1, 41, 0.9]],
  lead: [[0, 0.5, 67, 0.85], [0.5, 0.5, 70, 0.8], [1, 0.75, 72, 0.95], [1.75, 0.25, 70, 0.7], [2, 0.5, 67, 0.8], [2.5, 1.5, 75, 0.95]],
  pad: [[0, 2, 48, 0.8], [0, 2, 60, 0.75], [0, 2, 63, 0.75], [0, 2, 67, 0.75], [2, 2, 44, 0.8], [2, 2, 60, 0.75], [2, 2, 63, 0.75], [2, 2, 68, 0.8]],
  band: [[0, 1, 60, 0.75], [0, 1, 67, 0.75], [1, 1, 62, 0.8], [1, 1, 69, 0.8], [2, 2, 64, 0.88], [2, 2, 71, 0.88], [2, 2, 55, 0.8]],
  pluck: arpeggio, mallet: arpeggio.map(([a, b, c, d]) => [a, b, c + 12, d]),
  font: arpeggio,
  drums: [...[0, 1.5, 2.5].map((s): Raw => [s, 0.25, 0, 0.95]), [1, 0.25, 2, 0.9], [3, 0.25, 2, 0.9], [3, 0.25, 3, 0.7], ...[0, 0.5, 1, 1.5, 2, 2.5, 3].map((s, i): Raw => [s, 0.25, 5, i % 2 ? 0.5 : 0.8]), [3.5, 0.5, 6, 0.75], [1.75, 0.25, 4, 0.6], [2.25, 0.25, 7, 0.6]],
}
const notes = (list: Raw[]): Note[] => list.map(([start, length, pitch, velocity = 0.8]) => ({ id: uid(), start, length, pitch, velocity }))

/** Le clip de la piste choisie, s'il contient des notes que cet instrument sait jouer. */
function mine(preset: Preset): Clip | null {
  const { project, open, track } = get()
  const found = open ? findClip(project, open) : null
  const t = found?.track ?? project.tracks.find((t) => t.id === track)
  const clip = found?.clip ?? t?.clips[0]
  return t && clip?.notes.length && playedAs(t) === plays(preset.instrument) ? clip : null
}
export const hasMine = (preset: Preset) => !!mine(preset)

/** Le petit morceau d'essai : une seule piste, quatre temps, ou deux mesures de ce qu'on a écrit. */
export function phrase(preset: Preset, own: Clip | null, bpm: number): Project {
  // Une grosse caisse seule d'une soundfont se cherche dans le grave : ses batteries suivent la norme General MIDI.
  const kit = preset.instrument.kind === 'sampler' && preset.instrument.bank === 128
  const list = own ? own.notes.map((n) => ({ ...n, start: n.start - own.offset })).filter((n) => n.start >= 0 && n.start < 8) : notes(kit ? PHRASES.drums.map(([a, b, c, d]) => [a, b, [36, 36, 38, 39, 37, 42, 46, 70][c], d]) : PHRASES[preset.group as Exclude<Group, 'input'>])
  // Rien au début du clip : on saute au premier temps joué.
  const first = own && list.length ? Math.floor(Math.min(...list.map((n) => n.start))) : 0
  const length = own ? 8 : 4
  const clip: Clip = { id: uid(), name: '', start: 0, length, offset: 0, pattern: 0, notes: list.map((n) => ({ ...n, id: uid(), start: n.start - first })) }
  const track: Track = { ...trackFrom(preset, 0), clips: [clip] }
  return { version: 1, name: '', bpm, looping: false, loopStart: 0, loopEnd: 0, metronome: false, master: 0.9, tracks: [track] }
}

export function stopListening() {
  clearTimeout(timer)
  if (useListen.getState().playing && useListen.getState().tried?.preset) engine.demoStop()
  useListen.setState({ playing: false })
}
function sounding(seconds: number) {
  clearTimeout(timer)
  useListen.setState({ playing: true })
  timer = setTimeout(() => useListen.setState({ playing: false }), seconds * 1_000)
}
/** `trackOf` : la piste dont on garde les réglages, quand on change le son de l'inspecteur. */
export async function listen(preset: Preset) {
  stopPreview()
  useListen.setState({ tried: { key: preset.id, name: preset.name, preset } })
  if (preset.group === 'input') return
  const own = useListen.getState().mine ? mine(preset) : null
  const project = phrase(preset, own, own ? get().project.bpm : 104)
  sounding((project.tracks[0].clips[0].length * 60) / project.bpm)
  try {
    await engine.demo(project)
  } catch (e) {
    // Un autre est déjà demandé : c'est lui qui compte.
    if (useListen.getState().tried?.key !== preset.id) return
    stopListening()
    fail('Cet instrument ne s’écoute pas', e)
  }
}
export function listenTo(sound: Sound) {
  stopPreview()
  if (useListen.getState().tried?.preset) stopListening()
  useListen.setState({ tried: { key: sound.id, name: sound.name, sound } })
  engine.audition(sound.id)
  sounding(sound.seconds)
}
export function toggleListen() {
  const { tried, playing } = useListen.getState()
  if (!tried) return
  // Un son seul va jusqu'à son bout : le relancer suffit.
  if (playing && tried.preset) return stopListening()
  if (tried.preset) void listen(tried.preset)
  else listenTo(tried.sound!)
}
export function setMine(on: boolean) {
  useListen.setState({ mine: on })
  const { tried } = useListen.getState()
  if (tried?.preset) void listen(tried.preset)
}

/* ---------- Le donner à une piste ---------- */

/** Remplacer garde les clips : il faut le même genre d'instrument, sinon ils n'auraient plus de sens. */
export const fits = (track: Track | undefined, preset: Preset) => !!track && playedAs(track) !== 'audio' && playedAs(track) === plays(preset.instrument)
export function give(id: number, preset: Preset, key = '') {
  editTrack(id, (t) => {
    // Une piste qui porte encore le nom de son instrument suit le nouveau ; un nom choisi reste.
    if (t.name === (originOf(t.instrument)?.name ?? nameOf(t.instrument)).slice(0, 40)) t.name = preset.name.slice(0, 40)
    t.instrument = structuredClone(preset.instrument)
    // L'ondulation et l'ampli font partie du timbre ; le volume, la réverb et le reste sont le mixage de l'utilisateur.
    if (preset.mix?.chorus) t.chorus = preset.mix.chorus
    else delete t.chorus
    if (preset.mix?.amp) t.amp = structuredClone(preset.mix.amp)
    else delete t.amp
  }, key)
}
export function giveTo(track: Track, preset: Preset) {
  give(track.id, preset)
  undoable(`« ${track.name} » joue maintenant ${preset.name}`)
}
