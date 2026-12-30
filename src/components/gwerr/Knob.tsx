import { useState } from 'react'
import { useGlassThumb, thumbShadow, type ThumbSpec } from './glass-thumb'
import { valueMenu } from './value-menu'
import { fromTravel, toTravel, useScrub, type Range } from './scrub'

const START = Math.PI * 0.75
const SWEEP = Math.PI * 1.5
const PAD = 9

export type KnobProps = Range & {
  label: string
  value: number
  onChange: (v: number) => void
  format: (v: number) => string
  /** Valeur d'un double-clic. */
  reset: number
  /** L'arc part de cette valeur (le centre d'une balance). Par défaut, du minimum. */
  origin?: number
  size?: number
  /** Montre la courbe de ce réglage. */
  onCurve?: () => void
}

const paintDial: ThumbSpec['painter'] = (ctx, v) => {
  const { c, r, t, from, ink, x, y, dot, rest } = v as { c: number; r: number; t: number; from: number; ink: { track: string; face: string; edge: string; tick: string; accent: string; shadow: string }; x: number; y: number; dot: number; rest: number }
  const arc = (a: number, b: number, color: string, width: number) => {
    ctx.beginPath()
    ctx.arc(c, c, r, START + SWEEP * Math.min(a, b), START + SWEEP * Math.max(a, b))
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(c, c, r - 7, 0, Math.PI * 2)
  ctx.fillStyle = ink.face
  ctx.fill()
  ctx.strokeStyle = ink.edge
  ctx.lineWidth = 1
  ctx.stroke()
  // L'aiguille : la valeur se lit aussi sans la couleur.
  const a = START + SWEEP * t
  ctx.beginPath()
  ctx.moveTo(c + Math.cos(a) * (r - 17), c + Math.sin(a) * (r - 17))
  ctx.lineTo(c + Math.cos(a) * (r - 11), c + Math.sin(a) * (r - 11))
  ctx.strokeStyle = ink.tick
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.stroke()
  arc(0, 1, ink.track, 4)
  if (Math.abs(t - from) > 0.004) arc(from, t, ink.accent, 4)
  thumbShadow(ctx, x, y, dot, dot, ink.shadow, rest)
  return [0, 0, c * 2, c * 2]
}

/** Potentiomètre : un curseur circulaire dont le pouce devient une lentille quand on le tient. */
export function Knob({ label, value, onChange, format, reset, origin, size = 46, onCurve, ...range }: KnobProps) {
  const [held, setHeld] = useState(false)
  const box = size + PAD * 2
  const c = box / 2
  const r = size / 2 - 3
  const at = (t: number): [number, number] => [c + Math.cos(START + SWEEP * t) * r, c + Math.sin(START + SWEEP * t) * r]
  const travel = toTravel(value, range)
  const { canvas, press } = useGlassThumb({
    width: box, height: box, rest: { w: 11, h: 11 }, held: { w: 25, h: 25 },
    target: [travel],
    place: ([t]) => at(t),
    painter: paintDial,
    values: ([t], ink) => ({ c, r, t, from: origin === undefined ? 0 : toTravel(origin, range), ink, x: at(t)[0], y: at(t)[1], dot: 11 }),
  })
  const scrub = useScrub({ travel, onTravel: (t) => onChange(fromTravel(t, range)), onReset: () => onChange(reset), onHold: (h) => { press(h); setHeld(h) }, key: Math.max(0.02, (range.step ?? 0) / (range.max - range.min)) })
  return (
    <div className="flex w-16 flex-col items-center gap-1">
      <div
        role="slider" tabIndex={0} aria-label={label} aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={value} aria-valuetext={format(value)}
        title={`${label} : ${format(value)}`}
        onContextMenu={(e) => valueMenu(e, { label, value, format, range, reset, onChange, onCurve })}
        className="relative touch-none rounded-full" style={{ width: size, height: size }} {...scrub}
      >
        <div className="pointer-events-none absolute" style={{ inset: -PAD, width: box, height: box }}>{canvas}</div>
      </div>
      <span className={`max-w-full truncate text-sub tabular-nums ${held ? 'text-label' : 'text-label-2'}`}>{held ? format(value) : label}</span>
    </div>
  )
}
