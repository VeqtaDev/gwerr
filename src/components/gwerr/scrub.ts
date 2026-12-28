import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp } from '@/project/types'

/** Une plage de valeurs vue comme une course de 0 à 1. `curve` : `log` pour les fréquences, `square` pour les durées. */
export type Range = { min: number; max: number; curve?: 'log' | 'square'; step?: number }
export const toTravel = (v: number, r: Range) =>
  clamp(r.curve === 'log' ? Math.log(v / r.min) / Math.log(r.max / r.min) : r.curve === 'square' ? Math.sqrt((v - r.min) / (r.max - r.min)) : (v - r.min) / (r.max - r.min), 0, 1)
export const fromTravel = (t: number, r: Range) => {
  const x = clamp(t, 0, 1)
  const v = r.curve === 'log' ? r.min * (r.max / r.min) ** x : r.min + (r.max - r.min) * (r.curve === 'square' ? x * x : x)
  return r.step ? clamp(Math.round(v / r.step) * r.step, r.min, r.max) : v
}

type Options = { travel: number; onTravel: (t: number) => void; onReset?: () => void; onHold?: (held: boolean) => void; distance?: number; key?: number }

/** Glisser vers le haut augmente, vers le bas diminue ; Maj affine. Flèches, Début, Fin, Retour arrière au clavier. */
export function useScrub({ travel, onTravel, onReset, onHold, distance = 170, key = 0.02 }: Options) {
  const drag = useRef<{ id: number; y: number; travel: number } | null>(null)
  const end = (e: PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    onHold?.(false)
  }
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || drag.current) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, y: e.clientY, travel }
      onHold?.(true)
    },
    onPointerMove(e: PointerEvent) {
      const d = drag.current
      if (!d || d.id !== e.pointerId || e.clientY === d.y) return
      d.travel += (d.y - e.clientY) / (e.shiftKey ? distance * 5 : distance)
      d.y = e.clientY
      onTravel(clamp(d.travel, 0, 1))
    },
    onPointerUp: end,
    onPointerCancel: end,
    onDoubleClick: onReset,
    onKeyDown(e: KeyboardEvent) {
      const step = e.shiftKey ? key * 5 : key
      const next = { ArrowUp: travel + step, ArrowRight: travel + step, ArrowDown: travel - step, ArrowLeft: travel - step, Home: 0, End: 1 }[e.key]
      if (next !== undefined) onTravel(clamp(next, 0, 1))
      else if (e.key === 'Backspace' && onReset) onReset()
      else return
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
