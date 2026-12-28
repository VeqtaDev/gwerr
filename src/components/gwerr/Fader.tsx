import { formatDb, gainToTravel, travelToGain } from '@/project/types'
import { LevelMeter } from './LevelMeter'
import { useGlassThumb, thumbShadow, type ThumbSpec } from './glass-thumb'
import { useScrub } from './scrub'
import { valueMenu } from './value-menu'

const W = 60
const PAD = 16
const MARKS = [6, 0, -6, -12, -24, -48]

const paintFader: ThumbSpec['painter'] = (ctx, v) => {
  const { h, y, ink, rest } = v as { h: number; y: number; rest: number; ink: { track: string; tick: string; accent: string; shadow: string } }
  const x = W / 2
  const bar = (from: number, to: number, color: string) => {
    ctx.beginPath()
    ctx.roundRect(x - 3, from, 6, to - from, 3)
    ctx.fillStyle = color
    ctx.fill()
  }
  bar(PAD, h - PAD, ink.track)
  if (h - PAD - y > 3) bar(y, h - PAD, ink.accent)
  ctx.fillStyle = ink.tick
  for (const db of MARKS) {
    const m = h - PAD - gainToTravel(10 ** (db / 20)) * (h - PAD * 2)
    ctx.fillRect(x - 13, m - 0.5, db === 0 ? 7 : 4, 1)
    ctx.fillRect(x + (db === 0 ? 6 : 9), m - 0.5, db === 0 ? 7 : 4, 1)
  }
  thumbShadow(ctx, x, y, 28, 13, ink.shadow, rest)
  return [0, 0, W, h]
}

type FaderProps = { label: string; value: number; onChange: (gain: number) => void; height: number; slots: number[] | 'master'; /** Montre la courbe de ce volume. */ onCurve?: () => void }

/** Fader de console : grave en bas, 0 dB aux quatre cinquièmes, niveau en direct à côté. */
export function Fader({ label, value, onChange, height, slots, onCurve }: FaderProps) {
  const h = height + PAD * 2
  const travel = gainToTravel(value)
  const place = ([t]: number[]): [number, number] => [W / 2, h - PAD - t * height]
  const { canvas, press } = useGlassThumb({
    width: W, height: h, rest: { w: 28, h: 13 }, held: { w: 46, h: 27 },
    target: [travel], place, painter: paintFader,
    values: (v, ink) => ({ h, y: place(v)[1], ink }),
  })
  const scrub = useScrub({ travel, onTravel: (t) => onChange(travelToGain(t)), onReset: () => onChange(1), onHold: press, distance: height })
  return (
    <div className="flex items-center gap-1">
      <div
        role="slider" tabIndex={0} aria-orientation="vertical" aria-label={label} aria-valuemin={0} aria-valuemax={2} aria-valuenow={value} aria-valuetext={formatDb(value)}
        title={`${label} : ${formatDb(value)}`}
        onContextMenu={(e) => valueMenu(e, { label, value: travel, format: (t) => formatDb(travelToGain(t)), range: { min: 0, max: 1 }, reset: gainToTravel(1), onChange: (t) => onChange(travelToGain(t)), onCurve })}
        className="relative w-9 touch-none rounded-lg" style={{ height }} {...scrub}
      >
        <div className="pointer-events-none absolute" style={{ left: (36 - W) / 2, top: -PAD, width: W, height: h }}>{canvas}</div>
      </div>
      <LevelMeter slots={slots} height={height} />
    </div>
  )
}
