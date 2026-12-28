import type { PointerEvent } from 'react'

/** Clic molette : on attrape la vue et on la glisse. À poser sur `onPointerDownCapture` de l'élément qui défile. */
export function panWithWheel(e: PointerEvent<HTMLElement>) {
  if (e.button !== 1) return
  e.preventDefault()
  e.stopPropagation()
  const el = e.currentTarget
  const from = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
  const move = (m: globalThis.PointerEvent) => el.scrollTo(from.x - m.clientX, from.y - m.clientY)
  const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop) }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}
/** Le rectangle entre deux points, dans l'ordre. */
export type Box = { x: number; y: number; x2: number; y2: number }
export const ordered = (b: Box) => ({ left: Math.min(b.x, b.x2), top: Math.min(b.y, b.y2), right: Math.max(b.x, b.x2), bottom: Math.max(b.y, b.y2) })
