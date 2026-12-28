import { expect, it } from 'vitest'
import { produce } from 'immer'
import { addPoint } from './automation'
import { demoProject } from './demo'
import { describe as say } from './describe'
import type { Project } from './types'

const change = (f: (p: Project) => void) => { const a = demoProject(); return say(a, produce(a, f)) }
it('dit ce qui a changé', () => {
  expect(change((p) => void p.tracks.pop())).toBe('piste supprimée')
  expect(change((p) => void p.tracks[0].clips.splice(0, 1))).toMatch(/clip supprimé/)
  expect(change((p) => void (p.bpm = 99))).toBe('tempo')
  expect(change((p) => void (p.tracks[1].volume = 0.1))).toBe('volume')
  expect(change((p) => void addPoint(p.tracks[0], 'volume', 4, 0.5))).toBe('courbe')
})
