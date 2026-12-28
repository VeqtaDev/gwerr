import { beforeAll, expect, test, vi } from 'vitest'
import { describe } from './describe'
import { emptyProject } from './demo'
import { duplicateTrack } from './editing'
import { pack, unpack } from './file'
import { bare, plugsOf, states, withStates } from './plugs'
import { blankTrack } from './presets'
import { get, load } from './store'
import type { Bus, Plug, Project } from './types'

beforeAll(() => void vi.stubGlobal('window', globalThis))

const CLASS = '0123456789abcdef0123456789ABCDEF'
const plug = (id: string, more: Partial<Plug> = {}): Plug => ({ id, on: true, class: CLASS, name: 'Essai', vendor: 'Gwerr', ...more })
const bus: Bus = { id: 0, name: 'Bus 1', color: 'mint', volume: 1, pan: 0, mute: false, eqLow: 0, eqMid: 0, eqHigh: 0, drive: 0, squeeze: 0, reverb: 0, delay: 0, effects: [plug('c', { on: false })], automation: [{ param: 'drive', points: [{ id: 'p', beat: 2, value: 0.5 }] }] }
const project = (): Project => ({ ...emptyProject(), tracks: [{ ...blankTrack(0), instrument: { kind: 'plugin', plugin: plug('a', { state: 'AAAA' }) }, effects: [plug('b', { copy: 'x' })] }], buses: [bus] })

test('les plugins et leurs derniers réglages voyagent dans le fichier, avec des emplacements neufs', () => {
  states.set('a', 'BBBB')
  states.set('c', 'CCCC')
  const { content } = pack(project(), {})
  expect(content).not.toContain('copy')
  const back = unpack(content, [])!
  const [a, b, c] = plugsOf(back)
  expect([a.state, b.state, c.state]).toEqual(['BBBB', undefined, 'CCCC'])
  expect([a.class, a.name, c.on]).toEqual([CLASS, 'Essai', false])
  expect(new Set([a.id, b.id, c.id, 'a', 'b', 'c']).size).toBe(6)
  // Les courbes des bus aussi.
  expect(back.buses![0].automation![0].points[0]).toMatchObject({ beat: 2, value: 0.5 })
  states.clear()
})

test('un projet venu d’ailleurs ne désigne jamais un fichier, et un plugin mal décrit disparaît', () => {
  const raw = JSON.parse(pack(project(), {}).content)
  Object.assign(raw.tracks[0].instrument.plugin, { path: 'C:\\mechant.vst3', state: 'pas du base64 !', name: 'x'.repeat(900) })
  raw.tracks[0].effects = [{ class: '..\\..\\x' }, null, { class: CLASS }]
  const [a, b, ...rest] = plugsOf(unpack(JSON.stringify(raw), [])!)
  expect(a).not.toHaveProperty('path')
  expect(a.state).toBeUndefined()
  expect(a.name).toHaveLength(80)
  expect(b.name).toBe('Plugin')
  expect(rest).toHaveLength(1)
  raw.tracks[0].instrument.plugin.class = 7
  expect(unpack(JSON.stringify(raw), [])!.tracks[0].instrument.kind).toBe('audio')
})

test('le moteur ne reçoit pas les réglages ; un projet sans plugin reste le même objet', () => {
  expect(plugsOf(bare(project())).some((p) => 'state' in p || 'copy' in p)).toBe(false)
  const plain = emptyProject()
  expect(bare(plain)).toBe(plain)
  expect(withStates(plain)).toBe(plain)
})

test('une piste copiée a ses propres plugins, réglés pareil', () => {
  load(project(), null)
  states.set('a', 'DDDD')
  const before = get().project
  expect(duplicateTrack()).toBe(true)
  const [first, second] = get().project.tracks
  const [a, a2] = [first, second].map((t) => (t.instrument.kind === 'plugin' ? t.instrument.plugin : null)!)
  expect(a2.id).not.toBe(a.id)
  expect(a2).toMatchObject({ copy: 'a', state: 'DDDD', class: CLASS })
  expect(second.effects![0]).toMatchObject({ copy: 'b' })
  expect(describe(before, get().project)).toBe('piste ajoutée')
  states.clear()
})
