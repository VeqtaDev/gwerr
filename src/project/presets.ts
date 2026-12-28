import type { Amp, ColorName, Instrument, Pad, SynthParams, Track } from './types'

export const PADS: Pad[] = [
  { sound: 'kick', gain: 1, tune: 0 },
  { sound: 'kick-dry', gain: 0.9, tune: 0 },
  { sound: 'snare', gain: 0.8, tune: 0 },
  { sound: 'clap', gain: 0.75, tune: 0 },
  { sound: 'rim', gain: 0.6, tune: 0 },
  { sound: 'hat-closed', gain: 0.45, tune: 0 },
  { sound: 'hat-open', gain: 0.42, tune: 0 },
  { sound: 'shaker', gain: 0.45, tune: 0 },
  { sound: 'tom-low', gain: 0.8, tune: 0 },
  { sound: 'tom-high', gain: 0.75, tune: 0 },
  { sound: 'bell', gain: 0.4, tune: 0 },
  { sound: 'crash', gain: 0.45, tune: 0 },
]

const synth = (p: Partial<SynthParams>): Instrument => ({
  kind: 'synth',
  params: { waveA: 'saw', waveB: 'saw', mix: 0.5, detune: 8, octave: 0, cutoff: 2400, resonance: 0.15, envAmount: 1, attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.25, ...p },
})

export type Preset = { id: string; name: string; color: ColorName; instrument: Instrument; mix?: Partial<Track> }
export const PRESETS: Preset[] = [
  { id: 'drums', name: 'Boîte à rythmes', color: 'orange', instrument: { kind: 'drums', pads: PADS } },
  { id: 'bass', name: 'Basse ronde', color: 'indigo', instrument: synth({ waveA: 'square', waveB: 'sine', mix: 0.55, detune: 0, octave: -1, cutoff: 320, resonance: 0.18, envAmount: 2.1, decay: 0.22, sustain: 0.45, release: 0.09 }) },
  { id: 'keys', name: 'Piano électrique', color: 'cyan', instrument: synth({ waveA: 'sine', waveB: 'triangle', mix: 0.35, detune: 3, octave: 1, cutoff: 1900, resonance: 0.05, envAmount: 1.3, attack: 0.003, decay: 1.1, sustain: 0.2, release: 0.35 }), mix: { reverb: 0.25 } },
  { id: 'pad', name: 'Nappe douce', color: 'mint', instrument: synth({ detune: 14, cutoff: 900, resonance: 0.08, envAmount: 0.9, attack: 0.6, decay: 1.2, sustain: 0.8, release: 1.4 }), mix: { reverb: 0.5, volume: 0.6 } },
  { id: 'lead', name: 'Lead brillant', color: 'pink', instrument: synth({ waveA: 'square', waveB: 'saw', mix: 0.45, detune: 9, cutoff: 3400, resonance: 0.22, envAmount: 0.8, attack: 0.008, decay: 0.4, sustain: 0.65, release: 0.2 }), mix: { delay: 0.25, reverb: 0.2, volume: 0.6 } },
  { id: 'pluck', name: 'Cordes pincées', color: 'green', instrument: synth({ waveA: 'triangle', waveB: 'saw', mix: 0.4, detune: 5, cutoff: 700, resonance: 0.28, envAmount: 3, attack: 0.001, decay: 0.24, sustain: 0, release: 0.22 }), mix: { delay: 0.3, reverb: 0.25 } },
  { id: 'guitar', name: 'Guitare ou basse', color: 'red', instrument: { kind: 'audio' }, mix: { input: { channel: 0, monitor: true }, amp: { gate: 0.3, drive: 0.45, bass: 0.5, middle: 0.6, treble: 0.55, cabinet: true, level: 0.7 }, reverb: 0.12 } },
  { id: 'voice', name: 'Voix ou micro', color: 'yellow', instrument: { kind: 'audio' }, mix: { input: { channel: 0, monitor: false }, eqLow: -4, reverb: 0.18 } },
]

/** Trois sons d'ampli pour partir. */
export const AMPS: { id: string; name: string; amp: Amp }[] = [
  { id: 'clean', name: 'Clair', amp: { gate: 0.15, drive: 0.08, bass: 0.55, middle: 0.45, treble: 0.6, cabinet: true, level: 0.75 } },
  { id: 'crunch', name: 'Crunch', amp: { gate: 0.3, drive: 0.45, bass: 0.5, middle: 0.6, treble: 0.55, cabinet: true, level: 0.7 } },
  { id: 'lead', name: 'Saturé', amp: { gate: 0.45, drive: 0.85, bass: 0.6, middle: 0.4, treble: 0.6, cabinet: true, level: 0.65 } },
]

export const blankTrack = (id: number): Track => ({
  id, name: 'Piste', color: 'blue', instrument: { kind: 'audio' },
  volume: 0.8, pan: 0, mute: false, solo: false, eqLow: 0, eqMid: 0, eqHigh: 0, reverb: 0, delay: 0, clips: [],
})
export const trackFrom = (preset: Preset, id: number): Track => ({ ...blankTrack(id), name: preset.name, color: preset.color, instrument: structuredClone(preset.instrument), ...structuredClone(preset.mix) })
