/** Lit un fichier MIDI standard (`.mid`) : une piste Gwerr par canal joué. */
import { PRESETS, trackFrom } from './presets'
import { BEATS_PER_BAR, uid, type Note, type Track } from './types'

export type MidiPart = { name: string; drums: boolean; program: number; notes: Note[] }

/** Le pad de la boîte à rythmes qui répond à une note General MIDI (même table que engine/src/midi.rs). */
const PADS: Record<number, number> = { 36: 0, 35: 1, 38: 2, 40: 2, 39: 3, 37: 4, 42: 5, 44: 5, 46: 6, 69: 7, 70: 7, 41: 8, 43: 8, 45: 8, 47: 9, 48: 9, 50: 9, 53: 10, 56: 10, 49: 11, 51: 11, 57: 11 }

export function readMidi(data: ArrayBuffer): { bpm: number | null; parts: MidiPart[] } {
  const bytes = new Uint8Array(data)
  const view = new DataView(data)
  const text = (at: number, n: number) => new TextDecoder('latin1').decode(bytes.subarray(at, at + n))
  if (bytes.length < 14 || text(0, 4) !== 'MThd') throw new Error('Ce n’est pas un fichier MIDI.')
  const division = view.getUint16(12)
  if (division & 0x8000 || !division) throw new Error('Ce fichier MIDI est calé sur la vidéo : Gwerr ne sait pas encore le lire.')
  let bpm: number | null = null
  const parts = new Map<string, MidiPart>()
  let at = 8 + view.getUint32(4)
  for (let index = 0; at + 8 <= bytes.length; index++) {
    const kind = text(at, 4)
    const end = Math.min(bytes.length, at + 8 + view.getUint32(at + 4))
    at += 8
    if (kind !== 'MTrk') {
      at = end
      continue
    }
    let tick = 0
    let status = 0
    let name = ''
    const held = new Map<number, { start: number; velocity: number }[]>()
    const programs = new Map<number, number>()
    const variable = () => {
      let v = 0
      for (let i = 0; i < 4 && at < end; i++) {
        const b = bytes[at++]
        v = (v << 7) | (b & 127)
        if (b < 128) break
      }
      return v
    }
    while (at < end) {
      tick += variable()
      if (bytes[at] & 128) status = bytes[at++]
      const beat = tick / division
      if (status === 0xff) {
        const type = bytes[at++]
        const size = variable()
        if (type === 3 && !name) name = text(at, size).trim()
        if (type === 0x51 && size === 3 && bpm === null) bpm = 60_000_000 / ((bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2])
        at += size
        continue
      }
      if (status === 0xf0 || status === 0xf7) {
        at += variable()
        continue
      }
      const channel = status & 15
      const type = status & 0xf0
      const a = bytes[at++]
      const b = type === 0xc0 || type === 0xd0 ? 0 : bytes[at++]
      if (type === 0xc0) programs.set(channel, a)
      if (type !== 0x90 && type !== 0x80) continue
      const key = channel * 128 + a
      if (type === 0x90 && b > 0) {
        held.set(key, [...(held.get(key) ?? []), { start: beat, velocity: b / 127 }])
        continue
      }
      const on = held.get(key)?.shift()
      if (!on) continue
      const drums = channel === 9
      const pitch = drums ? PADS[a] : a
      if (pitch === undefined) continue
      const id = `${index}:${channel}`
      if (!parts.has(id)) parts.set(id, { name, drums, program: programs.get(channel) ?? 0, notes: [] })
      parts.get(id)!.notes.push({ id: uid(), start: on.start, length: Math.max(0.05, beat - on.start), pitch, velocity: on.velocity })
    }
    at = end
  }
  if (!parts.size) throw new Error('Ce fichier MIDI ne contient aucune note.')
  return { bpm: bpm && Math.min(400, Math.max(20, Math.round(bpm * 100) / 100)), parts: [...parts.values()] }
}

/** L'instrument d'usine le plus proche du numéro General MIDI. */
function presetFor(p: MidiPart) {
  const id = p.drums ? 'drums' : p.program < 24 ? 'keys' : p.program < 32 ? 'pluck' : p.program < 40 ? 'bass' : p.program < 56 ? 'pad' : p.program < 88 ? 'lead' : p.program < 104 ? 'pad' : 'pluck'
  return PRESETS.find((x) => x.id === id)!
}

export const midiTrack = (part: MidiPart) => (slot: number): Track => {
  const preset = presetFor(part)
  const name = (part.name || preset.name).slice(0, 40)
  const end = Math.max(...part.notes.map((n) => n.start + n.length))
  const length = Math.max(1, Math.ceil((end - 0.02) / BEATS_PER_BAR)) * BEATS_PER_BAR
  return { ...trackFrom(preset, slot), name, clips: [{ id: uid(), name, start: 0, length, offset: 0, pattern: length, notes: part.notes }] }
}
