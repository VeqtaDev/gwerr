import { beforeEach, expect, test, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('requestAnimationFrame', () => 0)
})
const { get, heard, load, set } = await import('./store')
const ed = await import('./editing')
const { chop, glue, legato, quantize, rotate, transpose } = await import('./notes')
const { demoProject } = await import('./demo')
const { pack, unpack } = await import('./file')
const { engine } = await import('@/lib/engine')

const n = (start: number, length = 0.5, pitch = 60) => ({ id: `${start}/${pitch}`, start, length, pitch, velocity: 0.8 })
const shape = (notes: { start: number; length: number; pitch: number }[]) => notes.map((x) => [x.start, x.length, x.pitch])
beforeEach(() => load(demoProject(), null))
const synth = () => get().project.tracks.find((t) => t.instrument.kind === 'synth')!
const openSynth = (notes: ReturnType<typeof n>[], pattern = 4) => {
  const t = synth()
  const project = { ...get().project, tracks: get().project.tracks.map((x) => (x.id === t.id ? { ...x, clips: [{ id: 'c', name: 'c', start: 0, length: pattern, offset: 0, pattern, notes }] } : x)) }
  load(project, null)
  set({ track: t.id, open: 'c', notes: [] })
}
const now = () => synth().clips[0]

test('les outils de notes', () => {
  expect(shape(quantize([n(0.3), n(3.95)], 0.25, 4))).toEqual([[0.25, 0.5, 60], [3.75, 0.5, 60]])
  expect(shape(legato([n(0), n(0, 0.5, 64), n(1.5), n(3)], 0.25, 4))).toEqual([[0, 1.5, 60], [0, 1.5, 64], [1.5, 1.5, 60], [3, 0.5, 60]])
  expect(shape(glue([n(0), n(0.5), n(2), n(0.5, 1, 62)], 0.25, 4))).toEqual([[0, 1, 60], [2, 0.5, 60], [0.5, 1, 62]])
  expect(shape(chop([n(1, 0.6)], 0.25, 4)).map((x) => x[0])).toEqual([1, 1.25, 1.5])
  expect(shape(rotate(1)([n(3.75), n(0)], 0.25, 4)).map((x) => x[0])).toEqual([0, 0.25])
  // Un accord qui sortirait du clavier garde sa forme.
  expect(transpose(12)([n(0, 1, 120), n(0, 1, 60)], 0.25, 4)[1].pitch).toBe(60)
})

test('dupliquer des notes allonge le motif, et le clip s’il a la place', () => {
  openSynth([n(0), n(2, 2)])
  ed.duplicate(true)
  expect(now().notes.map((x) => x.start)).toEqual([0, 2, 4, 6])
  expect([now().pattern, now().length]).toEqual([8, 8])
  expect(get().notes).toHaveLength(2)
})

test('couper sans rien choisir ne vide pas le clip', () => {
  openSynth([n(0), n(1)])
  ed.cut(true)
  expect(now().notes).toHaveLength(2)
  set({ notes: [now().notes[0].id] })
  ed.cut(true)
  expect(now().notes.map((x) => x.start)).toEqual([1])
})

test('coller des clips les pose à la tête de lecture, sans mélanger audio et notes', () => {
  openSynth([n(0)])
  set({ clips: ['c'] })
  ed.copy(false)
  engine.seek(12)
  ed.paste()
  expect(synth().clips.map((c) => c.start)).toEqual([0, 12])
  // Sur une batterie, le clip de synthé retourne sur sa piste.
  set({ track: get().project.tracks.find((t) => t.instrument.kind === 'drums')!.id })
  engine.seek(20)
  ed.paste()
  expect(synth().clips.map((c) => c.start)).toEqual([0, 12, 20])
})

test('une piste dupliquée est indépendante', () => {
  openSynth([n(0)])
  const before = get().project.tracks.length
  ed.duplicateTrack()
  expect(get().project.tracks).toHaveLength(before + 1)
  const ids = get().project.tracks.map((t) => t.id)
  expect(new Set(ids).size).toBe(ids.length)
  const clips = get().project.tracks.flatMap((t) => t.clips.map((c) => c.id))
  expect(new Set(clips).size).toBe(clips.length)
})

test('un clip muet le reste dans le fichier', () => {
  openSynth([n(0)])
  set({ clips: ['c'] })
  ed.muteClips()
  expect(unpack(pack(get().project, {}).content)!.tracks.flatMap((t) => t.clips.filter((c) => c.muted))).toHaveLength(1)
  ed.muteClips()
  expect(now().muted).toBe(false)
})

test('écouter un seul clip ne change pas le projet', () => {
  openSynth([n(0)])
  const project = get().project
  const only = heard({ project, only: true, open: 'c' })
  expect(only.tracks.flatMap((t) => t.clips)).toHaveLength(1)
  expect([only.looping, only.loopStart, only.loopEnd]).toEqual([true, 0, 4])
  expect(get().project).toBe(project)
  expect(heard({ project, only: true, open: null })).toBe(project)
})

test('taper le tempo', () => {
  for (const at of [0, 500, 1000, 1500]) ed.tapTempo(10_000 + at)
  expect(get().project.bpm).toBe(120)
})
