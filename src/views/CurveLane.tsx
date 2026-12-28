import { memo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { addPoint, canAutomate, isBus, laneOf, movePoint, PARAMS, paramOf, removePoint, type Channel } from '@/project/automation'
import { tell } from '@/lib/say'
import { edit, endGesture, get, selectTrack, set } from '@/project/store'
import { clamp, type Param, type Project } from '@/project/types'
import { LANE } from './Arrangement'
import { curveMenu } from './menus'

const PAD = 9
const y = (v: number) => PAD + (1 - v) * (LANE - PAD * 2)
let gestures = 0
/** La même tranche dans l'état du projet en cours. */
const find = (p: Project, c: Channel): Channel | undefined => (isBus(c) ? p.buses?.find((b) => b.id === c.id) : p.tracks.find((t) => t.id === c.id))
const change = (c: Channel, recipe: (c: Channel) => void, key = '') => edit((p) => { const at = find(p, c); if (at) recipe(at) }, key && `${key}:${isBus(c) ? 'bus' : ''}${c.id}`)

/** La courbe d'un réglage, posée sur les clips de sa piste ou sur la ligne d'un bus. Clic : un point ; glisser : le déplacer ; clic droit : l'enlever, ou ouvrir le menu à côté. */
export const CurveLane = memo(function CurveLane({ track, param, zoom, step, beats }: { track: Channel; param: Param; zoom: number; step: number; beats: number }) {
  const held = useRef<{ id: string; key: string } | null>(null)
  const erasing = useRef(false)
  const rubbed = useRef(false)
  const [active, setActive] = useState<string | null>(null)
  const { label, format, now } = paramOf(param)
  const points = laneOf(track, param)?.points ?? []
  const able = canAutomate(track, param)
  const level = now(track)
  const line = points.length ? `M0 ${y(points[0].value)} ${points.map((p) => `L${p.beat * zoom} ${y(p.value)}`).join(' ')} L${beats * zoom} ${y(points[points.length - 1].value)}` : `M0 ${y(level)} L${beats * zoom} ${y(level)}`

  const place = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const beat = Math.max(0, (e.clientX - r.left) / zoom)
    return { beat: e.altKey ? beat : Math.round(beat / step) * step, value: clamp(1 - (e.clientY - r.top - PAD) / (LANE - PAD * 2), 0, 1) }
  }
  const erase = (e: PointerEvent) => {
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-point]')?.dataset.point
    if (id) change(track, (t) => removePoint(t, param, id), 'erase-point')
    return !!id
  }
  const down = (e: PointerEvent<HTMLElement>) => {
    if (e.button === 1) return
    e.stopPropagation()
    if (isBus(track)) set({ bus: track.id })
    else selectTrack(track.id)
    if (!able) {
      if (e.button) return
      return void (param === 'cutoff' ? tell(isBus(track) ? 'Un bus n’a pas de filtre' : 'Cette piste n’a pas de filtre', 'Seuls les synthés en ont un. Choisis un autre réglage.') : tell('Ce réglage est celui des bus', 'Sa courbe se dessine sur la ligne d’un bus, sous les pistes.'))
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.button === 2) {
      erasing.current = true
      rubbed.current = erase(e)
      return
    }
    const key = `point${++gestures}`
    let id = (e.target as HTMLElement).closest<HTMLElement>('[data-point]')?.dataset.point
    if (!id) {
      const { beat, value } = place(e)
      edit((p) => { const t = find(p, track); if (t) id = addPoint(t, param, beat, value) }, key)
    }
    if (!id) return
    held.current = { id, key }
    setActive(id)
  }
  const move = (e: PointerEvent<HTMLElement>) => {
    if (erasing.current) return void (erase(e) && (rubbed.current = true))
    const h = held.current
    if (!h) return
    const { beat, value } = place(e)
    // Maj : seule la hauteur bouge.
    const at = e.shiftKey ? laneOf(find(get().project, track)!, param)?.points.find((p) => p.id === h.id)?.beat ?? beat : beat
    change(track, (t) => movePoint(t, param, h.id, at, value), h.key)
  }
  const up = () => {
    held.current = null
    erasing.current = false
    setActive(null)
    endGesture()
  }
  const keys = (e: KeyboardEvent, p: { id: string; beat: number; value: number }) => {
    const by = { ArrowUp: [0, 0.02], ArrowDown: [0, -0.02], ArrowRight: [step, 0], ArrowLeft: [-step, 0] }[e.key]
    if (by) change(track, (t) => movePoint(t, param, p.id, p.beat + by[0], p.value + by[1]), `keys${p.id}`)
    else if (e.key === 'Delete' || e.key === 'Backspace') change(track, (t) => removePoint(t, param, p.id))
    else return
    e.preventDefault()
  }
  return (
    <div
      role="group" aria-label={`Courbe de ${label.toLowerCase()}, ${track.name}`} className={`absolute inset-0 z-[1] touch-none ${able ? 'cursor-crosshair' : 'cursor-not-allowed'}`} style={{ color: `var(--${track.color})` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (rubbed.current) return void (rubbed.current = false)
        curveMenu(e, param, PARAMS.filter((p) => canAutomate(track, p.id)).map((p) => ({ id: p.id, label: p.label, used: !!laneOf(track, p.id) })), points.length ? () => change(track, (t) => void (t.automation = t.automation?.filter((l) => l.param !== param))) : null)
      }}
    >
      {able && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 overflow-visible" width={beats * zoom} height={LANE}>
          {points.length > 0 && <path d={`${line} V${LANE} H0 Z`} fill="currentColor" opacity={0.16} />}
          <path d={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeDasharray={points.length ? undefined : '5 5'} opacity={points.length ? 1 : 0.7} />
        </svg>
      )}
      {points.map((p) => (
        <span
          key={p.id} data-point={p.id} role="slider" tabIndex={0} aria-label={`${label}, mesure ${Math.floor(p.beat / 4) + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.value * 100)} aria-valuetext={format(p.value)}
          onKeyDown={(e) => keys(e, p)} className="group absolute grid size-6 -translate-1/2 cursor-grab place-items-center rounded-full active:cursor-grabbing" style={{ left: p.beat * zoom, top: y(p.value) }}
        >
          <span className="size-2.5 rounded-full border-2 border-current bg-canvas transition-[scale] duration-150 group-hover:scale-130" />
          <span className={`material pointer-events-none absolute left-5 z-10 rounded-md px-1.5 py-0.5 text-sub font-medium whitespace-nowrap text-label tabular-nums group-hover:block group-focus-visible:block ${active === p.id ? 'block' : 'hidden'} ${p.value > 0.6 ? 'top-3' : 'bottom-3'}`}>{format(p.value)}</span>
        </span>
      ))}
    </div>
  )
})
