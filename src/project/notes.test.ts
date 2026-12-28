import { expect, it } from 'vitest'
import { demoProject } from './demo'
import { pack, unpack } from './file'
import { arpeggiate, strum } from './notes'

const chord = [60, 64, 67].map((pitch, i) => ({ id: `n${i}`, start: 4, length: 1, pitch, velocity: 0.8 }))
it('égrène un accord sur sa durée, au pas de la grille', () => {
  const up = arpeggiate('up')(chord, 0.25, 8)
  expect(up.map((n) => [n.start, n.pitch])).toEqual([[4, 60], [4.25, 64], [4.5, 67], [4.75, 60]])
  expect(arpeggiate('both')(chord, 0.25, 8).map((n) => n.pitch)).toEqual([60, 64, 67, 64])
  expect(new Set(up.map((n) => n.id)).size).toBe(4)
})
it('gratte un accord sans changer sa fin', () => {
  const s = strum(chord, 0.25, 8)
  expect(s.map((n) => n.start)).toEqual([4, 4.04, 4.08])
  expect(s.every((n) => Math.abs(n.start + n.length - 5) < 1e-9)).toBe(true)
})
it('rend la même liste quand il n’y a pas d’accord', () => { const one = [chord[0]]; expect([arpeggiate('up')(one, 0.25, 8) === one, strum(one, 0.25, 8) === one]).toEqual([true, true]) })
it('garde les repères, et un son perdu ne dit pas dans quel dossier il était', () => {
  const p = demoProject()
  p.markers = [{ id: 'm', beat: 16, name: 'Refrain' }]
  p.tracks[0].clips.push({ ...p.tracks[0].clips[0], id: 'x', sample: 'C:\\Users\\moi\\Secret\\voix.wav' })
  const { content, sounds } = pack(p, {})
  expect(content).not.toContain('Secret')
  const back = unpack(content, sounds)!
  expect(back.markers).toEqual(p.markers)
  expect(back.tracks[0].clips.at(-1)!.sample).toBe('absent:/voix.wav')
})
