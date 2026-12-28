import { useEffect, useRef } from 'react'
import { clock, engine, onFrame } from '@/lib/engine'
import { noteName } from '@/project/types'

/** Accordeur : la note la plus proche, et l'aiguille en centièmes de demi-ton. Vert quand c'est juste. */
export function Tuner() {
  const note = useRef<HTMLSpanElement>(null)
  const cents = useRef<HTMLSpanElement>(null)
  const needle = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    engine.setTuner(true)
    let shown = 0
    let quiet = 0
    const stop = onFrame(() => {
      if (!note.current || !cents.current || !needle.current) return
      // Une corde qui s'éteint garde sa note un instant : on lit sans se presser.
      if (!clock.pitch) {
        if (++quiet === 60) { note.current.textContent = '–'; cents.current.textContent = 'Joue une corde'; needle.current.style.opacity = '0' }
        return
      }
      quiet = 0
      const exact = 69 + 12 * Math.log2(clock.pitch / 440)
      const near = Math.round(exact)
      const off = (exact - near) * 100
      shown = Math.abs(off - shown) > 40 ? off : shown + (off - shown) * 0.2
      const good = Math.abs(shown) < 4
      note.current.textContent = noteName(near)
      cents.current.textContent = good ? 'Juste' : shown < 0 ? `Trop grave de ${Math.round(-shown)}` : `Trop aigu de ${Math.round(shown)}`
      needle.current.style.opacity = '1'
      needle.current.style.left = `${50 + shown}%`
      needle.current.style.background = good ? 'var(--green)' : 'var(--orange)'
    })
    return () => { stop(); engine.setTuner(false) }
  }, [])
  return (
    <div role="group" aria-label="Accordeur" className="flex flex-col items-center gap-2 rounded-2xl bg-fill px-3 pt-2.5 pb-3">
      <span ref={note} className="text-[28px] leading-8 font-semibold tabular-nums">–</span>
      <span aria-hidden className="relative h-5 w-full">
        <span className="absolute inset-x-0 top-1/2 h-px bg-[var(--grid-strong)]" />
        {[-50, -25, 0, 25, 50].map((c) => <span key={c} className={`absolute top-1/2 w-px -translate-y-1/2 bg-[var(--label-3)] ${c ? 'h-2' : 'h-5'}`} style={{ left: `${50 + c}%` }} />)}
        <span ref={needle} className="absolute top-0 h-5 w-[3px] -translate-x-1/2 rounded-full opacity-0" />
      </span>
      <span ref={cents} className="text-sub text-label-2 tabular-nums">Joue une corde</span>
    </div>
  )
}
