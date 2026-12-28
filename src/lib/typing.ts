/** Le clavier de l'ordinateur joue la piste choisie, comme un petit piano. Les touches comptent par leur place : AZERTY ou QWERTY. */
import { get, set, useStore } from '@/project/store'
import { clamp } from '@/project/types'
import { engine } from './engine'

const LOW = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'Comma', 'KeyL', 'Period', 'Semicolon', 'Slash']
const TOP = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP']
const OFFSET = new Map([...LOW.map((c, i) => [c, i] as const), ...TOP.map((c, i) => [c, i + 12] as const)])
const held = new Map<string, { track: number; pitch: number }>()

/** Rend `true` si la touche a joué. */
export function pressKey(e: KeyboardEvent) {
  const { typing, octave, track, project } = get()
  const offset = OFFSET.get(e.code)
  if (!typing || offset === undefined || e.ctrlKey || e.altKey || e.metaKey) return false
  const t = project.tracks.find((t) => t.id === track)
  if (!t || t.instrument.kind === 'audio') return false
  // Une boîte à rythmes compte ses pads à partir de la première touche.
  const pitch = t.instrument.kind === 'drums' ? offset : offset + 48 + octave * 12
  if (e.repeat || held.has(e.code) || (t.instrument.kind === 'drums' && pitch >= t.instrument.pads.length)) return true
  held.set(e.code, { track: t.id, pitch })
  engine.noteOn(t.id, pitch, e.shiftKey ? 1 : 0.8)
  return true
}
export function releaseKey(code: string) {
  const h = held.get(code)
  if (h) engine.noteOff(h.track, h.pitch)
  held.delete(code)
}
export const releaseAll = () => [...held.keys()].forEach(releaseKey)
export const shiftOctave = (by: number) => { releaseAll(); set((s) => ({ octave: clamp(s.octave + by, -3, 4) })) }
export const toggleTyping = () => { releaseAll(); set((s) => ({ typing: !s.typing })) }
useStore.subscribe((s, before) => { if (s.track !== before.track || s.screen !== before.screen) releaseAll() })
