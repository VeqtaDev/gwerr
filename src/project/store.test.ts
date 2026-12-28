import { beforeEach, expect, test, vi } from 'vitest'

vi.hoisted(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('requestAnimationFrame', () => 0)
})
const { duplicateSelection, edit, get, load, redo, removeSelection, set, splitAt, undo } = await import('./store')
const { demoProject } = await import('./demo')
const { fromTravel, toTravel } = await import('@/components/gwerr/scrub')

beforeEach(() => load(demoProject(), null))
const drums = () => get().project.tracks[0].clips

test('un geste continu s’annule d’un coup', () => {
  const before = get().project.tracks[0].volume
  for (const v of [0.1, 0.2, 0.3]) edit((p) => void (p.tracks[0].volume = v), 'volume')
  expect(get().past).toHaveLength(1)
  undo()
  expect(get().project.tracks[0].volume).toBe(before)
  redo()
  expect(get().project.tracks[0].volume).toBe(0.3)
})

test('couper un clip garde sa durée et décale son motif', () => {
  const clip = drums().find((c) => c.name === 'Groove')!
  set({ clips: [clip.id] })
  splitAt(clip.start + 5)
  const parts = drums().filter((c) => c.name === 'Groove' && c.start < clip.start + clip.length).sort((a, b) => a.start - b.start)
  expect(parts.map((c) => [c.start, c.length])).toEqual([[clip.start, 5], [clip.start + 5, clip.length - 5]])
  expect(parts[1].offset).toBe((clip.offset + 5) % clip.pattern)
})

test('dupliquer pose les copies après, avec leurs propres identifiants', () => {
  const [clip] = drums()
  set({ clips: [clip.id] })
  duplicateSelection()
  const copy = drums().find((c) => c.id === get().clips[0])!
  expect(copy.id).not.toBe(clip.id)
  expect(copy.start).toBe(clip.start + clip.length)
})

test('supprimer puis annuler rend les clips', () => {
  const n = drums().length
  set({ clips: [drums()[0].id] })
  removeSelection()
  expect(drums()).toHaveLength(n - 1)
  undo()
  expect(drums()).toHaveLength(n)
})

test('les courses des potentiomètres sont réversibles', () => {
  for (const r of [{ min: 40, max: 18_000, curve: 'log' as const }, { min: 0.001, max: 3, curve: 'square' as const }, { min: -15, max: 15 }])
    for (const t of [0, 0.2, 0.5, 1]) expect(toTravel(fromTravel(t, r), r)).toBeCloseTo(t, 6)
})
