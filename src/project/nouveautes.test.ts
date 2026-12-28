/** Glissés, étirement et bus, côté projet. Le son lui-même est vérifié dans lib/web/moteur.test.ts. */
import { beforeEach, expect, test, vi } from 'vitest'
import type { Clip, Note, Project } from './types'

vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('requestAnimationFrame', () => 0)
})
const { guessTempo, stretchClip, unstretchClip } = await import('./editing')
const { pack, unpack } = await import('./file')
const { glue, pulls, slide } = await import('./notes')
const { blankTrack } = await import('./presets')
const { addBus, edit, editTrack, get, load, removeBus, route, undo } = await import('./store')
const { MAX_BUSES } = await import('./types')

const note = (id: string, start: number, length: number, pitch: number, on = false): Note => ({ id, start, length, pitch, velocity: 0.8, ...(on ? { slide: true } : {}) })
const clip = (more: Partial<Clip> = {}): Clip => ({ id: 'c', name: 'c', start: 4, length: 8, offset: 2, pattern: 0, notes: [], sample: 'x.wav', ...more })
const project = (): Project => ({ version: 1, name: 'x', bpm: 120, looping: false, loopStart: 0, loopEnd: 0, metronome: false, master: 1, tracks: [{ ...blankTrack(0), clips: [clip()] }, blankTrack(1)] })
beforeEach(() => load(project(), null))

test('un glissé tire la note tenue la plus proche, puis repart d’où elle est', () => {
  const chord = [note('a', 0, 4, 60), note('b', 0, 4, 67), note('s', 1, 1, 65, true), note('t', 3, 1, 72, true)]
  expect(pulls(chord, 4).map((p) => [p.id, p.from, p.to])).toEqual([['s', 67, 65], ['t', 65, 72]])
  // Trop tard, trop tôt, ou seul : rien à tirer.
  expect(pulls([note('a', 0, 1, 60), note('s', 2, 1, 65, true)], 4)).toEqual([])
  const some = [note('a', 0, 1, 60), note('b', 1, 1, 60, true)]
  expect(slide(some, 0.25, 4).every((n) => n.slide)).toBe(true)
  expect(slide(slide(some, 0.25, 4), 0.25, 4).some((n) => 'slide' in n)).toBe(false)
  expect(glue(some, 0.25, 4)).toHaveLength(2)
})

test('étirer garde le même passage du son ; revenir en arrière aussi', () => {
  const c = clip()
  stretchClip(c, { ...c }, 90, 120)
  expect([c.tempo, c.length, c.offset]).toEqual([90, 6, 1.5])
  stretchClip(c, { ...c }, 1, 120)
  expect(c.tempo).toBe(30)
  unstretchClip(c, 120)
  expect(['tempo' in c, c.length, c.offset]).toEqual([false, 8, 2])
})

test('une boucle trouve son tempo dans son nom, sinon à l’oreille', () => {
  expect(guessTempo('Drum loop 95bpm', 5, 140)).toBe(95)
  expect(guessTempo('Loop_128,5 BPM_Fm', 5, 140)).toBe(128.5)
  // Huit noires à 100 durent 4,8 s.
  expect(guessTempo('Loop', 4.8, 120)).toBeCloseTo(100)
  expect(guessTempo('Prise 2024', 2, 120)).toBeCloseTo(120)
})

test('un bus se crée, se choisit et se supprime sans laisser de piste dans le vide', () => {
  expect(addBus(0)).toBe(true)
  editTrack(1, (t) => void (t.sends = [{ bus: 0, amount: 0.4 }]))
  expect([get().project.tracks[0].output, get().project.buses![0].name]).toEqual([0, 'Bus 1'])
  // Sortir par un bus remplace l’envoi vers ce même bus.
  editTrack(1, (t) => route(t, 0))
  expect(get().project.tracks[1].sends).toEqual([])
  removeBus(0)
  expect(get().project.tracks.map((t) => t.output)).toEqual([undefined, undefined])
  undo(true)
  expect(get().project.tracks.map((t) => t.output)).toEqual([0, 0])
  for (let i = 1; i < MAX_BUSES; i++) expect(addBus()).toBe(true)
  expect(addBus()).toBe(false)
  expect(new Set(get().project.buses!.map((b) => b.name)).size).toBe(MAX_BUSES)
})

test('glissés, étirement et bus survivent à l’enregistrement ; un fichier abîmé est nettoyé', () => {
  addBus()
  addBus(0)
  edit((p) => { Object.assign(p.tracks[0].clips[0], { tempo: 93.5, tune: -3 }); p.tracks[0].sends = [{ bus: 0, amount: 0.3 }]; p.tracks[1].clips = [clip({ id: 'd', sample: undefined, notes: [note('n', 0, 1, 60, true)] })] })
  removeBus(0)
  const back = unpack(pack(get().project, {}).content)!
  expect(back.tracks[0].clips[0]).toMatchObject({ tempo: 93.5, tune: -3 })
  expect(back.tracks[1].clips[0].notes[0].slide).toBe(true)
  // Le bus 1 devient le premier, et sa piste le suit.
  expect([back.buses!.length, back.buses![0].id, back.tracks[0].output, back.tracks[0].sends]).toEqual([1, 0, 0, []])
  const bad = unpack(JSON.stringify({ ...project(), buses: [{ volume: 1e9, squeeze: -4 }], tracks: [{ output: 7, sends: [{ bus: 'x' }, { bus: 7, amount: 9 }], clips: [{ tempo: -2, tune: 'z' }] }] }))!
  expect(bad.buses![0]).toMatchObject({ id: 0, volume: 2, squeeze: 0 })
  expect([bad.tracks[0].output, bad.tracks[0].sends, bad.tracks[0].clips[0].tempo, bad.tracks[0].clips[0].tune]).toEqual([undefined, [], undefined, undefined])
})
