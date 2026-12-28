import { useEffect, useRef } from 'react'
import { scaleOptics } from '@/components/liquid-glass/controls/glass/draw'
import { pressedLens, PRESS, sliderOptics, stepSpring, type Spring } from '@/components/liquid-glass/controls/glass/physics'
import type { Box, GlassPaint } from '@/components/liquid-glass/controls/glass/runtime'
import { useGlassCanvas } from '@/components/liquid-glass/controls/glass/useGlassCanvas'

/** Couleurs peintes sous le verre. Un canvas ne lit pas les variables CSS : elles reprennent index.css. */
export const INK = {
  light: { track: 'rgba(60,60,67,0.17)', face: '#ffffff', edge: 'rgba(60,60,67,0.16)', tick: 'rgba(60,60,67,0.3)', accent: '#0a6fe8', shadow: 'rgba(0,0,0,0.26)', grid: 'rgba(60,60,67,0.12)', glass: '#f1f1f5' },
  dark: { track: 'rgba(235,235,245,0.17)', face: '#3a3a40', edge: 'rgba(255,255,255,0.09)', tick: 'rgba(235,235,245,0.28)', accent: '#3a9bff', shadow: 'rgba(0,0,0,0.6)', grid: 'rgba(255,255,255,0.09)', glass: '#47474f' },
}
export type Ink = (typeof INK)['light']

const UNIT = 0.2

/**
 * Le moteur lit une surface presque noire là où un canvas est vide. On peint donc la matière claire
 * de la lentille sous le contrôle, à sa taille exacte. Une fonction par `painter`, pour rester stable.
 */
const bodies = new WeakMap<ThumbSpec['painter'], ThumbSpec['painter']>()
function withBody(painter: ThumbSpec['painter']) {
  let made = bodies.get(painter)
  if (!made)
    bodies.set(painter, (made = (ctx, v) => {
      const alpha = 1 - (v.rest as number)
      if (alpha > 0) {
        const [x, y, w, h] = [v.bx, v.by, v.bw, v.bh] as number[]
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.fillStyle = v.glass as string
        ctx.beginPath()
        ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2)
        ctx.fill()
        ctx.restore()
      }
      return painter(ctx, v)
    }))
  return made
}
type Size = { w: number; h: number }
export type ThumbSpec = {
  width: number
  height: number
  /** Le pouce au repos, puis tenu (px). */
  rest: Size
  held: Size
  /** Valeurs suivies par des ressorts. */
  target: number[]
  place: (v: number[]) => [x: number, y: number]
  /** Peint le contrôle sous le verre. La fonction doit être stable : le moteur ne repeint que si ses valeurs changent. */
  painter: (ctx: CanvasRenderingContext2D, values: Record<string, unknown>) => Box
  values: (v: number[], ink: Ink) => Record<string, unknown>
}

/**
 * Le pouce de verre de la lib, sur n'importe quel tracé : une pastille blanche au repos, une lentille
 * claire qui déforme ce qu'elle survole tant qu'on la tient (HIG, Materials : le verre d'un contrôle
 * de contenu n'apparaît que pendant le geste).
 */
export function useGlassThumb(spec: ThumbSpec) {
  const sim = useRef({ springs: spec.target.map((x): Spring => ({ x, v: 0 })), press: { x: 0, v: 0 } as Spring, pressed: false, x: 0, stretch: 0 })
  if (sim.current.springs.length !== spec.target.length) sim.current.springs = spec.target.map((x) => ({ x, v: 0 }))
  const du = (s: Size) => ({ w: s.w / UNIT, h: s.h / UNIT })
  const optics = scaleOptics(sliderOptics, Math.min(1, du(spec.held).h / 120))

  const { canvasRef, invalidate, failed } = useGlassCanvas({
    width: spec.width,
    height: spec.height,
    unit: UNIT,
    cursorLight: true,
    step(dt, reduced) {
      const s = sim.current
      if (reduced) {
        spec.target.forEach((x, i) => (s.springs[i] = { x, v: 0 }))
        s.press = { x: s.pressed ? 1 : 0, v: 0 }
        s.stretch = 0
        return false
      }
      let moving = false
      spec.target.forEach((x, i) => (moving = stepSpring(s.springs[i], x, 38, 1, dt) || moving))
      const x = spec.place(s.springs.map((v) => v.x))[0]
      const pull = Math.max(-0.05, Math.min(0.05, ((x - s.x) / Math.max(dt, 0.004)) * 1.2e-4))
      s.x = x
      s.stretch += (pull - s.stretch) * Math.min(1, dt * 18)
      const pressing = stepSpring(s.press, s.pressed ? 1 : 0, PRESS.omega * 1.3, PRESS.zeta, dt)
      return moving || pressing || Math.abs(s.stretch) > 1e-3
    },
    draw(bg, _fg, _tokens, theme, paint: GlassPaint = (painter, values) => void painter(bg, values)) {
      const s = sim.current
      const v = s.springs.map((v) => v.x)
      const [x, y] = spec.place(v)
      const lens = pressedLens(s.press.x, du(spec.rest), du(spec.held), 1, optics)
      // La pastille peinte ne sert qu'à l'ombre du repos : elle s'efface quand le verre devient clair.
      paint(withBody(spec.painter), {
        ...spec.values(v, INK[theme]),
        rest: Math.max(0, Math.min(1, 1 - s.press.x * 1.6)),
        glass: INK[theme].glass, bx: x, by: y, bw: lens.hx * 2 * UNIT - 1, bh: lens.hy * 2 * UNIT - 1,
      })
      // Sur fond sombre, une petite lentille vit par son liseré : l'ombre y ferait un trou noir.
      if (theme === 'dark') Object.assign(lens, { shadowOpacity: 0, inner: 0, rim: lens.rim * 1.6 })
      return {
        ...lens,
        x: x / UNIT,
        y: y / UNIT,
        stretchX: 1 + Math.abs(s.stretch),
        stretchY: 1 - Math.abs(s.stretch) * 0.45,
        shiftX: s.stretch * -40,
        frostCenter: '#ffffff',
        frostEdge: '#eceef2',
      }
    },
  })
  const press = (on: boolean) => {
    sim.current.pressed = on
    invalidate()
  }
  const canvas = failed ? <PlainThumb spec={spec} /> : <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0" style={{ width: spec.width, height: spec.height }} />
  return { canvas, press }
}

/** Sans WebGL2 : le même contrôle, pouce mat. */
function PlainThumb({ spec }: { spec: ThumbSpec }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const k = devicePixelRatio
    c.width = spec.width * k
    c.height = spec.height * k
    ctx.scale(k, k)
    spec.painter(ctx, { ...spec.values(spec.target, INK[document.documentElement.classList.contains('dark') ? 'dark' : 'light']), rest: 1 })
    const [x, y] = spec.place(spec.target)
    ctx.beginPath()
    ctx.roundRect(x - spec.rest.w / 2, y - spec.rest.h / 2, spec.rest.w, spec.rest.h, spec.rest.h / 2)
    ctx.fillStyle = '#fff'
    ctx.fill()
  })
  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0" style={{ width: spec.width, height: spec.height }} />
}

/** L'ombre douce d'un pouce au repos : elle le détache d'un panneau clair. */
export function thumbShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, rest: number) {
  if (!rest) return
  ctx.save()
  ctx.globalAlpha = rest
  ctx.shadowColor = color
  ctx.shadowBlur = 5 * devicePixelRatio
  ctx.shadowOffsetY = 1.2 * devicePixelRatio
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2)
  ctx.fill()
  ctx.restore()
}
