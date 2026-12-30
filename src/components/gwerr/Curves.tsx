import { useRef, useState, type PointerEvent } from 'react'
import { clamp, formatHz, formatPercent, formatTime, signed, type SynthParams } from '@/project/types'
import { NumberField } from './NumberField'
import { useGlassThumb, thumbShadow, type Ink, type ThumbSpec } from './glass-thumb'
import { fromTravel, toTravel, type Range } from './scrub'

const W = 240
const H = 96
const M = 14
const CW = W + M * 2
const CH = H + M * 2

/** Le cadre commun : grille discrète, courbe pleine, pastilles. */
function plot(ctx: CanvasRenderingContext2D, trace: (ctx: CanvasRenderingContext2D) => void, ink: Ink, dots: [number, number][], rest: number) {
  ctx.strokeStyle = ink.grid
  ctx.lineWidth = 1
  for (let i = 1; i < 4; i++) {
    ctx.beginPath()
    ctx.moveTo(M + (W * i) / 4, M)
    ctx.lineTo(M + (W * i) / 4, M + H)
    ctx.stroke()
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(M, M - 2, W, H + 2)
  ctx.clip()
  ctx.beginPath()
  trace(ctx)
  ctx.lineTo(M + W, M + H)
  ctx.lineTo(M, M + H)
  ctx.closePath()
  ctx.globalAlpha = 0.2
  ctx.fillStyle = ink.accent
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.beginPath()
  trace(ctx)
  ctx.strokeStyle = ink.accent
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
  dots.forEach(([x, y]) => thumbShadow(ctx, x, y, 11, 11, ink.shadow, rest))
  return [0, 0, CW, CH] as [number, number, number, number]
}

function Surface({ canvas, onDown, onMove, onUp, label }: { canvas: React.ReactNode; label: string; onDown: (x: number, y: number) => void; onMove: (x: number, y: number) => void; onUp: () => void }) {
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    return [e.clientX - b.left + M, e.clientY - b.top + M] as const
  }
  return (
    <div
      role="group" aria-label={label} className="relative touch-none rounded-xl bg-fill" style={{ width: W, height: H }}
      onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); onDown(...at(e)) } }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && onMove(...at(e))}
      onPointerUp={onUp} onPointerCancel={onUp}
    >
      <div className="pointer-events-none absolute" style={{ left: -M, top: -M, width: CW, height: CH }}>{canvas}</div>
    </div>
  )
}

const ATTACK: Range = { min: 0.001, max: 3, curve: 'square' }
const DECAY: Range = { min: 0.01, max: 4, curve: 'square' }
const RELEASE: Range = { min: 0.01, max: 5, curve: 'square' }
const SEG = W / 4

const adsrPoints = ([a, d, s, r]: number[]): [number, number][] => {
  const x1 = M + 4 + a * (SEG - 4)
  const x2 = x1 + 6 + d * (SEG - 6)
  const y = M + H - 4 - s * (H - 12)
  return [[x1, M + 8], [x2, y], [M + 3 * SEG + 6 + r * (SEG - 12), M + H - 4]]
}
const paintAdsr: ThumbSpec['painter'] = (ctx, v) => {
  const { a, d, s, r, ink, rest } = v as { a: number; d: number; s: number; r: number; ink: Ink; rest: number }
  const p = adsrPoints([a, d, s, r])
  return plot(ctx, (c) => {
    c.moveTo(M, M + H)
    c.quadraticCurveTo(M + (p[0][0] - M) * 0.35, p[0][1], p[0][0], p[0][1])
    c.quadraticCurveTo(p[0][0] + (p[1][0] - p[0][0]) * 0.25, p[1][1], p[1][0], p[1][1])
    c.lineTo(M + 3 * SEG, p[1][1])
    c.quadraticCurveTo(M + 3 * SEG + (p[2][0] - M - 3 * SEG) * 0.25, M + H, p[2][0], M + H)
  }, ink, p, rest)
}

type Shape = Pick<SynthParams, 'attack' | 'decay' | 'sustain' | 'release'>
type Edit = (patch: Partial<SynthParams>, key: string) => void

/** L'enveloppe : trois poignées sur la courbe, quatre valeurs dessous. */
export function EnvelopeEditor({ params: p, onChange }: { params: Shape; onChange: (patch: Partial<Shape>, key: string) => void }) {
  const [active, setActive] = useState(1)
  const grab = useRef(1)
  const offset = useRef([0, 0])
  const target = [toTravel(p.attack, ATTACK), toTravel(p.decay, DECAY), p.sustain, toTravel(p.release, RELEASE)]
  const { canvas, press } = useGlassThumb({
    width: CW, height: CH, rest: { w: 11, h: 11 }, held: { w: 28, h: 28 },
    target, place: (v) => adsrPoints(v)[active], painter: paintAdsr,
    values: ([a, d, s, r], ink) => ({ a, d, s, r, ink }),
  })
  const move = (px: number, py: number) => {
    const [x, y] = [px + offset.current[0], py + offset.current[1]]
    const [first] = adsrPoints(target)
    if (grab.current === 0) onChange({ attack: fromTravel((x - M - 4) / (SEG - 4), ATTACK) }, 'env')
    else if (grab.current === 1) onChange({ decay: fromTravel((x - first[0] - 6) / (SEG - 6), DECAY), sustain: clamp((M + H - 4 - y) / (H - 12), 0, 1) }, 'env')
    else onChange({ release: fromTravel((x - M - 3 * SEG - 6) / (SEG - 12), RELEASE) }, 'env')
  }
  return (
    <div className="flex flex-col gap-2">
      <Surface
        canvas={canvas} label="Courbe de l’enveloppe" onMove={move} onUp={() => press(false)}
        onDown={(x, y) => {
          const points = adsrPoints(target)
          const near = points.map(([px, py]) => Math.hypot(px - x, py - y))
          grab.current = near.indexOf(Math.min(...near))
          setActive(grab.current)
          press(true)
          // La poignée la plus proche suit le geste sans sauter sous le pointeur.
          offset.current = [points[grab.current][0] - x, points[grab.current][1] - y]
        }}
      />
      <div className="grid grid-cols-4">
        <NumberField label="Attaque" {...ATTACK} value={p.attack} format={formatTime} onChange={(attack) => onChange({ attack }, 'attack')} />
        <NumberField label="Déclin" {...DECAY} value={p.decay} format={formatTime} onChange={(decay) => onChange({ decay }, 'decay')} />
        <NumberField label="Maintien" min={0} max={1} value={p.sustain} format={formatPercent} onChange={(sustain) => onChange({ sustain }, 'sustain')} />
        <NumberField label="Relâche" {...RELEASE} value={p.release} format={formatTime} onChange={(release) => onChange({ release }, 'release')} />
      </div>
    </div>
  )
}

const CUTOFF: Range = { min: 40, max: 18_000, curve: 'log' }
const handle = ([c, q]: number[]): [number, number] => [M + c * W, M + H - 12 - q * (H - 24)]
const paintFilter: ThumbSpec['painter'] = (ctx, v) => {
  const { c, q, ink, rest } = v as { c: number; q: number; ink: Ink; rest: number }
  const cut = fromTravel(c, CUTOFF)
  const damp = 1 / (0.6 + q * 9)
  return plot(ctx, (g) => {
    for (let i = 0; i <= 120; i++) {
      // Réponse du filtre passe-bas du moteur, en décibels.
      const w = fromTravel(i / 120, CUTOFF) / cut
      const db = -10 * Math.log10((1 - w * w) ** 2 + (damp * w) ** 2)
      g.lineTo(M + (i / 120) * W, M + H * 0.45 - (clamp(db, -60, 24) / 24) * H * 0.42)
    }
  }, ink, [handle([c, q])], rest)
}

/** Le filtre : une seule poignée, la fréquence en largeur et la résonance en hauteur. */
export function FilterEditor({ params: p, onChange }: { params: SynthParams; onChange: Edit }) {
  const { canvas, press } = useGlassThumb({
    width: CW, height: CH, rest: { w: 11, h: 11 }, held: { w: 30, h: 30 },
    target: [toTravel(p.cutoff, CUTOFF), p.resonance], place: handle, painter: paintFilter,
    values: ([c, q], ink) => ({ c, q, ink }),
  })
  const move = (x: number, y: number) => onChange({ cutoff: fromTravel((x - M) / W, CUTOFF), resonance: clamp((M + H - 12 - y) / (H - 24), 0, 1) }, 'filter')
  return (
    <div className="flex flex-col gap-2">
      <Surface canvas={canvas} label="Courbe du filtre" onDown={(x, y) => { press(true); move(x, y) }} onMove={move} onUp={() => press(false)} />
      <div className="grid grid-cols-3">
        <NumberField label="Coupure" {...CUTOFF} value={p.cutoff} format={formatHz} onChange={(cutoff) => onChange({ cutoff }, 'cutoff')} />
        <NumberField label="Résonance" min={0} max={1} value={p.resonance} format={formatPercent} onChange={(resonance) => onChange({ resonance }, 'resonance')} />
        <NumberField label="Enveloppe" min={-4} max={6} value={p.envAmount} format={(v) => `${signed(v, 1)} oct`} onChange={(envAmount) => onChange({ envAmount }, 'envAmount')} />
      </div>
    </div>
  )
}
