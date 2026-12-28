import { PRESETS, trackFrom } from './presets'
import { uid, type Clip, type Note, type Project } from './types'

type Raw = [start: number, length: number, pitch: number, velocity?: number]
const notes = (list: Raw[]): Note[] => list.map(([start, length, pitch, velocity = 0.8]) => ({ id: uid(), start, length, pitch, velocity }))
const clip = (name: string, start: number, length: number, pattern: number, list: Raw[]): Clip => ({ id: uid(), name, start, length, offset: 0, pattern, notes: notes(list) })
const steps = (pad: number, at: string, velocity = 0.9): Raw[] => [...at].flatMap((c, i): Raw[] => (c === '.' ? [] : [[i / 4, 0.25, pad, c === 'x' ? velocity : velocity * 0.55]]))

/** Fa mineur 9, Ré♭ majeur 7, La♭ majeur 7, Mi♭ 7 : une mesure et demie de respiration entre chaque. */
const CHORDS = [[53, 60, 63, 68, 72], [49, 56, 60, 65, 68], [56, 60, 63, 67, 72], [51, 58, 61, 65, 67]]
const ROOTS = [41, 37, 44, 39]

/** Le morceau d'accueil : composé pour Gwerr, 16 mesures. */
export function demoProject(): Project {
  const from = (id: string, slot: number) => trackFrom(PRESETS.find((p) => p.id === id)!, slot)
  const drums = from('drums', 0)
  drums.name = 'Batterie'
  const groove = [...steps(0, 'x.....x...x.....'), ...steps(3, '....x.......x...', 0.8), ...steps(5, 'x.o.x.o.x.oox.o.', 0.75), ...steps(6, '..............x.', 0.7), ...steps(7, 'o.oxo.oxo.oxo.ox', 0.6)]
  drums.clips = [
    clip('Intro', 0, 16, 4, [...steps(5, 'x.o.x.o.x.oox.o.', 0.6), ...steps(7, 'o.oxo.oxo.oxo.ox', 0.55)]),
    clip('Groove', 16, 28, 4, groove),
    clip('Relance', 44, 4, 4, [...steps(0, 'x.....x...x.....'), ...steps(2, '....x.....x.xxxx', 0.75), ...steps(9, '........x.x.....', 0.8), ...steps(8, '.........x.x....', 0.8)]),
    clip('Groove', 48, 16, 4, [...groove, ...steps(11, 'x...............', 0.6)]),
  ]
  const bass = from('bass', 1)
  bass.name = 'Basse'
  const line = ROOTS.flatMap((r, i): Raw[] => [[i * 4, 0.7, r, 0.95], [i * 4 + 1.5, 0.4, r, 0.7], [i * 4 + 2.5, 0.45, r + 12, 0.75], [i * 4 + 3.25, 0.6, r + 7, 0.8]])
  bass.clips = [clip('Ligne de basse', 16, 48, 16, line)]
  const keys = from('keys', 2)
  keys.name = 'Accords'
  const comp = CHORDS.flatMap((c, i): Raw[] => [...c.map((p): Raw => [i * 4, 1.4, p, 0.62]), ...c.slice(1).map((p): Raw => [i * 4 + 1.75, 1.6, p, 0.5])])
  keys.clips = [clip('Accords', 0, 32, 16, comp), clip('Accords', 32, 32, 16, comp)]
  const pluck = from('pluck', 3)
  pluck.name = 'Mélodie'
  pluck.volume = 0.7
  pluck.clips = [clip('Thème', 24, 24, 8, [[0, 0.5, 72], [0.75, 0.5, 75], [1.5, 0.75, 77, 0.9], [2.5, 0.5, 75], [3.25, 0.75, 72], [4, 0.5, 68], [4.75, 0.5, 72], [5.5, 1, 75, 0.9], [6.75, 0.5, 70], [7.25, 0.5, 72]])]
  const pad = from('pad', 4)
  pad.name = 'Nappe'
  pad.clips = [clip('Nappe', 32, 32, 16, CHORDS.flatMap((c, i): Raw[] => c.slice(1, 4).map((p): Raw => [i * 4, 4, p + 12, 0.6])))]
  return { version: 1, name: 'Fin de soirée', bpm: 92, looping: false, loopStart: 16, loopEnd: 32, metronome: false, master: 0.9, tracks: [drums, bass, keys, pluck, pad] }
}

export const emptyProject = (): Project => ({ version: 1, name: 'Sans titre', bpm: 120, looping: false, loopStart: 0, loopEnd: 16, metronome: false, master: 0.9, tracks: [trackFrom(PRESETS[0], 0)] })
