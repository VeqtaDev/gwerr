import { useEffect, useRef } from 'react'
import { clock, onFrame } from '@/lib/engine'

/** −60 dB en bas, +3 dB en haut. */
const level = (peak: number) => (peak < 0.001 ? 0 : Math.min(1, (20 * Math.log10(peak) + 60) / 63))

type Props = { slots: number[] | 'master'; /** Pistes, entrées de la carte son, ou sortie en direct. */ from?: 'peaks' | 'input' | 'live'; height?: number; horizontal?: boolean; className?: string }

/** Niveau en direct. Vert, puis jaune à −12 dB, rouge à −1 dB (HIG, Gauges : la couleur signale les seuils). */
export function LevelMeter({ slots, from = 'peaks', height, horizontal = false, className = '' }: Props) {
  const fills = useRef<(HTMLSpanElement | null)[]>([])
  const bars = slots === 'master' ? [0, 1] : slots
  const key = String(bars)
  useEffect(
    () =>
      onFrame(() => {
        bars.forEach((slot, i) => {
          const fill = fills.current[i]
          const v = level((slots === 'master' ? clock.master : clock[from])[slot])
          if (fill) fill.style.clipPath = horizontal ? `inset(0 ${(1 - v) * 100}% 0 0)` : `inset(${(1 - v) * 100}% 0 0 0)`
        })
      }),
    // La liste est comparée par son contenu.
    [key, slots === 'master', from, horizontal],
  )
  return (
    <span aria-hidden className={`flex shrink-0 gap-0.5 ${horizontal ? 'flex-col' : ''} ${className}`} style={{ height }}>
      {bars.map((slot, i) => (
        <span key={slot} className={`relative block overflow-hidden rounded-full bg-[var(--meter-off)] ${horizontal ? 'h-1 w-full' : 'h-full w-1'}`}>
          <span
            ref={(el) => void (fills.current[i] = el)} className="absolute inset-0 block"
            style={{ clipPath: 'inset(0 100% 0 0)', background: `linear-gradient(${horizontal ? 'to right' : 'to top'}, var(--green) 70%, var(--yellow) 82%, var(--red) 95%)` }}
          />
        </span>
      ))}
    </span>
  )
}
