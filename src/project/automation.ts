/** Les réglages qui peuvent bouger pendant le morceau. Une courbe garde leur course, de 0 à 1 : les mêmes formules sont dans engine/src/mixer.rs. */
import { clamp, formatDb, formatHz, formatPan, formatPercent, gainToTravel, travelToGain, uid, type Bus, type Lane, type Param, type Point, type Track } from './types'

/** Ce qu'une courbe peut faire bouger : une piste, ou un bus. */
export type Channel = Track | Bus
export const isBus = (c: Channel): c is Bus => !('clips' in c)
/** Ce qui a un filtre : un synthé, ou un instrument échantillonné. */
const filtered = (t: Track) => (t.instrument.kind === 'synth' || t.instrument.kind === 'sampler' ? t.instrument.params : null)
export const PARAMS: { id: Param; label: string; on: ('track' | 'bus')[]; format: (v: number) => string; now: (c: Channel) => number }[] = [
  { id: 'volume', label: 'Volume', on: ['track', 'bus'], format: (v) => formatDb(travelToGain(v)), now: (c) => gainToTravel(c.volume) },
  { id: 'pan', label: 'Balance', on: ['track', 'bus'], format: (v) => formatPan(v * 2 - 1), now: (c) => (c.pan + 1) / 2 },
  { id: 'reverb', label: 'Réverb', on: ['track', 'bus'], format: formatPercent, now: (c) => c.reverb },
  { id: 'delay', label: 'Écho', on: ['track', 'bus'], format: formatPercent, now: (c) => c.delay },
  { id: 'cutoff', label: 'Filtre', on: ['track'], format: (v) => formatHz(40 * 450 ** v), now: (c) => (!isBus(c) && filtered(c) ? clamp(Math.log(filtered(c)!.cutoff / 40) / Math.log(450), 0, 1) : 1) },
  { id: 'drive', label: 'Saturation', on: ['bus'], format: formatPercent, now: (c) => (isBus(c) ? c.drive : 0) },
  { id: 'squeeze', label: 'Compression', on: ['bus'], format: formatPercent, now: (c) => (isBus(c) ? c.squeeze : 0) },
]
export const paramOf = (id: Param) => PARAMS.find((p) => p.id === id)!
/** La saturation et la compression sont celles des bus. */
export const canAutomate = (c: Channel, param: Param) => paramOf(param).on.includes(isBus(c) ? 'bus' : 'track') && (param !== 'cutoff' || (!isBus(c) && !!filtered(c)))
export const laneOf = (c: Channel, param: Param): Lane | undefined => c.automation?.find((l) => l.param === param)

/** La valeur de la courbe à cet instant : droite entre deux points, plate aux deux bouts. */
export function valueAt(points: Point[], beat: number): number {
  const k = points.findIndex((p) => p.beat > beat)
  if (k === 0) return points[0].value
  if (k < 0) return points[points.length - 1].value
  const [a, b] = [points[k - 1], points[k]]
  return a.value + ((b.value - a.value) * (beat - a.beat)) / (b.beat - a.beat)
}

/** Modifie `t` : pose un point et rend son identifiant. La courbe reste triée. */
export function addPoint(t: Channel, param: Param, beat: number, value: number): string {
  t.automation ??= []
  let lane = t.automation.find((l) => l.param === param)
  if (!lane) t.automation.push((lane = { param, points: [] }))
  const point = { id: uid(), beat: Math.max(0, beat), value: clamp(value, 0, 1) }
  // Deux points au même instant feraient une courbe impossible à lire.
  lane = t.automation.find((l) => l.param === param)!
  lane.points = [...lane.points.filter((p) => Math.abs(p.beat - point.beat) > 1e-6), point].sort((a, b) => a.beat - b.beat)
  return point.id
}
/** Un point ne dépasse jamais ses voisins. */
export function movePoint(t: Channel, param: Param, id: string, beat: number, value: number) {
  const points = t.automation?.find((l) => l.param === param)?.points ?? []
  const i = points.findIndex((p) => p.id === id)
  if (i < 0) return
  points[i].beat = clamp(beat, i ? points[i - 1].beat + 0.01 : 0, i < points.length - 1 ? points[i + 1].beat - 0.01 : Infinity)
  points[i].value = clamp(value, 0, 1)
}
/** La dernière poignée enlevée, la courbe disparaît : le réglage reprend la main. */
export function removePoint(t: Channel, param: Param, id: string) {
  const lane = t.automation?.find((l) => l.param === param)
  if (!lane) return
  lane.points = lane.points.filter((p) => p.id !== id)
  if (!lane.points.length) t.automation = t.automation!.filter((l) => l.param !== param)
}
