import { memo, useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { engine, onFrame } from '@/lib/engine'
import { editClip, set, useStore } from '@/project/store'
import { clamp, uid, type Clip, type Pad, type Track } from '@/project/types'
import { padMenu } from './menus'

const NAME = 138
const STEP = 0.25
const SOFT = 0.5

const Row = memo(function Row({ name, row, steps, levels, color, chosen, onAudition }: { name: string; row: number; steps: number; levels: string; color: string; chosen: boolean; onAudition: (row: number) => void }) {
  const values = levels.split(',')
  return (
    <div role="row" className="flex h-7 items-center">
      <button type="button" onClick={() => onAudition(row)} title={`Écouter ${name}`} aria-pressed={chosen} className={`sticky left-0 z-10 h-full shrink-0 truncate bg-panel pr-3 pl-4 text-left hover:text-label ${chosen ? 'font-semibold text-label' : 'text-label-2'}`} style={{ width: NAME }}>{name}</button>
      {Array.from({ length: steps }, (_, i) => {
        const v = Number(values[i] || 0)
        return (
          <span key={i} role="gridcell" aria-selected={v > 0} className={`h-full min-w-6 flex-1 p-[2px] ${i % 4 === 0 && i ? 'pl-1.5' : ''}`} data-row={row} data-step={i}>
            <span
              className={`pointer-events-none block size-full rounded-md ${v ? '' : Math.floor(i / 4) % 2 ? 'bg-[var(--step-b)]' : 'bg-[var(--step-a)]'}`}
              style={v ? { background: `color-mix(in srgb, var(--${color}) ${v < 0.65 ? 48 : 100}%, var(--panel))` } : undefined}
            />
          </span>
        )
      })}
    </div>
  )
})

/** Séquenceur à pas : cliquer pose ou enlève un coup, glisser en peint plusieurs, Maj pose un coup doux, clic droit efface ; ailleurs, il ouvre le menu de la ligne. */
export function StepSequencer({ track, pads, clip }: { track: Track; pads: Pad[]; clip: Clip }) {
  const sounds = useStore((s) => s.sounds)
  const pad = useStore((s) => s.pad)
  const steps = Math.round((clip.pattern || clip.length) / STEP)
  const rubbed = useRef(false)
  const paint = useRef<{ on: boolean; soft: boolean; last: string } | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const focus = useRef({ row: 0, step: 0 })
  const ring = useRef<HTMLDivElement>(null)

  const levels = pads.map(() => new Array<number>(steps).fill(0))
  for (const n of clip.notes) {
    const i = Math.round(n.start / STEP)
    if (levels[n.pitch] && i < steps) levels[n.pitch][i] = n.velocity
  }
  const audition = useCallback((r: number) => { set({ pad: r }); engine.noteOn(track.id, r, 0.9) }, [track.id])
  const put = (row: number, step: number, on: boolean, soft: boolean, key: string) => {
    if (on) engine.noteOn(track.id, row, soft ? SOFT : 0.9)
    editClip(clip.id, (c) => {
      c.notes = c.notes.filter((n) => n.pitch !== row || Math.round(n.start / STEP) !== step)
      if (on) c.notes.push({ id: uid(), start: step * STEP, length: STEP, pitch: row, velocity: soft ? SOFT : 0.9 })
    }, key)
  }
  const cell = (e: PointerEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-step]')
    return el ? { row: Number(el.dataset.row), step: Number(el.dataset.step) } : null
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const c = (e.button === 0 || e.button === 2) && cell(e)
    if (!c) return
    const erase = e.button === 2
    set({ pad: c.row })
    e.currentTarget.setPointerCapture(e.pointerId)
    const v = levels[c.row][c.step]
    // Maj sur un coup fort l'adoucit au lieu de l'enlever.
    paint.current = { on: !erase && (v === 0 || (e.shiftKey && v > 0.65)), soft: e.shiftKey, last: `${c.row}:${c.step}` }
    rubbed.current = erase && v > 0
    if (v > 0 || paint.current.on) put(c.row, c.step, paint.current.on, paint.current.soft, 'steps')
  }
  const context = (e: React.MouseEvent) => {
    e.preventDefault()
    if (rubbed.current) return void (rubbed.current = false)
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('[role=row]')
    const at = row ? [...grid.current!.querySelectorAll('[role=row]')].indexOf(row) : pad
    padMenu(e, track, clamp(at, 0, pads.length - 1))
  }
  const move = (e: PointerEvent) => {
    const p = paint.current
    const c = p && cell(e)
    if (!p || !c || p.last === `${c.row}:${c.step}`) return
    p.last = `${c.row}:${c.step}`
    if (e.buttons & 2) rubbed.current = true
    if (levels[c.row][c.step] > 0 !== p.on) put(c.row, c.step, p.on, p.soft, 'steps')
  }
  const place = () => {
    const el = grid.current?.querySelector<HTMLElement>(`[data-row="${focus.current.row}"][data-step="${focus.current.step}"]`)
    if (!el || !ring.current) return
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    Object.assign(ring.current.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px` })
  }
  const keys = (e: KeyboardEvent) => {
    const f = focus.current
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]
    if (d) {
      f.row = clamp(f.row + d[0], 0, pads.length - 1)
      f.step = clamp(f.step + d[1], 0, steps - 1)
      place()
    } else if (e.key === 'Enter') put(f.row, f.step, levels[f.row][f.step] === 0, e.shiftKey, '')
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  useEffect(
    () =>
      onFrame((beat) => {
        const el = cursor.current
        const cells = grid.current
        if (!el || !cells) return
        const at = beat - clip.start
        const inside = at >= 0 && at < clip.length
        el.style.opacity = inside ? '1' : '0'
        if (!inside) return
        const step = Math.floor(((at + clip.offset) % (steps * STEP)) / STEP)
        const c = cells.querySelector<HTMLElement>(`[data-row="0"][data-step="${step}"]`)
        if (c) {
          el.style.transform = `translateX(${c.offsetLeft}px)`
          el.style.width = `${c.offsetWidth}px`
        }
      }),
    [clip.start, clip.length, clip.offset, steps],
  )

  return (
    <div className="scroll h-full overflow-auto pr-4 pb-4">
      <div
        ref={grid} data-roll role="grid" onContextMenu={context} aria-label={`Séquence de ${clip.name}. Flèches pour se déplacer, Entrée pour poser un coup.`} tabIndex={0} className="group relative min-w-max touch-none outline-none"
        onPointerDown={down} onPointerMove={move} onPointerUp={() => (paint.current = null)} onPointerCancel={() => (paint.current = null)} onKeyDown={keys} onFocus={place}
      >
        {pads.map((p, row) => <Row key={row} row={row} name={sounds[p.sound]?.name ?? p.sound} steps={steps} levels={levels[row].join()} color={track.color} chosen={row === pad} onAudition={audition} />)}
        <div ref={cursor} aria-hidden className="pointer-events-none absolute inset-y-0 left-0 rounded-md bg-label/[0.09] opacity-0" />
        <div ref={ring} aria-hidden className="pointer-events-none absolute hidden rounded-lg outline-2 outline-[var(--focus)] group-focus-visible:block" />
      </div>
    </div>
  )
}
