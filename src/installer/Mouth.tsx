import { useEffect, useRef } from 'react'
import logo from '@/assets/logo.svg?raw'

/**
 * La gueule du logo, vivante : ses dents bougent comme les barres d'un égaliseur et s'allument avec l'avancée.
 * Le contour et les deux crocs viennent du logo ; les trois colonnes du milieu sont recalculées, car leur coupure bouge.
 */
const paths = (id: string) => / d="([^"]+)"/.exec(logo.slice(logo.indexOf(`<g id="${id}"`)))![1]
const LIPS = paths('s1')
const [RIGHT, LEFT] = paths('s2').split(/(?=M)/).slice(3)

/** Arrondi des dents, et gencive entre elles et le bord. */
const ROUND = 26
const GUM = 43
const GAP = 52
const COLUMNS = [{ x: 304.7, cut: 499 }, { x: 456.7, cut: 569 }, { x: 608.7, cut: 425 }]
const WIDTH = 109.3

// Le contour, rentré vers l'intérieur : c'est là que passe le centre des coins arrondis.
const edge = [...LIPS.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[CZ])/g)].map((m) => [Number(m[1]), Number(m[2])])
const inner = edge.map(([x, y], i) => {
  const a = edge.at(i - 1)!, b = edge[(i + 1) % edge.length]
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
  return [x + (dy / l) * (GUM + ROUND), y - (dx / l) * (GUM + ROUND)]
})
function side(x: number, low: boolean) {
  const hits: number[] = []
  inner.forEach((a, i) => {
    const b = inner[(i + 1) % inner.length]
    if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) hits.push(a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]))
  })
  return low ? Math.max(...hits) : Math.min(...hits)
}
const curves = COLUMNS.map(({ x }) => {
  const xs = Array.from({ length: 9 }, (_, i) => x + ROUND + ((WIDTH - ROUND * 2) * i) / 8)
  const line = (low: boolean) => xs.map((v) => `${v.toFixed(1)} ${side(v, low).toFixed(1)}`)
  return { from: xs[0].toFixed(1), to: xs[8].toFixed(1), top: line(false), bottom: line(true).reverse() }
})
const upper = (c: number, cut: number) => `M${curves[c].top.join('L')}L${curves[c].to} ${(cut - ROUND).toFixed(1)}L${curves[c].from} ${(cut - ROUND).toFixed(1)}Z`
const lower = (c: number, cut: number) => `M${curves[c].bottom.join('L')}L${curves[c].from} ${(cut + GAP + ROUND).toFixed(1)}L${curves[c].to} ${(cut + GAP + ROUND).toFixed(1)}Z`

export type Mood = 'rest' | 'work' | 'done' | 'sad'

export function Mouth({ mood, progress, className }: { mood: Mood; progress: number; className?: string }) {
  const root = useRef<SVGSVGElement>(null)
  const live = useRef({ mood, progress })
  live.current = { mood, progress }

  useEffect(() => {
    const svg = root.current!
    const teeth = [...svg.querySelectorAll<SVGGElement>('[data-tooth]')]
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const cuts = COLUMNS.map((c) => ({ at: c.cut, v: 0 }))
    const lit = teeth.map(() => 1)
    let frame = 0
    let last = performance.now()
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const { mood, progress } = live.current
      const t = now / 1000
      let moved = false
      cuts.forEach((c, i) => {
        const wave = Math.sin(t * (6.1 + i * 1.7) + i * 2.1) * 0.6 + Math.sin(t * (9.7 - i * 1.3) + i) * 0.4
        const aim = mood === 'sad' ? 500 : mood === 'work' && !still.matches ? 500 + wave * 86 : COLUMNS[i].cut
        // Un ressort : à la fin, les dents claquent à leur place.
        c.v += ((aim - c.at) * 260 - c.v * 19) * dt
        c.at += c.v * dt
        if (Math.abs(c.v) > 0.5 || Math.abs(aim - c.at) > 0.1) moved = true
      })
      if (moved)
        teeth.forEach((g) => {
          const c = Number(g.dataset.column ?? -1)
          if (c < 0) return
          const d = g.dataset.tooth === 'up' ? upper(c, cuts[c].at) : lower(c, cuts[c].at)
          for (const p of g.children) p.setAttribute('d', d)
        })
      teeth.forEach((g, i) => {
        const aim = mood === 'work' ? Math.min(1, Math.max(0, progress * teeth.length - i)) : mood === 'sad' ? 0 : 1
        if (lit[i] === aim) return
        lit[i] += (aim - lit[i]) * Math.min(1, dt * 14)
        if (Math.abs(aim - lit[i]) < 0.004) lit[i] = aim
        ;(g.lastElementChild as SVGElement).style.opacity = String(lit[i])
      })
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])

  const tooth = (key: string, d: string, light: string, column?: number) => {
    const line = column === undefined ? 0 : ROUND * 2
    return (
      <g key={key} data-tooth={key.slice(0, 2)} data-column={column}>
        <path d={d} fill="#33373f" stroke="#33373f" strokeWidth={line} />
        <path d={d} fill={light} stroke={light} strokeWidth={line} />
      </g>
    )
  }
  return (
    <svg ref={root} viewBox="96 200 832 640" className={`overflow-visible ${className ?? ''}`} aria-hidden strokeLinejoin="round">
      <defs>
        <linearGradient id="lips" gradientUnits="userSpaceOnUse" x1="0" y1="220" x2="0" y2="810"><stop stopColor="#2a2d34" /><stop offset="1" stopColor="#08090b" /></linearGradient>
        <linearGradient id="up" gradientUnits="userSpaceOnUse" x1="0" y1="280" x2="0" y2="600"><stop stopColor="#fff" /><stop offset="1" stopColor="#e6ebf3" /></linearGradient>
        <linearGradient id="low" gradientUnits="userSpaceOnUse" x1="0" y1="480" x2="0" y2="770"><stop stopColor="#f7fafd" /><stop offset="1" stopColor="#ccd5e2" /></linearGradient>
        <filter id="soft" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="16" /></filter>
      </defs>
      <path d={LIPS} fill="#1c5200" opacity=".45" filter="url(#soft)" transform="translate(0 20)" />
      <path d={LIPS} fill="url(#lips)" />
      {tooth('left', LEFT, 'url(#up)')}
      {COLUMNS.map((c, i) => [tooth(`up${i}`, upper(i, c.cut), 'url(#up)', i), tooth(`lo${i}`, lower(i, c.cut), 'url(#low)', i)])}
      {tooth('right', RIGHT, 'url(#up)')}
    </svg>
  )
}
