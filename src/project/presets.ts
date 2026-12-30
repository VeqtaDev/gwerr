/** Les instruments prêts à jouer, par familles. */
import { HOUSE, type Amp, type ColorName, type FmOp, type Instrument, type Pad, type SamplerParams, type SynthParams, type Track } from './types'

export type Group = 'keys' | 'bass' | 'lead' | 'pad' | 'band' | 'pluck' | 'mallet' | 'drums' | 'input' | 'font'
export const GROUPS: { id: Exclude<Group, 'font'>; name: string }[] = [
  { id: 'keys', name: 'Claviers' }, { id: 'bass', name: 'Basses' }, { id: 'lead', name: 'Leads' }, { id: 'pad', name: 'Nappes' }, { id: 'band', name: 'Cordes, voix et vents' },
  { id: 'pluck', name: 'Guitares et pincés' }, { id: 'mallet', name: 'Lames et cloches' }, { id: 'drums', name: 'Batteries' }, { id: 'input', name: 'Micro et guitare' },
]
export type Preset = { id: string; name: string; color: ColorName; group: Group; instrument: Instrument; mix?: Partial<Track> }

/* ---------- Batteries ---------- */

/** Les douze premiers pads gardent leur rôle d'un kit à l'autre : on change de batterie sans refaire le rythme. */
const ROLES = [['kick', 1], ['kick-dry', 0.9], ['snare', 0.8], ['clap', 0.75], ['rim', 0.6], ['hat-closed', 0.45], ['hat-open', 0.42], ['shaker', 0.45], ['tom-low', 0.8], ['tom-high', 0.75], ['bell', 0.4], ['crash', 0.45]] as const
const kit = (swaps: Partial<Record<(typeof ROLES)[number][0], string | [string, number]>> = {}, more: [string, number][] = [], tune = 0): Pad[] => [
  ...ROLES.map(([role, usual]) => {
    const [sound, gain] = [swaps[role] ?? role].flat() as [string, number?]
    return { sound, gain: gain ?? usual, tune }
  }),
  ...more.map(([sound, gain]) => ({ sound, gain, tune })),
]
export const PADS: Pad[] = kit()
const drums = (pads: Pad[]): Instrument => ({ kind: 'drums', pads })

/* ---------- Synthés ---------- */

const synth = (p: Partial<SynthParams>): Instrument => ({
  kind: 'synth',
  params: { waveA: 'saw', waveB: 'saw', mix: 0.5, detune: 8, octave: 0, cutoff: 2400, resonance: 0.15, envAmount: 1, attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.25, ...p },
})
const sampler = (program: number, p: Partial<SamplerParams> = {}): Instrument => ({ kind: 'sampler', font: HOUSE, bank: 0, program, params: { ...OPEN, ...p } })
export const OPEN: SamplerParams = { attack: 0, release: 1, cutoff: 20_000, tune: 0 }
/** Un opérateur : multiple, niveau, attaque, déclin, maintien, relâche, sensibilité, désaccord. */
type Op = [ratio: number, level: number, attack: number, decay: number, sustain: number, release: number, touch?: number, detune?: number]
const op = ([ratio, level, attack, decay, sustain, release, touch = 0.4, detune = 0]: Op): FmOp => ({ ratio, level, attack, decay, sustain, release, touch, detune })
const fm = (algorithm: number, feedback: number, ops: [Op, Op, Op, Op], vibrato = 0): Instrument => ({ kind: 'fm', params: { algorithm, feedback, vibrato, ops: ops.map(op) as [FmOp, FmOp, FmOp, FmOp] } })

const p = (group: Group, id: string, name: string, color: ColorName, instrument: Instrument, mix?: Partial<Track>): Preset => ({ id, name, color, group, instrument, mix })
export const PRESETS: Preset[] = [
  p('keys', 'piano', 'Piano à queue', 'cyan', sampler(0), { reverb: 0.16 }),
  p('keys', 'piano-felt', 'Piano feutré', 'cyan', sampler(1), { reverb: 0.3 }),
  p('keys', 'keys', 'Piano électrique', 'cyan', fm(4, 0.15, [[14, 0.42, 0.001, 0.35, 0, 0.2, 0.9], [1, 0.86, 0.001, 3.2, 0.12, 0.45, 0.5], [1, 0.64, 0.001, 1.9, 0.1, 0.4, 0.9, 2], [1, 0.95, 0.001, 4.2, 0.18, 0.45, 0.5, -2]]), { reverb: 0.2, chorus: 0.35 }),
  p('keys', 'keys-warm', 'Piano électrique chaud', 'cyan', synth({ waveA: 'triangle', waveB: 'sine', mix: 0.4, detune: 3, octave: 1, cutoff: 1100, resonance: 0.05, envAmount: 1.6, attack: 0.003, decay: 1.3, sustain: 0.22, release: 0.35, drive: 0.12, filterDecay: 0.5 }), { reverb: 0.22, chorus: 0.45 }),
  p('keys', 'clav', 'Clavinet', 'cyan', fm(0, 0.62, [[3, 0.6, 0.001, 0.4, 0.25, 0.08, 0.7], [1, 0.52, 0.001, 0.6, 0.2, 0.08, 0.6], [2, 0.6, 0.001, 0.8, 0.2, 0.08, 0.7], [1, 0.95, 0.001, 1.3, 0.12, 0.07, 0.5]]), { reverb: 0.08 }),
  p('keys', 'harpsichord', 'Clavecin', 'cyan', synth({ waveA: 'square', waveB: 'saw', mix: 0.55, detune: 3, octave: 1, cutoff: 5200, resonance: 0.12, envAmount: 1.4, attack: 0.001, decay: 0.9, sustain: 0, release: 0.12, filterDecay: 0.4, pwm: 0.5 }), { reverb: 0.22 }),
  p('keys', 'organ', 'Orgue à tirettes', 'cyan', sampler(2), { reverb: 0.18, volume: 0.8 }),
  p('keys', 'accordion', 'Accordéon', 'cyan', sampler(3), { reverb: 0.15, volume: 0.95 }),

  p('bass', 'bass', 'Basse ronde', 'indigo', synth({ waveA: 'square', waveB: 'saw', mix: 0.35, detune: 4, octave: -1, cutoff: 260, resonance: 0.2, envAmount: 2.4, attack: 0.003, decay: 0.3, sustain: 0.55, release: 0.09, filterDecay: 0.2, sub: 0.55, drive: 0.2, steep: true })),
  p('bass', 'bass-electric', 'Basse électrique', 'indigo', sampler(6)),
  p('bass', 'bass-upright', 'Contrebasse', 'indigo', sampler(7), { reverb: 0.08 }),
  p('bass', 'bass-808', 'Basse 808', 'indigo', synth({ waveA: 'sine', waveB: 'triangle', mix: 0.12, detune: 0, cutoff: 1400, resonance: 0, envAmount: 1.5, attack: 0.002, decay: 2.2, sustain: 0, release: 0.3, filterDecay: 0.05, drive: 0.38 }), { volume: 1.1 }),
  p('bass', 'bass-sub', 'Infrabasse', 'indigo', synth({ waveA: 'sine', waveB: 'triangle', mix: 0.18, detune: 0, cutoff: 420, resonance: 0, envAmount: 0, attack: 0.006, decay: 0.2, sustain: 0.95, release: 0.08 }), { volume: 1.1 }),
  p('bass', 'bass-16', 'Basse 16 bits', 'indigo', fm(0, 0.55, [[1, 0.72, 0.001, 0.5, 0.35, 0.08, 0.5], [2, 0.6, 0.001, 0.35, 0.2, 0.08, 0.5], [1, 0.66, 0.001, 0.7, 0.3, 0.08, 0.6], [1, 1, 0.001, 1.6, 0.5, 0.07, 0.3]])),
  p('bass', 'bass-acid', 'Basse acide', 'indigo', synth({ waveA: 'saw', waveB: 'square', mix: 0, detune: 0, cutoff: 300, resonance: 0.78, envAmount: 3.2, attack: 0.002, decay: 0.3, sustain: 0.5, release: 0.05, filterDecay: 0.17, steep: true, drive: 0.35 }), { volume: 0.7 }),
  p('bass', 'bass-reese', 'Basse qui gronde', 'indigo', synth({ waveA: 'saw', waveB: 'saw', mix: 0.5, detune: 19, cutoff: 620, resonance: 0.12, envAmount: 0.3, attack: 0.01, decay: 0.4, sustain: 0.9, release: 0.12, voices: 3, spread: 22, sub: 0.5, steep: true, drive: 0.3 }), { volume: 0.9 }),

  p('lead', 'lead', 'Lead brillant', 'pink', synth({ waveA: 'square', waveB: 'saw', mix: 0.55, detune: 8, cutoff: 3600, resonance: 0.24, envAmount: 0.9, attack: 0.006, decay: 0.4, sustain: 0.7, release: 0.2, voices: 3, spread: 12, width: 0.5, vibrato: 0.12, filterDecay: 0.25 }), { delay: 0.22, reverb: 0.18, volume: 0.6 }),
  p('lead', 'lead-super', 'Super dents de scie', 'pink', synth({ mix: 0.35, octave: 1, detune: 6, cutoff: 7800, resonance: 0.06, envAmount: 0.6, attack: 0.004, decay: 0.5, sustain: 0.8, release: 0.28, voices: 7, spread: 32, width: 0.9 }), { reverb: 0.25, delay: 0.15, volume: 0.55 }),
  p('lead', 'lead-8', 'Lead 8 bits', 'pink', synth({ waveA: 'square', waveB: 'square', mix: 0, detune: 0, cutoff: 15_000, resonance: 0, envAmount: 0, attack: 0.001, decay: 0.12, sustain: 0.7, release: 0.03, vibrato: 0.18 }), { delay: 0.18, volume: 0.5 }),
  p('lead', 'lead-16', 'Lead 16 bits', 'pink', fm(4, 0.72, [[1, 0.72, 0.001, 0.8, 0.55, 0.1, 0.4], [1, 0.95, 0.004, 1, 0.8, 0.12, 0.3, 4], [2, 0.6, 0.001, 0.8, 0.45, 0.1, 0.5], [1, 0.9, 0.004, 1, 0.8, 0.12, 0.3, -4]], 0.2), { delay: 0.25, reverb: 0.12, volume: 0.65 }),
  p('lead', 'lead-whistle', 'Lead sifflé', 'pink', synth({ waveA: 'sine', waveB: 'triangle', mix: 0.35, detune: 2, cutoff: 5200, resonance: 0, envAmount: 0, attack: 0.03, decay: 0.3, sustain: 0.9, release: 0.16, vibrato: 0.28, noise: 0.03 }), { delay: 0.28, reverb: 0.28, volume: 0.65 }),
  p('lead', 'lead-fire', 'Lead saturé', 'pink', synth({ waveA: 'saw', waveB: 'square', mix: 0.4, detune: 7, cutoff: 2300, resonance: 0.35, envAmount: 1.2, attack: 0.006, decay: 0.5, sustain: 0.8, release: 0.16, drive: 0.75, vibrato: 0.2, steep: true }), { delay: 0.2, reverb: 0.15, volume: 0.5 }),

  p('pad', 'pad', 'Nappe douce', 'mint', synth({ detune: 9, cutoff: 850, resonance: 0.08, envAmount: 0.9, attack: 0.6, decay: 1.8, sustain: 0.85, release: 1.5, voices: 5, spread: 20, width: 0.9, steep: true }), { reverb: 0.5, volume: 0.65, chorus: 0.3 }),
  p('pad', 'pad-warm', 'Nappe analogique', 'mint', synth({ waveA: 'square', waveB: 'saw', mix: 0.45, detune: 7, octave: -1, cutoff: 700, resonance: 0.12, envAmount: 1.1, attack: 0.35, decay: 2, sustain: 0.8, release: 1.1, voices: 3, spread: 14, width: 0.8, pwm: 0.8 }), { reverb: 0.4, volume: 0.65, chorus: 0.5 }),
  p('pad', 'pad-glass', 'Nappe de verre', 'mint', sampler(19), { reverb: 0.45, volume: 0.9 }),
  p('pad', 'pad-sweep', 'Nappe qui s’ouvre', 'mint', synth({ detune: 11, octave: 1, mix: 0.4, cutoff: 260, resonance: 0.3, envAmount: 4, attack: 0.2, decay: 3, sustain: 0.8, release: 1.6, voices: 5, spread: 24, width: 1, filterDecay: 3.5, steep: true }), { reverb: 0.45, delay: 0.2, volume: 0.5 }),
  p('pad', 'pad-ice', 'Nappe glacée', 'mint', fm(5, 0.2, [[3, 0.5, 1.2, 4, 0.5, 1.6, 0.3], [1, 0.82, 0.7, 2, 0.85, 1.8, 0.3, 5], [2, 0.7, 0.9, 2, 0.7, 1.8, 0.3, -6], [4, 0.52, 1.4, 3, 0.4, 2, 0.3, 3]]), { reverb: 0.55, chorus: 0.5, volume: 0.8 }),

  p('band', 'strings', 'Cordes', 'purple', sampler(9), { reverb: 0.35, volume: 0.9 }),
  p('band', 'pizzicato', 'Cordes pizzicato', 'purple', sampler(10), { reverb: 0.35 }),
  p('band', 'choir', 'Chœur « ah »', 'purple', sampler(11), { reverb: 0.45, volume: 0.8 }),
  p('band', 'choir-ooh', 'Chœur « ouh »', 'purple', sampler(12), { reverb: 0.45, volume: 0.95 }),
  p('band', 'brass', 'Cuivres', 'purple', sampler(13), { reverb: 0.25, volume: 0.8 }),
  p('band', 'brass-16', 'Cuivres 16 bits', 'purple', fm(4, 0.6, [[1, 0.66, 0.05, 0.6, 0.7, 0.12, 0.5], [1, 0.95, 0.02, 1, 0.9, 0.12, 0.3, 5], [1, 0.64, 0.07, 0.8, 0.7, 0.12, 0.5], [1, 0.95, 0.02, 1, 0.9, 0.12, 0.3, -5]]), { reverb: 0.18, volume: 0.65 }),
  p('band', 'brass-synth', 'Cuivres de synthé', 'purple', synth({ detune: 9, cutoff: 480, resonance: 0.1, envAmount: 2.8, attack: 0.04, decay: 0.7, sustain: 0.7, release: 0.2, voices: 3, spread: 14, width: 0.6, filterDecay: 0.6 }), { reverb: 0.25, volume: 0.65 }),
  p('band', 'flute', 'Flûte', 'purple', sampler(14), { reverb: 0.3 }),

  p('pluck', 'guitar-nylon', 'Guitare classique', 'green', sampler(4), { reverb: 0.2 }),
  p('pluck', 'guitar-steel', 'Guitare folk', 'green', sampler(5), { reverb: 0.18 }),
  p('pluck', 'guitar-electric', 'Guitare électrique claire', 'green', sampler(20), { reverb: 0.2, chorus: 0.3 }),
  p('pluck', 'guitar-crunch', 'Guitare électrique saturée', 'green', sampler(20), { reverb: 0.12, volume: 0.6, amp: { gate: 0.1, drive: 0.62, bass: 0.5, middle: 0.6, treble: 0.55, cabinet: true, level: 0.7 } }),
  p('pluck', 'harp', 'Harpe', 'green', sampler(8), { reverb: 0.38 }),
  p('pluck', 'pluck', 'Cordes pincées', 'green', synth({ waveA: 'triangle', waveB: 'saw', mix: 0.45, detune: 5, cutoff: 520, resonance: 0.26, envAmount: 3.6, attack: 0.001, decay: 0.42, sustain: 0, release: 0.3, voices: 3, spread: 10, width: 0.6, filterDecay: 0.16 }), { delay: 0.28, reverb: 0.25 }),
  p('pluck', 'pluck-house', 'Pincé house', 'green', synth({ mix: 0.4, octave: 1, detune: 6, cutoff: 650, resonance: 0.18, envAmount: 3.8, attack: 0.001, decay: 0.34, sustain: 0, release: 0.2, voices: 7, spread: 24, width: 0.8, filterDecay: 0.13, steep: true }), { delay: 0.25, reverb: 0.28, volume: 1.0 }),
  p('pluck', 'pluck-16', 'Pincé 16 bits', 'green', fm(2, 0.4, [[3, 0.6, 0.001, 0.25, 0, 0.1, 0.7], [7, 0.46, 0.001, 0.15, 0, 0.1, 0.7], [1, 0.62, 0.001, 0.5, 0.05, 0.2, 0.7], [1, 1, 0.001, 1.4, 0, 0.3, 0.4]]), { delay: 0.25, reverb: 0.15 }),

  p('mallet', 'marimba', 'Marimba', 'yellow', sampler(15), { reverb: 0.22 }),
  p('mallet', 'vibraphone', 'Vibraphone', 'yellow', sampler(16), { reverb: 0.28 }),
  p('mallet', 'kalimba', 'Kalimba', 'yellow', sampler(17), { reverb: 0.28 }),
  p('mallet', 'music-box', 'Boîte à musique', 'yellow', sampler(18), { reverb: 0.35 }),
  p('mallet', 'bells', 'Cloches', 'yellow', fm(4, 0, [[3.5, 0.66, 0.001, 3, 0, 2, 0.5], [1, 0.95, 0.001, 5.5, 0, 2.6, 0.4], [7.07, 0.5, 0.001, 1.6, 0, 1.4, 0.6], [2, 0.7, 0.001, 3.8, 0, 2, 0.5, 6]]), { reverb: 0.4 }),
  p('mallet', 'bells-16', 'Carillon 16 bits', 'yellow', fm(5, 0.35, [[4, 0.52, 0.001, 0.9, 0, 0.6, 0.6], [1, 0.9, 0.001, 1.8, 0, 0.8, 0.4], [4, 0.66, 0.001, 0.9, 0, 0.6, 0.5], [8, 0.5, 0.001, 0.5, 0, 0.4, 0.5]]), { delay: 0.22, reverb: 0.2 }),

  p('drums', 'drums', 'Boîte à rythmes', 'orange', drums(kit({}, [['snap', 0.6], ['tambourine', 0.4], ['ride', 0.4], ['conga-high', 0.6]]))),
  p('drums', 'kit-live', 'Batterie acoustique', 'orange', drums(kit({ kick: ['kick-live', 0.9], 'kick-dry': ['kick-live', 0.7], snare: ['snare-live', 1], clap: 'snare', 'hat-closed': ['hat-live', 0.75], 'hat-open': ['hat-live-open', 0.6], shaker: 'tambourine', bell: 'ride' }, [['conga-low', 0.7], ['conga-high', 0.6], ['triangle', 0.3], ['shaker', 0.4]])), { reverb: 0.12 }),
  p('drums', 'kit-trap', 'Kit trap', 'orange', drums(kit({ kick: 'kick-boom', 'kick-dry': 'kick-house', snare: 'snare-trap', clap: 'clap-wide', 'hat-closed': 'hat-trap', shaker: 'snap' }, [['riser', 0.4], ['crash-reverse', 0.4], ['impact', 0.7], ['triangle', 0.3]]))),
  p('drums', 'kit-house', 'Kit house', 'orange', drums(kit({ kick: 'kick-house', 'kick-dry': 'kick', clap: 'clap-wide', shaker: 'tambourine', 'tom-low': 'conga-low', 'tom-high': 'conga-high', bell: 'ride' }, [['shaker', 0.4], ['snap', 0.5], ['riser', 0.4], ['impact', 0.7]]))),
  p('drums', 'kit-dusty', 'Kit poussiéreux', 'orange', drums(kit({ kick: 'kick-dusty', 'kick-dry': 'kick-dusty', snare: ['snare-dusty', 0.95], clap: 'snap', 'hat-closed': ['hat-live', 0.6], 'hat-open': 'hat-live-open', bell: 'ride' }, [['vinyl', 0.5], ['tambourine', 0.35], ['conga-low', 0.6], ['triangle', 0.3]], -2)), { eqHigh: -3 }),

  p('input', 'guitar', 'Guitare ou basse', 'red', { kind: 'audio' }, { input: { channel: 0, monitor: true }, amp: { gate: 0.3, drive: 0.45, bass: 0.5, middle: 0.6, treble: 0.55, cabinet: true, level: 0.7 }, reverb: 0.12 }),
  p('input', 'voice', 'Voix ou micro', 'yellow', { kind: 'audio' }, { input: { channel: 0, monitor: false }, eqLow: -4, reverb: 0.18 }),
]
for (const x of PRESETS) if (x.instrument.kind !== 'audio' && x.instrument.kind !== 'plugin') x.instrument.preset = x.id
export const presetById = (id: string) => PRESETS.find((x) => x.id === id)!

/** L'instrument le plus proche de chaque numéro General MIDI, par tranches : le dernier numéro de chacune. */
const MIDI: [last: number, id: string][] = [
  [3, 'piano'], [5, 'keys'], [6, 'harpsichord'], [7, 'clav'], [9, 'music-box'], [10, 'music-box'], [11, 'vibraphone'], [13, 'marimba'], [15, 'bells'], [20, 'organ'], [23, 'accordion'],
  [24, 'guitar-nylon'], [25, 'guitar-steel'], [28, 'guitar-electric'], [31, 'guitar-crunch'], [32, 'bass-upright'], [37, 'bass-electric'], [39, 'bass'], [44, 'strings'], [45, 'pizzicato'], [46, 'harp'], [47, 'marimba'],
  [51, 'strings'], [52, 'choir'], [54, 'choir-ooh'], [61, 'brass'], [63, 'brass-synth'], [71, 'brass'], [79, 'flute'], [80, 'lead-8'], [81, 'lead'], [82, 'lead-whistle'], [84, 'lead-fire'], [87, 'lead-super'],
  [91, 'pad'], [92, 'pad-glass'], [95, 'pad-sweep'], [98, 'bells'], [103, 'pad-ice'], [107, 'guitar-nylon'], [108, 'kalimba'], [111, 'strings'], [114, 'bells'], [119, 'marimba'], [127, 'pad'],
]
export const midiPreset = (program: number) => presetById(MIDI.find(([last]) => program <= last)?.[1] ?? 'piano')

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
export const trackFrom = (preset: Preset, id: number): Track => ({ ...blankTrack(id), name: preset.name.slice(0, 40), color: preset.color, instrument: structuredClone(preset.instrument), ...structuredClone(preset.mix) })
