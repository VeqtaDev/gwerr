/** Le projet. Temps en noires, gains linéaires. Les mêmes noms côté Rust (model.rs). */
export type ColorName = 'red' | 'orange' | 'yellow' | 'green' | 'mint' | 'cyan' | 'blue' | 'indigo' | 'purple' | 'pink'
export const COLORS: ColorName[] = ['red', 'orange', 'yellow', 'green', 'mint', 'cyan', 'blue', 'indigo', 'purple', 'pink']
export const COLOR_LABELS: Record<ColorName, string> = { red: 'Rouge', orange: 'Orange', yellow: 'Jaune', green: 'Vert', mint: 'Menthe', cyan: 'Cyan', blue: 'Bleu', indigo: 'Indigo', purple: 'Violet', pink: 'Rose' }

export type Wave = 'sine' | 'triangle' | 'saw' | 'square'
export type SynthParams = {
  waveA: Wave; waveB: Wave; mix: number; detune: number; octave: number
  cutoff: number; resonance: number; envAmount: number
  attack: number; decay: number; sustain: number; release: number
  /** Absents d'un ancien projet : sans effet. Voir engine/src/model.rs. */
  voices?: number; spread?: number; width?: number; sub?: number; noise?: number; filterDecay?: number; steep?: boolean; pwm?: number; vibrato?: number; drive?: number
}
export type FmOp = { ratio: number; detune: number; level: number; attack: number; decay: number; sustain: number; release: number; touch: number }
/** Le synthé FM à quatre opérateurs. `algorithm` : qui module qui, de 0 à 7. */
export type FmParams = { algorithm: number; feedback: number; vibrato: number; ops: [FmOp, FmOp, FmOp, FmOp] }
/** Les retouches d'un instrument échantillonné. `release` multiplie sa durée. */
export type SamplerParams = { attack: number; release: number; cutoff: number; tune: number }
/** La « soundfont » des instruments d'usine (engine/src/acoustic.rs). */
export const HOUSE = 'gwerr'
export type Pad = { sound: string; gain: number; tune: number }
/** `preset` : l'instrument de la bibliothèque dont il vient, pour l'affichage. `font` : le fichier de la soundfont, ou HOUSE. */
export type Instrument =
  | { kind: 'drums'; pads: Pad[]; preset?: string }
  | { kind: 'synth'; params: SynthParams; preset?: string }
  | { kind: 'fm'; params: FmParams; preset?: string }
  | { kind: 'sampler'; font: string; bank: number; program: number; params: SamplerParams; preset?: string }
  | { kind: 'audio' }
  | { kind: 'plugin'; plugin: Plug }
/** Un plugin VST3 posé dans le projet. `class` : son identifiant ; on ne garde jamais où est son fichier. */
export type Plug = {
  id: string; on: boolean; class: string; name: string; vendor: string
  /** Ses réglages, tels qu'il les a rendus. */
  state?: string
  /** Le plugin déjà ouvert dont il est la copie. */
  copy?: string
}

/** Ampli guitare, de 0 à 1 ; graves, médiums et aigus sont neutres à 0,5. */
export type Amp = { gate: number; drive: number; bass: number; middle: number; treble: number; cabinet: boolean; level: number }
/** Entrée 1, entrée 2, ou les deux en stéréo. */
export type Input = { channel: 0 | 1 | 2; monitor: boolean }

/** Une courbe qui fait bouger un réglage pendant le morceau. `value` : sa course, de 0 à 1 (voir automation.ts). */
export type Param = 'volume' | 'pan' | 'reverb' | 'delay' | 'cutoff' | 'drive' | 'squeeze'
export type Point = { id: string; beat: number; value: number }
export type Lane = { param: Param; points: Point[] }

export type Note = { id: string; start: number; length: number; pitch: number; velocity: number; /** Tire la note tenue la plus proche jusqu'à cette hauteur. */ slide?: boolean }
export type Clip = {
  id: string; name: string; start: number; length: number; offset: number; pattern: number; notes: Note[]; muted?: boolean
  sample?: string
  /** Le tempo du son : étiré, il suit celui du projet. Absent : le son garde sa vitesse. */
  tempo?: number
  /** Hauteur du son en demi-tons, à durée égale. */
  tune?: number
}
export type Send = { bus: number; amount: number }
/** Une tranche où passent plusieurs pistes. `id` : son numéro dans le moteur, de 0 à 7. */
export type Bus = {
  id: number; name: string; color: ColorName
  volume: number; pan: number; mute: boolean
  eqLow: number; eqMid: number; eqHigh: number
  /** Saturation et compression, de 0 à 1. */
  drive: number; squeeze: number
  reverb: number; delay: number
  automation?: Lane[]
  /** Plugins d'effet, dans l'ordre où le son les traverse. */
  effects?: Plug[]
}
export type Track = {
  /** Numéro de case dans le moteur : le plus petit libre. */
  id: number
  name: string; color: ColorName; instrument: Instrument
  volume: number; pan: number; mute: boolean; solo: boolean
  eqLow: number; eqMid: number; eqHigh: number; reverb: number; delay: number
  /** Élargit et fait onduler le son, de 0 à 1. */
  chorus?: number
  amp?: Amp
  input?: Input
  automation?: Lane[]
  /** Le bus où elle sort ; absent : la sortie générale. */
  output?: number
  /** Des copies dosées vers d'autres bus. */
  sends?: Send[]
  /** Plugins d'effet, dans l'ordre où le son les traverse. */
  effects?: Plug[]
  clips: Clip[]
}
export type Project = {
  version: 1
  name: string; bpm: number
  looping: boolean; loopStart: number; loopEnd: number
  metronome: boolean; master: number
  tracks: Track[]
  /** Des repères nommés sur la règle : Couplet, Refrain… */
  markers?: Marker[]
  buses?: Bus[]
}
export type Marker = { id: string; beat: number; name: string }
export type Sound = { id: string; name: string; seconds: number; peaks: number[]; factory: boolean }

/** Ce que ses clips contiennent : des notes, des coups, ou du son. */
export const plays = (i: Instrument): 'drums' | 'synth' | 'audio' => (i.kind === 'drums' || i.kind === 'audio' ? i.kind : 'synth')
export const playedAs = (t: Track) => plays(t.instrument)

export const BEATS_PER_BAR = 4
export const MAX_TRACKS = 64
export const MAX_BUSES = 8
export const uid = () => crypto.randomUUID().slice(0, 8)
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** Le tempo auquel un clip audio lit son fichier : le sien s'il est étiré, sinon celui du projet. */
export const readTempo = (c: Clip, bpm: number) => c.tempo ?? bpm
export const clipEnd = (c: Clip) => c.start + c.length
export const projectEnd = (p: Project) => p.tracks.reduce((m, t) => t.clips.reduce((m, c) => Math.max(m, clipEnd(c)), m), 0)

const NAMES = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si']
export const noteName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 2}`
export const isBlack = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12)

/** Volume ↔ course du fader : 0 dB aux quatre cinquièmes, +6 dB tout en haut. */
export const gainToTravel = (g: number) => Math.cbrt(clamp(g, 0, 2) / 2)
export const travelToGain = (t: number) => 2 * clamp(t, 0, 1) ** 3
const number = (v: number, digits: number) => v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const formatDb = (g: number) => (g < 0.0005 ? '−∞' : signed(20 * Math.log10(g), 1)) + ' dB'
export const signed = (v: number, digits = 0) => {
  const r = Number(v.toFixed(digits))
  return (r > 0 ? '+' : r < 0 ? '−' : '') + number(Math.abs(r), digits)
}
export const formatHz = (hz: number) => (hz >= 1000 ? `${number(hz / 1000, 1)} kHz` : `${Math.round(hz)} Hz`)
export const formatTime = (s: number) => (s >= 1 ? `${number(s, 2)} s` : `${Math.round(s * 1000)} ms`)
export const formatPercent = (v: number) => `${Math.round(v * 100)} %`
export const formatPan = (v: number) => (Math.abs(v) < 0.005 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'G' : 'D'}`)
export const formatBeat = (beat: number) => {
  const b = Math.max(0, beat) + 1e-6
  return `${Math.floor(b / BEATS_PER_BAR) + 1}.${Math.floor(b % BEATS_PER_BAR) + 1}.${Math.floor((b % 1) * 4) + 1}`
}
