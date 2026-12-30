import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { engine, onFrame } from '@/lib/engine'
import { ordered, panWithWheel, type Box } from '@/lib/pan'
import { CHORDS, pulls, SCALES } from '@/project/notes'
import { editClip, set, useStore } from '@/project/store'
import { clamp, isBlack, noteName, uid, playedAs, type Clip, type Note, type Track } from '@/project/types'
import { rollMenu } from './menus'
import { ctrl } from '@/lib/mac'

const ROW = 15
const KEYS = 64
const LOW = 24
const HIGH = 108
const COUNT = HIGH - LOW + 1
/** Hauteur de la bande où l'on règle la force des notes. */
const FORCE = 54
const top = (pitch: number) => (HIGH - pitch) * ROW

type Gesture = { mode: 'move' | 'size' | 'velocity'; x: number; y: number; originals: Note[]; key: string; base: number; up: number; moved: boolean; toggle?: string }
let gestures = 0

/** Une octave de fond. Sans gamme : les touches noires sont ombrées ; avec : ce qui en sort l'est. */
const octave = (scale: { root: number; kind: string } | null) => {
  const steps: readonly number[] | undefined = SCALES.find(([id]) => id === scale?.kind)?.[2]
  const rows = Array.from({ length: 12 }, (_, i) => {
    const pitch = HIGH - i
    const shaded = steps && scale ? !steps.includes((pitch - scale.root + 120) % 12) : isBlack(pitch)
    const tonic = steps && scale && pitch % 12 === scale.root
    return `${tonic ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : shaded ? 'var(--fill)' : 'transparent'} ${i * ROW}px ${(i + 1) * ROW}px`
  })
  return `linear-gradient(to bottom, ${rows.join(', ')}) 0 0 / 100% ${ROW * 12}px`
}

/** Ce que les autres instruments jouent sous ce clip, ramené à son motif. */
function ghostsOf(tracks: Track[], own: number, clip: Clip, pattern: number) {
  const out: { x: number; length: number; pitch: number; color: string }[] = []
  const zero = clip.start - clip.offset
  for (const t of tracks) {
    if (t.id === own || playedAs(t) !== 'synth') continue
    for (const c of t.clips) {
      const end = Math.min(c.start + c.length, zero + pattern)
      const turn = c.pattern || c.length
      if (c.muted || end <= zero) continue
      const first = Math.max(0, Math.floor((zero - c.start + c.offset) / turn))
      for (let base = c.start - c.offset + first * turn; base < end; base += turn)
        for (const n of c.notes) {
          const at = base + n.start
          if (n.start < turn && at >= Math.max(c.start, zero) - 0.001 && at < end) out.push({ x: at - zero, length: Math.min(n.length, end - at), pitch: n.pitch, color: t.color })
          if (out.length > 1_500) return out
        }
    }
  }
  return out
}

/**
 * Piano roll. Cliquer pose une note ou un accord, glisser la déplace, son bord droit l'allonge, Alt règle sa force,
 * clic droit ou Suppr l'enlève ; à côté des notes, ou sur plusieurs notes choisies, le clic droit ouvre un menu. Maj ajoute à la sélection, Maj en glissant copie, Ctrl en glissant choisit au rectangle.
 */
export function PianoRoll({ track, clip }: { track: Track; clip: Clip }) {
  const snap = useStore((s) => s.snap)
  const chosen = useStore((s) => s.notes)
  const setChosen = (notes: string[]) => set({ notes })
  const scale = useStore((s) => s.scale)
  const chord = useStore((s) => s.chord)
  const tracks = useStore((s) => (s.ghosts ? s.project.tracks : null))
  const [grow, setGrow] = useState(1)
  const [box, setBox] = useState<Box | null>(null)
  const erasing = useRef(false)
  /** Le dernier clic droit a gommé quelque chose, ou a glissé : pas de menu à sa suite. */
  const rubbed = useRef(false)
  const sounding = useRef<number[]>([])
  const [width, setWidth] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const lastLength = useRef(1)
  const pattern = clip.pattern || clip.length
  const zoom = Math.max(26, (width - KEYS - 9) / pattern) * grow
  const ghosts = useMemo(() => (tracks ? ghostsOf(tracks, track.id, clip, pattern) : []), [tracks, track.id, clip.start, clip.offset, pattern])

  const slides = useMemo(() => pulls(clip.notes, pattern), [clip.notes, pattern])

  useLayoutEffect(() => {
    const s = scroller.current!
    const pitches = clip.notes.map((n) => n.pitch)
    const middle = pitches.length ? (Math.min(...pitches) + Math.max(...pitches)) / 2 : 60
    s.scrollTop = top(middle) - s.clientHeight / 2
    setWidth(s.clientWidth)
    const watch = new ResizeObserver(() => setWidth(s.clientWidth))
    watch.observe(s)
    set({ notes: [] })
    return () => watch.disconnect()
  }, [])
  // Ctrl + molette : grossir autour du pointeur.
  const scaleOf = useRef(zoom)
  scaleOf.current = zoom
  useEffect(() => {
    const s = scroller.current!
    const wheel = (e: WheelEvent) => {
      if (!ctrl(e)) return
      e.preventDefault()
      const at = e.clientX - s.getBoundingClientRect().left - KEYS
      const beat = (s.scrollLeft + at) / scaleOf.current
      setGrow((g) => clamp(g * Math.exp(-e.deltaY * 0.002), 1, 12))
      requestAnimationFrame(() => (s.scrollLeft = beat * scaleOf.current - at))
    }
    s.addEventListener('wheel', wheel, { passive: false })
    return () => s.removeEventListener('wheel', wheel)
  }, [])
  useEffect(
    () =>
      onFrame((beat) => {
        const at = beat - clip.start
        const inside = at >= 0 && at < clip.length
        if (!head.current) return
        head.current.style.opacity = inside ? '1' : '0'
        if (inside) head.current.style.transform = `translateX(${((at + clip.offset) % pattern) * zoom}px)`
      }),
    [clip.start, clip.length, clip.offset, pattern, zoom],
  )

  const spot = (e: PointerEvent) => {
    const b = board.current!.getBoundingClientRect()
    return { beat: (e.clientX - b.left) / zoom, pitch: clamp(HIGH - Math.floor((e.clientY - b.top) / ROW), LOW, HIGH) }
  }
  const hush = () => sounding.current.splice(0).forEach((p) => engine.noteOff(track.id, p))
  const hear = (pitches: number[], velocity = 0.8) => {
    hush()
    // Un gros accord choisi ne se rejoue pas en entier à chaque pas.
    sounding.current = [...new Set(pitches)].slice(0, 6)
    sounding.current.forEach((p) => engine.noteOn(track.id, p, velocity))
  }
  const remove = (ids: string[]) => {
    editClip(clip.id, (c) => void (c.notes = c.notes.filter((n) => !ids.includes(n.id))), erasing.current ? 'erase' : '')
    setChosen(chosen.filter((n) => !ids.includes(n)))
  }
  const press = useRef({ x: 0, y: 0 })
  const under = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-note]')?.dataset.note
  const local = (e: PointerEvent) => { const b = board.current!.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 2) return
    e.currentTarget.setPointerCapture(e.pointerId)
    scroller.current?.focus({ preventScroll: true })
    if (e.button === 2) {
      const id = under(e)
      rubbed.current = false
      press.current = { x: e.clientX, y: e.clientY }
      if (id && chosen.length > 1 && chosen.includes(id)) return
      erasing.current = true
      if (id) remove([id])
      rubbed.current = !!id
      return
    }
    const { beat, pitch } = spot(e)
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-note]')
    const key = `notes${++gestures}`
    if (!el && ctrl(e)) {
      const { x, y } = local(e)
      return setBox({ x, y, x2: x, y2: y })
    }
    if (!el) {
      if (beat >= pattern) return
      const start = Math.floor(beat / snap) * snap
      const shape: readonly number[] = CHORDS.find(([id]) => id === chord)?.[2] ?? [0]
      const made = shape.filter((s) => pitch + s <= HIGH).map((s): Note => ({ id: uid(), start, length: Math.min(lastLength.current, pattern - start), pitch: pitch + s, velocity: 0.8 }))
      hear(made.map((n) => n.pitch))
      editClip(clip.id, (c) => void c.notes.push(...made), key)
      setChosen(made.map((n) => n.id))
      gesture.current = { mode: 'size', x: e.clientX, y: e.clientY, originals: made, key, base: pitch, up: 0, moved: false }
      return
    }
    const id = el.dataset.note!
    const picked = clip.notes.find((n) => n.id === id)
    if (!picked) return
    const has = chosen.includes(id)
    const ids = has ? chosen : e.shiftKey ? [...chosen, id] : [id]
    setChosen(ids)
    hear([picked.pitch], picked.velocity)
    const mode = e.altKey ? 'velocity' : (e.target as HTMLElement).dataset.edge ? 'size' : 'move'
    gesture.current = { mode, x: e.clientX, y: e.clientY, originals: clip.notes.filter((n) => ids.includes(n.id)), key, base: picked.pitch, up: 0, moved: false, toggle: has && e.shiftKey ? id : undefined }
  }
  const move = (e: PointerEvent) => {
    if (erasing.current) {
      if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 4) rubbed.current = true
      const id = under(e)
      return id ? remove([id]) : undefined
    }
    if (box) { const { x, y } = local(e); return setBox({ ...box, x2: x, y2: y }) }
    const g = gesture.current
    if (!g || (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 3)) return
    if (!g.moved && g.mode === 'move' && e.shiftKey) {
      // La copie part sous le pointeur, l'original reste.
      const copies = g.originals.map((n) => ({ ...n, id: uid() }))
      editClip(clip.id, (c) => void c.notes.push(...copies), g.key)
      g.originals = copies
      setChosen(copies.map((n) => n.id))
    }
    g.moved = true
    const by = (e.clientX - g.x) / zoom
    const rows = -Math.round((e.clientY - g.y) / ROW)
    const first = Math.min(...g.originals.map((n) => n.start))
    const shift = Math.max(-first, Math.round((first + by) / snap) * snap - first)
    const up = clamp(rows, LOW - Math.min(...g.originals.map((n) => n.pitch)), HIGH - Math.max(...g.originals.map((n) => n.pitch)))
    editClip(clip.id, (c) => {
      for (const o of g.originals) {
        const n = c.notes.find((n) => n.id === o.id)
        if (!n) continue
        if (g.mode === 'move') { n.start = Math.min(o.start + shift, pattern - snap); n.pitch = o.pitch + up }
        else if (g.mode === 'size') lastLength.current = n.length = Math.max(snap / 2, Math.round((o.start + o.length + by) / snap) * snap - o.start)
        else n.velocity = clamp(o.velocity + (g.y - e.clientY) / 120, 0.05, 1)
      }
    }, g.key)
    if (g.mode === 'move' && up !== g.up) { hear([g.base + up]); g.up = up }
  }
  const up = () => {
    erasing.current = false
    if (box) {
      const b = ordered(box)
      setBox(null)
      return setChosen(clip.notes.filter((n) => n.start * zoom < b.right && (n.start + n.length) * zoom > b.left && top(n.pitch) < b.bottom && top(n.pitch) + ROW > b.top).map((n) => n.id))
    }
    hush()
    const g = gesture.current
    if (g?.toggle && !g.moved) setChosen(chosen.filter((n) => n !== g.toggle))
    gesture.current = null
  }
  /** La bande du bas : on y dessine la force, note par note ; sur une note choisie, toutes suivent. */
  const force = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.buttons) return
    const b = e.currentTarget.getBoundingClientRect()
    const beat = (e.clientX - b.left) / zoom
    const velocity = clamp(1 - (e.clientY - b.top - 4) / (FORCE - 8), 0.05, 1)
    const near = Math.min(...clip.notes.map((n) => Math.abs(n.start - beat)))
    if (near * zoom > 12) return
    const hit = clip.notes.filter((n) => Math.abs(Math.abs(n.start - beat) - near) < 0.001)
    const ids = hit.some((n) => chosen.includes(n.id)) ? chosen : hit.map((n) => n.id)
    editClip(clip.id, (c) => c.notes.forEach((n) => { if (ids.includes(n.id)) n.velocity = velocity }), 'force')
  }
  const keys = (e: KeyboardEvent) => {
    const nudge = (beats: number, semis: number) => editClip(clip.id, (c) => c.notes.forEach((n) => { if (chosen.includes(n.id)) { n.start = clamp(n.start + beats, 0, pattern - snap); n.pitch = clamp(n.pitch + semis, LOW, HIGH) } }), 'nudge')
    const octave = e.shiftKey ? 12 : 1
    // Le reste du clavier est dans App.tsx.
    if (ctrl(e) || e.altKey) return
    if (chosen.length && e.key === 'ArrowUp') nudge(0, octave)
    else if (chosen.length && e.key === 'ArrowDown') nudge(0, -octave)
    else if (chosen.length && e.key === 'ArrowLeft') nudge(-snap, 0)
    else if (chosen.length && e.key === 'ArrowRight') nudge(snap, 0)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const line = (size: number, color: string) => `linear-gradient(to right, ${color} 1px, transparent 1px) 0 0 / ${size}px 100%`

  return (
    <div ref={scroller} tabIndex={0} role="application" data-roll aria-label={`Piano roll de ${clip.name}`} onKeyDown={keys} onPointerDownCapture={panWithWheel} className="scroll h-full overflow-auto outline-offset-[-3px]">
      <div className="relative flex" style={{ height: COUNT * ROW, width: KEYS + pattern * zoom + 8 }}>
        <div className="sticky left-0 z-10 shrink-0 bg-panel" style={{ width: KEYS }}>
          {Array.from({ length: COUNT }, (_, i) => HIGH - i).map((pitch) => {
            const black = isBlack(pitch)
            return (
              <div
                key={pitch} title={noteName(pitch)} className={`flex touch-none items-center justify-end border-b pr-1.5 text-sub text-label-2 ${black ? 'mr-6 rounded-r-[4px] border-transparent bg-[var(--key-black)]' : 'rounded-r-[4px] border-separator bg-[var(--key-white)]'} active:brightness-90`} style={{ height: ROW }}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); engine.noteOn(track.id, pitch) }} onPointerUp={() => engine.noteOff(track.id, pitch)} onPointerCancel={() => engine.noteOff(track.id, pitch)}
              >
                {pitch % 12 === 0 && noteName(pitch)}
              </div>
            )
          })}
        </div>
        <div
          ref={board} className="relative touch-none bg-canvas" style={{ width: pattern * zoom, background: `${line(4 * zoom, 'var(--grid-strong)')}, ${line(zoom, 'var(--grid-strong)')}, ${snap * zoom > 7 ? `${line(snap * zoom, 'var(--grid)')}, ` : ''}${octave(scale)}, var(--canvas)` }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onContextMenu={(e) => { e.preventDefault(); if (rubbed.current) return void (rubbed.current = false); rollMenu(e, Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom), pattern) }}
        >
          {ghosts.map((g, i) => <span key={i} aria-hidden className="pointer-events-none absolute rounded-[4px] opacity-25" style={{ left: g.x * zoom, top: top(g.pitch) + 3, width: Math.max(3, g.length * zoom - 1.5), height: ROW - 6, background: `var(--${g.color})` }} />)}
          {clip.notes.filter((n) => n.start < pattern).map((n) => (
            <div
              key={n.id} data-note={n.id} data-slide={n.slide || undefined} title={n.slide ? `Glissé vers ${noteName(n.pitch)}${slides.some((s) => s.id === n.id) ? '' : ', sans note à tirer'}` : `${noteName(n.pitch)}, force ${Math.round(n.velocity * 100)} %`} className="absolute overflow-hidden rounded-[5px]"
              style={{ left: n.start * zoom + 0.5, top: top(n.pitch) + 1, width: Math.max(4, Math.min(n.length, pattern - n.start) * zoom - 1.5), height: ROW - 2, background: `color-mix(in srgb, var(--${track.color}) ${n.slide ? 22 : Math.round(38 + n.velocity * 62)}%, var(--canvas))`, boxShadow: chosen.includes(n.id) ? '0 0 0 2px var(--label)' : n.slide ? `inset 0 0 0 1.5px var(--${track.color})` : undefined }}
            >
              <span data-edge="right" className="absolute inset-y-0 right-0 w-2 max-w-[40%] cursor-ew-resize" />
            </div>
          ))}
          {slides.length > 0 && (
            // Le trajet de la hauteur : de la note tirée jusqu'à la fin du glissé.
            <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible" fill="none" stroke="var(--label)" strokeWidth="2" strokeLinecap="round">
              {slides.map((s) => {
                const [a, b, y, y2] = [s.start * zoom, Math.min(s.start + s.length, pattern) * zoom, top(s.from) + ROW / 2, top(s.to) + ROW / 2]
                return <g key={s.id}><path d={`M${a} ${y}L${b} ${y2}`} /><circle cx={a} cy={y} r="2.5" fill="var(--label)" stroke="none" /></g>
              })}
            </svg>
          )}
          {box && (({ left, top, right, bottom }) => <div aria-hidden className="pointer-events-none absolute z-[2] rounded-md border border-accent bg-accent/15" style={{ left, top, width: right - left, height: bottom - top }} />)(ordered(box))}
          <div ref={head} aria-hidden className="pointer-events-none absolute inset-y-0 -left-px w-0.5 bg-label opacity-0" />
        </div>
      </div>
      <div className="sticky bottom-0 z-[11] flex border-t border-separator bg-panel" style={{ height: FORCE, width: KEYS + pattern * zoom + 8 }}>
        <span className="sticky left-0 z-10 grid shrink-0 place-items-center bg-panel text-sub text-label-2" style={{ width: KEYS }}>Force</span>
        <div
          title="Glisser pour régler la force des notes" className="relative cursor-ns-resize touch-none" style={{ width: pattern * zoom }}
          onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); force(e) } }} onPointerMove={force}
        >
          {clip.notes.filter((n) => n.start < pattern).map((n) => (
            <span key={n.id} aria-hidden className="pointer-events-none absolute bottom-1 w-[5px] rounded-full" style={{ left: n.start * zoom, height: n.velocity * (FORCE - 8), background: `var(--${track.color})`, opacity: chosen.length && !chosen.includes(n.id) ? 0.4 : 1 }} />
          ))}
        </div>
      </div>
    </div>
  )
}
