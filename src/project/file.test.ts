import { expect, test } from 'vitest'
import { demoProject } from './demo'
import { pack, unpack } from './file'
import { midiTrack, readMidi } from './midi-file'
import { blankTrack } from './presets'
import { placeTake } from './take'
import type { Project, Sound } from './types'

const sound = (id: string, name: string, seconds = 10): Sound => ({ id, name, seconds, peaks: [], factory: false })

test('un projet empaqueté revient à l’identique, avec ses sons', () => {
  const p = demoProject()
  const path = 'C:\\Musique\\Été : prise/1.WAV'
  p.tracks.push({ ...blankTrack(5), clips: [0, 4].map((start) => ({ id: `s${start}`, name: 'Prise', start, length: 4, offset: 0, pattern: 0, notes: [], sample: path })) })
  const { content, sounds } = pack(p, { [path]: sound(path, 'Été : prise/1') })
  expect(sounds).toEqual([['sons/1 Été _ prise_1.wav', path]])
  expect(content).not.toContain('Musique')
  const back = unpack(content, [[sounds[0][0], 'D:/cache/son.wav']])!
  expect(back.tracks[5].clips.map((c) => c.sample)).toEqual(['D:/cache/son.wav', 'D:/cache/son.wav'])
  back.tracks[5].clips.forEach((c) => (c.sample = path))
  expect(JSON.parse(JSON.stringify(back))).toEqual(JSON.parse(JSON.stringify(p)))
})

test('un projet piégé est nettoyé ou refusé', () => {
  for (const bad of ['', 'null', '[]', '{"version":2}', '{"version":1,"bpm":"x","tracks":[]}']) expect(unpack(bad)).toBeNull()
  const p = unpack(JSON.stringify({
    version: 1, bpm: 1e9, name: 'x'.repeat(5_000), extra: 1,
    tracks: [{ color: 'red;background:url(x)', volume: 1e9, input: { channel: 7, monitor: true }, instrument: { kind: 'synth', params: { attack: -1 } }, clips: [
      { id: 'a', length: 1e9, pattern: 1e-9, notes: [{ pitch: 900, start: null }] },
      { id: 'a', length: 4, sample: 'C:\\Users\\moi\\Musique\\privé.wav' },
    ] }],
  }), [])!
  const [t] = p.tracks
  expect([p.bpm, p.name.length, t.color, t.volume, 'extra' in p]).toEqual([400, 80, 'blue', 2, false])
  // Ni micro ouvert, ni fichier personnel lu, ni motif répété des milliards de fois.
  expect(t.input).toEqual({ channel: 2, monitor: false })
  expect(t.clips[1].sample).toMatch(/^absent:\/[^\\/]+$/)
  expect(t.clips[0].length / t.clips[0].pattern).toBeLessThanOrEqual(10_000)
  expect(t.clips[0].notes[0].pitch).toBe(127)
  expect(new Set(t.clips.map((c) => c.id)).size).toBe(2)
})

test('une prise se pose sur le temps, retard de la carte son retiré', () => {
  const p: Project = { ...demoProject(), bpm: 120, tracks: [{ ...blankTrack(0), input: { channel: 1, monitor: true } }, demoProject().tracks[1]] }
  const before = p.tracks[1].clips.length
  const made = placeTake(p, { from: 8, to: 16, latency: 0.02, files: [[1, 'prise.wav']], notes: [{ track: 1, start: 7.98, length: 1, pitch: 40, velocity: 1 }, { track: 1, start: 12, length: 0.5, pitch: 43, velocity: 0.5 }] }, [0], { 'prise.wav': sound('prise.wav', 'Prise', 4) })
  expect(made).toHaveLength(2)
  expect(p.tracks[0].clips[0]).toMatchObject({ start: 8, offset: 0.04, sample: 'prise.wav', pattern: 0 })
  expect(p.tracks[0].clips[0].length).toBeCloseTo(7.96)
  const clip = p.tracks[1].clips[before]
  expect([clip.start, clip.length, clip.pattern]).toEqual([8, 8, 8])
  expect(clip.notes.map((n) => [n.start, n.pitch])).toEqual([[0, 40], [4, 43]])
})

test('un fichier .mid donne ses pistes, son tempo et ses percussions', () => {
  const chunk = (name: string, data: number[]) => [...[...name].map((c) => c.charCodeAt(0)), 0, 0, data.length >> 8, data.length & 255, ...data]
  const end = [0, 0xff, 0x2f, 0]
  const file = new Uint8Array([
    ...chunk('MThd', [0, 1, 0, 2, 0, 96]),
    // Tempo 100, puis une basse (programme 33) : deux notes en « running status », la seconde relâchée par force nulle.
    ...chunk('MTrk', [0, 0xff, 0x03, 5, 66, 97, 115, 115, 101, 0, 0xff, 0x51, 3, 0x09, 0x27, 0xc0, 0, 0xc0, 33, 0, 0x90, 40, 127, 96, 40, 0, 0, 43, 64, 0x81, 0x40, 43, 0, ...end]),
    ...chunk('MTrk', [0, 0x99, 36, 100, 48, 0x89, 36, 0, 0, 0x99, 1, 100, 10, 0x89, 1, 0, ...end]),
  ])
  const { bpm, parts } = readMidi(file.buffer)
  expect(bpm).toBe(100)
  expect(parts.map((p) => [p.name, p.drums, p.notes.map((n) => [n.start, n.length, n.pitch])])).toEqual([['Basse', false, [[0, 1, 40], [1, 2, 43]]], ['', true, [[0, 0.5, 0]]]])
  const bass = midiTrack(parts[0])(3)
  expect([bass.id, bass.name, bass.instrument.kind, bass.clips[0].length]).toEqual([3, 'Basse', 'sampler', 4])
  expect(() => readMidi(new Uint8Array(20).buffer)).toThrow('pas un fichier MIDI')
})
