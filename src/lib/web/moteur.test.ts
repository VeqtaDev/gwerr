/** Le vrai moteur, celui que la page joue : les courbes et l'export par étapes. */
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { addPoint } from '@/project/automation'
import { PRESETS, trackFrom } from '@/project/presets'
import type { Bus, Param, Project, Track } from '@/project/types'
import { phrase } from '@/project/listen'
import { encode, FACTORY } from './encode'

type X = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory }
const x = (await WebAssembly.instantiate(readFileSync(new URL('./moteur.wasm', import.meta.url)), {})).instance.exports as X
x.init(48_000)

/** Le morceau rendu : crêtes gauche et droite de chaque demi-seconde. */
function render(shape: (t: Track) => void) {
  const t = { ...trackFrom(PRESETS.find((p) => p.id === 'pad')!, 0), reverb: 0, delay: 0 }
  t.clips = [{ id: 'c', name: 'c', start: 0, length: 8, offset: 0, pattern: 0, notes: [{ id: 'n', start: 0, length: 8, pitch: 57, velocity: 1 }] }]
  shape(t)
  const p: Project = { version: 1, name: 'x', bpm: 120, looping: false, loopStart: 0, loopEnd: 0, metronome: false, master: 1, tracks: [t] }
  const numbers = encode(p, new Map())
  const inbox = x.inbox(numbers.length)
  new Float64Array(x.memory.buffer, inbox, numbers.length).set(numbers)
  x.export_start(48_000)
  const steps = [x.export_step()]
  while (steps.at(-1)! < 1) steps.push(x.export_step())
  const size = x.export_wav()
  const v = new DataView(x.memory.buffer, x.bytes(), size)
  const at = size - (4 * 48_000 + 3 * 48_000) * 6
  const sample = (i: number) => Math.abs(v.getInt16(at + i * 3 + 1, true) / 32_768)
  const peaks = Array.from({ length: 14 }, (_, s) => [0, 1].map((ch) => { let m = 0; for (let k = s * 24_000; k < (s + 1) * 24_000; k++) m = Math.max(m, sample(k * 2 + ch)); return m }))
  return { steps, bits: v.getUint16(34, true), peaks }
}
const curve = (param: Param, ...points: [number, number][]) => (t: Track) => points.forEach(([b, v]) => addPoint(t, param, b, v))

test('l’export avance par étapes jusqu’à un fichier entier en 24 bits', () => {
  const { steps, bits, peaks } = render(() => {})
  expect(steps.length).toBeGreaterThan(2)
  expect(steps.every((s, i) => !i || s > steps[i - 1])).toBe(true)
  expect(bits).toBe(24)
  expect(peaks[4][0]).toBeGreaterThan(0.02)
})
test('une courbe de volume fait un fondu', () => {
  const { peaks } = render(curve('volume', [0, 0.8], [8, 0]))
  expect(peaks[2][0]).toBeGreaterThan(peaks[4][0])
  expect(peaks[4][0]).toBeGreaterThan(peaks[6][0])
  expect(peaks[9][0]).toBeLessThan(0.001)
})
test('une courbe de balance passe de gauche à droite', () => {
  const { peaks } = render(curve('pan', [0, 0], [3.9, 0], [4.1, 1]))
  expect(peaks[2][1]).toBeLessThan(0.001)
  expect(peaks[6][0]).toBeLessThan(0.001)
  expect(peaks[6][1]).toBeGreaterThan(0.02)
})
test('fermer le filtre étouffe le son ; couper la piste l’emporte sur la courbe', () => {
  expect(render(curve('cutoff', [0, 0.05])).peaks[4][0]).toBeLessThan(render(curve('cutoff', [0, 1])).peaks[4][0] * 0.5)
  expect(render((t) => { curve('volume', [0, 1])(t); t.mute = true }).peaks[4][0]).toBe(0)
})

/** Le début d'un morceau rendu, en gauche et droite, à 48 kHz. */
function play(p: Partial<Project>, numbers = new Map<string, number>()) {
  const list = encode({ version: 1, name: 'x', bpm: 120, looping: false, loopStart: 0, loopEnd: 0, metronome: false, master: 1, tracks: [], ...p }, numbers)
  const at = x.inbox(list.length)
  new Float64Array(x.memory.buffer, at, list.length).set(list)
  x.export_start(48_000)
  while (x.export_step() < 1);
  const size = x.export_wav()
  const v = new DataView(x.memory.buffer, x.bytes(), size)
  let from = 12
  while (v.getUint32(from) !== 0x64617461) from += 8 + v.getUint32(from + 4, true)
  from += 8
  const n = (size - from) / 6
  return [0, 1].map((ch) => Float32Array.from({ length: n }, (_, i) => v.getInt16(from + i * 6 + ch * 3 + 1, true) / 32_768))
}
/** La hauteur jouée autour d'un instant, par passages à zéro. */
function hertz(s: Float32Array, at: number, seconds = 0.2) {
  let first = -1, last = 0, turns = -1
  for (let i = Math.round(at * 48_000); i < (at + seconds) * 48_000; i++) if (s[i - 1] < 0 && s[i] >= 0) { if (first < 0) first = i; last = i; turns++ }
  return (turns * 48_000) / (last - first)
}
const loud = (s: Float32Array, a: number, b: number) => s.slice(a * 48_000, b * 48_000).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const roughest = (s: Float32Array, a: number, b: number) => { let m = 0; for (let i = a * 48_000 + 1; i < b * 48_000; i++) m = Math.max(m, Math.abs(s[i] - s[i - 1])); return m }

/** Une sinusoïde pure : la hauteur s'y mesure sans doute possible. */
const sine = (notes: [start: number, length: number, pitch: number, slide?: boolean][], more: Partial<Track> = {}): Track => ({
  ...trackFrom(PRESETS.find((p) => p.id === 'pad')!, 0), reverb: 0, delay: 0,
  instrument: { kind: 'synth', params: { waveA: 'sine', waveB: 'sine', mix: 0, detune: 0, octave: 0, cutoff: 18_000, resonance: 0, envAmount: 0, attack: 0.005, decay: 0.1, sustain: 1, release: 0.05 } },
  clips: [{ id: 'c', name: 'c', start: 0, length: 16, offset: 0, pattern: 0, notes: notes.map(([start, length, pitch, slide], i) => ({ id: `${i}`, start, length, pitch, velocity: 1, slide })) }],
  ...more,
})

test('un glissé tire la note tenue jusqu’à sa hauteur, sans rejouer', () => {
  // La (220 Hz) tenu quatre noires ; à la deuxième, une noire de glissé vers l’octave.
  const [s] = play({ tracks: [sine([[0, 4, 57], [2, 1, 69, true]])] })
  expect(hertz(s, 0.5)).toBeCloseTo(220, 0)
  expect(hertz(s, 1.22, 0.06)).toBeGreaterThan(280)
  expect(hertz(s, 1.22, 0.06)).toBeLessThan(345)
  expect(hertz(s, 1.6)).toBeCloseTo(440, 0)
  // Une seule voix, continue : ni coup de niveau, ni saut.
  expect(loud(s, 1.6, 1.9)).toBeCloseTo(loud(s, 0.5, 0.9), 1)
})
test('un glissé prolonge la note qui finit à son départ, et tire la plus proche d’un accord', () => {
  const [s] = play({ tracks: [sine([[0, 2, 57], [2, 2, 64, true]])] })
  expect(loud(s, 1.9, 1.98)).toBeGreaterThan(0.1)
  expect(hertz(s, 1.93, 0.05)).toBeGreaterThan(300)
  // Deux glissés d’affilée partent chacun de la hauteur atteinte.
  const [chain] = play({ tracks: [sine([[0, 6, 57], [1, 0.5, 69, true], [3, 0.5, 57, true]])] })
  expect(hertz(chain, 1)).toBeCloseTo(440, 0)
  expect(hertz(chain, 2)).toBeCloseTo(220, 0)
  // Sans note à tirer, il se joue comme une note.
  expect(hertz(play({ tracks: [sine([[0, 2, 69, true]])] })[0], 0.4)).toBeCloseTo(440, 0)
})

/** Un son de la page : une seconde à 330 Hz puis une seconde de silence. */
const tone = (() => {
  const n = 88_200
  // La place d'abord : la mémoire peut grandir, et l'ancienne vue ne vaut plus rien.
  const at = x.audio(n * 2)
  const to = new Float32Array(x.memory.buffer, at, n * 2)
  for (let i = 0; i < n; i++) to[i] = to[n + i] = i < 44_100 ? 0.5 * Math.sin((2 * Math.PI * 330 * i) / 44_100) : 0
  x.add_sound(7, 44_100)
  return new Map([['son', 7]])
})()
const audio = (more: object): Track => ({ ...sine([]), instrument: { kind: 'audio' }, volume: 1, clips: [{ id: 'c', name: 'c', start: 0, length: 16, offset: 0, pattern: 0, notes: [], sample: 'son', ...more }] })

test('un son étiré dure plus ou moins longtemps à la même hauteur, sans claquer', () => {
  for (const [tempo, lasts] of [[120, 1], [240, 2], [80, 0.667], [60, 0.5]]) {
    const [s] = play({ tracks: [audio({ tempo })] }, tone)
    expect(hertz(s, 0.15, lasts * 0.6), `tempo ${tempo}`).toBeCloseTo(330, -0.5)
    expect(loud(s, 0.1, lasts - 0.06)).toBeGreaterThan(0.45)
    expect(loud(s, lasts + 0.06, lasts + 0.4), `fin à ${lasts}`).toBeLessThan(0.02)
    // Un saut entre deux grains se verrait : la sinusoïde ne bouge pas de plus de 0,022 par image.
    expect(roughest(s, 0.05, lasts - 0.1)).toBeLessThan(0.03)
  }
})
test('changer la hauteur d’un son ne change pas sa durée', () => {
  for (const [tune, hz] of [[12, 660], [-12, 165], [7, 494.4]]) {
    const [s] = play({ tracks: [audio({ tune })] }, tone)
    expect(Math.abs(hertz(s, 0.15, 0.6) - hz) / hz, `${tune} demi-tons`).toBeLessThan(0.01)
    expect(loud(s, 0.8, 0.94)).toBeGreaterThan(0.45)
    expect(loud(s, 1.06, 1.4)).toBeLessThan(0.02)
  }
})

const bus = (more: Partial<Bus> = {}): Bus => ({ id: 3, name: 'Bus', color: 'red', volume: 1, pan: 0, mute: false, eqLow: 0, eqMid: 0, eqHigh: 0, drive: 0, squeeze: 0, reverb: 0, delay: 0, ...more })
test('un bus neutre ne change rien ; il coupe, place et dose ce qui y passe', () => {
  const t = (more: Partial<Track> = {}) => sine([[0, 4, 57]], more)
  const straight = play({ tracks: [t()] })[0]
  const through = play({ tracks: [t({ output: 3 })], buses: [bus()] })[0]
  expect(straight.reduce((m, v, i) => Math.max(m, Math.abs(v - through[i])), 0)).toBeLessThan(0.001)
  expect(loud(play({ tracks: [t({ output: 3 })], buses: [bus({ mute: true })] })[0], 0, 2)).toBe(0)
  const [l, r] = play({ tracks: [t({ output: 3 })], buses: [bus({ pan: -1 })] })
  expect([loud(l, 0.5, 1) > 0.1, loud(r, 0.5, 1) < 0.001]).toEqual([true, true])
  // Un envoi s’ajoute au son direct ; un bus disparu rend la piste à la sortie.
  expect(loud(play({ tracks: [t({ sends: [{ bus: 3, amount: 0.5 }] })], buses: [bus()] })[0], 0.5, 1)).toBeCloseTo(loud(straight, 0.5, 1) * 1.5, 2)
  expect(loud(play({ tracks: [t({ output: 3 })] })[0], 0.5, 1)).toBeCloseTo(loud(straight, 0.5, 1), 3)
})
test('le compresseur rapproche les notes fortes et faibles ; la saturation épaissit', () => {
  const t = sine([[0, 2, 57], [4, 2, 57]], { output: 3 })
  t.clips[0].notes[1].velocity = 0.15
  const gap = (more: Partial<Bus>) => { const [s] = play({ tracks: [t], buses: [bus(more)] }); return loud(s, 0.6, 0.9) / loud(s, 2.6, 2.9) }
  expect(gap({ squeeze: 1 })).toBeLessThan(gap({}) * 0.6)
  expect(gap({ drive: 1 })).toBeLessThan(gap({}) * 0.8)
})
test('trente-deux clips étirés à la fois restent loin du temps réel', () => {
  const tracks = Array.from({ length: 32 }, (_, i) => ({ ...audio({ tempo: 60 + i * 5, tune: i % 7 }), id: i }))
  const begin = performance.now()
  play({ tracks }, tone)
  // Onze secondes de musique : le tiers laisse de la marge sur un PC lent ou occupé.
  expect((performance.now() - begin) / 1000).toBeLessThan(11 / 3)
})
test('les courbes d’un bus d’effets se jouent : volume, balance et saturation', () => {
  const t: Track = { ...trackFrom(PRESETS.find((p) => p.id === 'pad')!, 0), reverb: 0, delay: 0, chorus: 0, output: 0 }
  // Un timbre fixe, et comme en gardent les anciens projets : sans les réglages arrivés après.
  t.instrument = { kind: 'synth', params: { waveA: 'saw', waveB: 'saw', mix: 0.5, detune: 14, octave: 0, cutoff: 900, resonance: 0.08, envAmount: 0.9, attack: 0.6, decay: 1.2, sustain: 0.8, release: 1.4 } }
  t.clips = [{ id: 'c', name: 'c', start: 0, length: 8, offset: 0, pattern: 0, notes: [{ id: 'n', start: 0, length: 8, pitch: 57, velocity: 1 }] }]
  const bus: Bus = { id: 0, name: 'Bus', color: 'mint', volume: 1, pan: 0, mute: false, eqLow: 0, eqMid: 0, eqHigh: 0, drive: 0, squeeze: 0, reverb: 0, delay: 0 }
  const loud = (automation: Bus['automation']) => {
    const sides = play({ tracks: [t], buses: [{ ...bus, automation }] })
    return (ch: number, second: number) => sides[ch].subarray(second * 48_000, (second + 0.5) * 48_000).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  }
  const line = (param: Param, from: number, to: number) => [{ param, points: [{ id: 'a', beat: 0, value: from }, { id: 'b', beat: 3, value: from }, { id: 'c', beat: 3.5, value: to }] }]
  const plain = loud([]), fade = loud(line('volume', 0.8, 0)), pan = loud(line('pan', 0, 1)), dirty = loud(line('drive', 0, 1))
  expect(fade(0, 1)).toBeGreaterThan(0.01)
  expect(fade(0, 3)).toBeLessThan(0.001)
  expect(pan(1, 1)).toBeLessThan(0.001)
  expect(pan(0, 3)).toBeLessThan(0.001)
  expect(Math.abs(dirty(0, 1) - plain(0, 1))).toBeLessThan(0.002)
  expect(Math.abs(dirty(0, 3) - plain(0, 3))).toBeGreaterThan(0.01)
})

test('la page connaît les sons d’usine dans le même ordre que le moteur', () => {
  const size = x.library()
  const ids = new TextDecoder().decode(new Uint8Array(x.memory.buffer, x.bytes(), size)).split('\n').map((l) => l.split('\t')[0])
  expect(FACTORY).toEqual(ids)
  for (const p of PRESETS) if (p.instrument.kind === 'drums') for (const pad of p.instrument.pads) expect(ids).toContain(pad.sound)
})
test('chaque instrument de la bibliothèque s’entend, sans saturer ni rester bloqué', () => {
  for (const p of PRESETS.filter((p) => p.group !== 'input')) {
    const [l, r] = play(phrase(p, null, 104))
    const top = Math.max(loud(l, 0, 2.3), loud(r, 0, 2.3))
    expect(top, p.id).toBeGreaterThan(0.08)
    expect(top, p.id).toBeLessThan(0.99)
  }
}, 60_000)
test('un instrument d’une soundfont inconnue se tait au lieu de tout casser', () => {
  const [l] = play({ tracks: [{ ...trackFrom(PRESETS[0], 0), instrument: { kind: 'sampler', font: 'absent:/x.sf2', bank: 0, program: 0, params: { attack: 0, release: 1, cutoff: 20_000, tune: 0 } }, clips: [{ id: 'c', name: 'c', start: 0, length: 4, offset: 0, pattern: 0, notes: [{ id: 'n', start: 0, length: 2, pitch: 60, velocity: 1 }] }] }] })
  expect(loud(l, 0, 1)).toBe(0)
})
