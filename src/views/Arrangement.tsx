import { memo, useEffect, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent } from 'react'
import { LevelMeter } from '@/components/gwerr/LevelMeter'
import { NotesPreview, StateButton, Waveform } from '@/components/gwerr/bits'
import { clock, engine, onFrame } from '@/lib/engine'
import { dropFiles } from '@/project/actions'
import { addMarker, removeMarker, stretchClip } from '@/project/editing'
import { ordered, panWithWheel, type Box } from '@/lib/pan'
import { presetOf } from '@/project/fonts'
import { addClip, addPreset, addSound, edit, editBus, editTrack, endGesture, get, openClip, selectTrack, set, soundClip, useStore } from '@/project/store'
import { BEATS_PER_BAR, clamp, clipEnd, MAX_TRACKS, projectEnd, readTempo, uid, playedAs, type Bus, type Clip, type Track } from '@/project/types'
import { CurveLane } from './CurveLane'
import { useRack } from '@/project/plugins'
import { placePlugin } from './Plugins'
import { DRAG } from './Library'
import { busMenu, clipMenu, laneMenu, markerMenu, rulerMenu, trackMenu, tracksMenu } from './menus'
import { LaneMenu } from './Toolbar'
import { ctrl } from '@/lib/mac'

export const LANE = 68
const RULER = 30
const HEADER = 196
export const TOOLBAR = 64
const NO_BUS: Bus[] = []

/** Aimantation adaptée au grossissement : la mesure de loin, le temps, puis la double croche. */
const gridFor = (zoom: number) => (zoom < 9 ? 4 : zoom < 34 ? 1 : zoom < 80 ? 0.5 : 0.25)
const snapTo = (beat: number, step: number) => Math.round(beat / step) * step

/** Un clip audio ne dépasse pas la fin de son fichier. */
const limitOf = (c: Clip, bpm: number) => { const s = c.sample && get().sounds[c.sample]; return s ? (s.seconds * readTempo(c, bpm)) / 60 : Infinity }

const ClipView = memo(function ClipView({ clip, color, zoom, selected }: { clip: Clip; color: string; zoom: number; selected: boolean }) {
  const sound = useStore((s) => (clip.sample ? s.sounds[clip.sample] : undefined))
  const bpm = useStore((s) => (clip.sample ? s.project.bpm : 0))
  return (
    <div
      data-clip={clip.id} data-selected={selected || undefined} role="button" tabIndex={-1} aria-label={`Clip ${clip.name}, mesure ${Math.floor(clip.start / 4) + 1}${clip.muted ? ', muet' : ''}`}
      className={`clip absolute inset-y-[3px] overflow-hidden rounded-[10px] ${clip.muted ? 'opacity-40 grayscale' : ''}`}
      style={{ '--c': `var(--${color})`, left: clip.start * zoom, width: Math.max(4, clip.length * zoom - 1.5) } as CSSProperties}
    >
      <span className="block truncate px-2 pt-1 text-sub font-semibold">{clip.name}{clip.tempo && Math.abs(clip.tempo / bpm - 1) > 0.001 ? <span className="font-normal opacity-75"> {Math.round((clip.tempo / bpm) * 100)} %</span> : null}</span>
      <span className="absolute inset-x-1 top-5 bottom-1.5 block">
        {clip.sample ? sound && <Waveform sound={sound} from={(clip.offset * 60) / readTempo(clip, bpm)} to={((clip.offset + clip.length) * 60) / readTempo(clip, bpm)} /> : <NotesPreview clip={clip} />}
      </span>
      <span data-edge="left" className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" />
      <span data-edge="right" className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" />
    </div>
  )
})

const Header = memo(function Header({ track, selected }: { track: Track; selected: boolean }) {
  const armed = useStore((s) => s.armed.includes(track.id))
  const ref = useRef<HTMLDivElement>(null)
  // Une piste ajoutée sous le bord vient à l'écran.
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return (
    <div ref={ref}
      role="option" aria-selected={selected} tabIndex={0} onPointerDown={() => selectTrack(track.id)} onFocus={() => selectTrack(track.id)} onContextMenu={(e) => trackMenu(e, track)}
      className={`relative flex items-center gap-2.5 border-b border-separator pr-2.5 pl-3.5 outline-offset-[-3px] ${selected ? 'bg-fill' : ''}`} style={{ height: LANE }}
    >
      <span aria-hidden className="absolute inset-y-2.5 left-1 w-1 rounded-full" style={{ background: `var(--${track.color})` }} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className={`truncate ${selected ? 'font-semibold' : 'font-medium'}`}>{track.name}</span>
        <LevelMeter slots={[track.id]} horizontal />
      </div>
      {track.input && <StateButton on={armed} onToggle={() => set((s) => ({ armed: armed ? s.armed.filter((t) => t !== track.id) : [...s.armed, track.id] }))} label={`Armer ${track.name} pour l’enregistrement`} color="var(--red)">R</StateButton>}
      <StateButton on={track.mute} onToggle={() => editTrack(track.id, (t) => void (t.mute = !t.mute))} label={`Couper ${track.name}`} color="var(--orange)">M</StateButton>
      <StateButton on={track.solo} onToggle={() => editTrack(track.id, (t) => void (t.solo = !t.solo))} label={`Écouter seulement ${track.name}`} color="var(--yellow)">S</StateButton>
    </div>
  )
})

/** Un bus n'a pas de clips : il ne vient sous les pistes que pour ses courbes. */
const BusHeader = memo(function BusHeader({ bus, selected }: { bus: Bus; selected: boolean }) {
  const choose = () => set({ bus: bus.id })
  return (
    <div role="option" aria-selected={selected} tabIndex={0} onPointerDown={choose} onFocus={choose} onContextMenu={(e) => busMenu(e, bus)} className={`relative flex items-center gap-2.5 border-b border-separator pr-2.5 pl-3.5 outline-offset-[-3px] ${selected ? 'bg-fill' : ''}`} style={{ height: LANE }}>
      <span aria-hidden className="absolute inset-y-2.5 left-1 w-1 rounded-full" style={{ background: `var(--${bus.color})` }} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex items-baseline gap-1.5"><span className={`truncate ${selected ? 'font-semibold' : 'font-medium'}`}>{bus.name}</span><span className="text-sub text-label-2">Bus</span></span>
        <LevelMeter slots={[MAX_TRACKS + bus.id]} horizontal />
      </div>
      <StateButton on={bus.mute} onToggle={() => editBus(bus.id, (b) => void (b.mute = !b.mute))} label={`Couper ${bus.name}`} color="var(--orange)">M</StateButton>
    </div>
  )
})

/** La prise en train de se faire, tracée sous la tête de lecture. */
function Rolling({ zoom }: { zoom: number }) {
  const on = useStore((s) => s.recording && !s.count)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!on) return
    const from = clock.beat
    return onFrame((beat) => {
      if (ref.current) Object.assign(ref.current.style, { left: `${from * zoom}px`, width: `${Math.max(0, beat - from) * zoom}px` })
    })
  }, [on, zoom])
  return on ? <div ref={ref} aria-hidden className="pointer-events-none absolute inset-y-0 bg-[color-mix(in_srgb,var(--red)_18%,transparent)]" /> : null
}

type Gesture = { mode: 'move' | 'left' | 'right' | 'stretch'; x: number; y: number; moved: boolean; key: string; originals: { clip: Clip; track: number }[]; toggle?: string }
let gestures = 0

export function Arrangement({ left, right, bottom }: { left: number; right: number; bottom: number }) {
  const tracks = useStore((s) => s.project.tracks)
  const looping = useStore((s) => s.project.looping)
  const loopStart = useStore((s) => s.project.loopStart)
  const loopEnd = useStore((s) => s.project.loopEnd)
  const zoom = useStore((s) => s.zoom)
  const chosen = useStore((s) => s.clips)
  const current = useStore((s) => s.track)
  const scroller = useRef<HTMLDivElement>(null)
  const lanes = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const only = useStore((s) => (s.only ? s.open : null))
  const curve = useStore((s) => s.curve)
  const buses = useStore((s) => (s.curve && s.project.buses) || NO_BUS)
  const bus = useStore((s) => s.bus)
  const markers = useStore((s) => s.project.markers)
  /** Clic droit : sans bouger, un menu ; en glissant, une gomme. */
  const erasing = useRef<{ x: number; y: number; on: boolean } | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [drop, setDrop] = useState<{ beat: number; row: number } | null>(null)

  const beats = Math.max(projectEnd({ tracks } as never) + 32, 128)
  const step = gridFor(zoom)
  const x0 = left + HEADER
  const beatAt = (clientX: number) => (clientX - lanes.current!.getBoundingClientRect().left) / zoom

  // La tête de lecture vit hors de React ; la page suit quand elle sort de la vue.
  useEffect(() => {
    let last = -1
    return onFrame((beat) => {
      if (head.current) head.current.style.transform = `translateX(${beat * zoom}px)`
      const s = scroller.current
      if (clock.playing && s && beat !== last) {
        const x = beat * zoom - s.scrollLeft
        const width = s.clientWidth - x0 - right
        if (x > width || x < -4) s.scrollLeft = beat * zoom - 24
      }
      last = beat
    })
  }, [zoom, x0, right])

  // Ctrl + molette : grossir autour du pointeur.
  useEffect(() => {
    const s = scroller.current!
    const wheel = (e: WheelEvent) => {
      if (!ctrl(e)) return
      e.preventDefault()
      const from = get().zoom
      const to = clamp(from * Math.exp(-e.deltaY * 0.002), 3, 240)
      const at = e.clientX - s.getBoundingClientRect().left - x0
      const beat = (s.scrollLeft + at) / from
      set({ zoom: to })
      requestAnimationFrame(() => (s.scrollLeft = beat * to - at))
    }
    s.addEventListener('wheel', wheel, { passive: false })
    return () => s.removeEventListener('wheel', wheel)
  }, [x0])

  // Tout le morceau dans la largeur visible.
  useEffect(() => {
    const fit = () => {
      const s = scroller.current!
      const end = Math.max(16, projectEnd(get().project))
      set({ zoom: clamp((s.clientWidth - x0 - right - 24) / end, 3, 240) })
      requestAnimationFrame(() => (s.scrollLeft = 0))
    }
    window.addEventListener('gwerr:fit', fit)
    return () => window.removeEventListener('gwerr:fit', fit)
  }, [x0, right])

  const erase = (e: { clientX: number; clientY: number }) => {
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-clip]')?.dataset.clip
    if (!id) return
    edit((p) => p.tracks.forEach((t) => { const i = t.clips.findIndex((c) => c.id === id); if (i >= 0) t.clips.splice(i, 1) }), 'erase')
    set((s) => ({ clips: s.clips.filter((c) => c !== id), open: s.open === id ? null : s.open }))
  }
  const local = (e: PointerEvent) => { const r = lanes.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const laneDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      erasing.current = { x: e.clientX, y: e.clientY, on: false }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    const id = target.closest<HTMLElement>('[data-clip]')?.dataset.clip
    const row = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / LANE)
    const lane = tracks[row]
    if (lane) selectTrack(lane.id)
    // Ctrl sur le bord droit d'un son l'étire au lieu d'ajouter le clip au choix.
    const pulled = lane?.clips.find((c) => c.id === id)
    const stretch = ctrl(e) && target.dataset.edge === 'right' && !!pulled?.sample
    const add = !stretch && (e.shiftKey || ctrl(e))
    if (!id) {
      if (!add) set({ clips: [] })
      const { x, y } = local(e)
      e.currentTarget.setPointerCapture(e.pointerId)
      return setBox({ x, y, x2: x, y2: y })
    }
    // Avec Maj, un clip déjà choisi n'est retiré qu'au relâchement : on peut aussi le glisser en copie.
    const has = chosen.includes(id)
    const clips = has ? chosen : add ? [...chosen, id] : [id]
    set({ clips, open: id })
    const edge = target.dataset.edge as 'left' | 'right' | undefined
    const originals = tracks.flatMap((t) => t.clips.filter((c) => clips.includes(c.id)).map((clip) => ({ clip, track: t.id })))
    gesture.current = { mode: stretch ? 'stretch' : (edge ?? 'move'), x: e.clientX, y: e.clientY, moved: false, key: `drag${++gestures}`, originals, toggle: has && add ? id : undefined }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const laneMove = (e: PointerEvent<HTMLDivElement>) => {
    const rub = erasing.current
    if (rub) {
      if (!rub.on && Math.hypot(e.clientX - rub.x, e.clientY - rub.y) < 4) return
      if (!rub.on) erase({ clientX: rub.x, clientY: rub.y })
      rub.on = true
      return erase(e)
    }
    if (box) { const { x, y } = local(e); return setBox({ ...box, x2: x, y2: y }) }
    const g = gesture.current
    if (!g || (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4)) return
    if (!g.moved && e.shiftKey && g.mode === 'move') {
      // La copie part sous le pointeur, l'original reste.
      const copies = g.originals.map((o) => ({ track: o.track, clip: { ...o.clip, id: uid(), notes: o.clip.notes.map((n) => ({ ...n, id: uid() })) } }))
      edit((p) => copies.forEach((c) => p.tracks.find((t) => t.id === c.track)?.clips.push(c.clip)), g.key)
      g.originals = copies
      set({ clips: copies.map((c) => c.clip.id), open: copies[0].clip.id })
    }
    g.moved = true
    const grid = e.altKey ? 0.01 : step
    const by = (e.clientX - g.x) / zoom
    const rows = Math.round((e.clientY - g.y) / LANE)
    const first = Math.min(...g.originals.map((o) => o.clip.start))
    const shift = g.mode === 'move' ? Math.max(-first, snapTo(first + by, grid) - first) : 0
    edit((p) => {
      for (const { clip: o, track: home } of g.originals) {
        const from = p.tracks.find((t) => t.clips.some((c) => c.id === o.id))
        const c = from?.clips.find((c) => c.id === o.id)
        if (!from || !c) continue
        if (g.mode === 'right') c.length = clamp(snapTo(clipEnd(o) + by, grid) - o.start, Math.min(grid, o.length), limitOf(o, p.bpm) - o.offset)
        else if (g.mode === 'stretch') { if (o.sample) stretchClip(c, o, (readTempo(o, p.bpm) * Math.max(grid, snapTo(clipEnd(o) + by, grid) - o.start)) / o.length, p.bpm) }
        else if (g.mode === 'left') {
          // Le début bouge, le contenu reste à sa place.
          const d = clamp(snapTo(o.start + by, grid) - o.start, Math.max(-o.start, o.pattern ? -Infinity : -o.offset), o.length - Math.min(grid, o.length))
          c.start = o.start + d
          c.length = o.length - d
          c.offset = o.pattern ? (((o.offset + d) % o.pattern) + o.pattern) % o.pattern : o.offset + d
        } else {
          c.start = o.start + shift
          const goal = p.tracks[clamp(p.tracks.findIndex((t) => t.id === home) + rows, 0, p.tracks.length - 1)]
          if (goal.id !== from.id && playedAs(goal) === playedAs(from)) {
            goal.clips.push({ ...c })
            from.clips.splice(from.clips.indexOf(c), 1)
          }
        }
      }
    }, g.key)
  }
  const laneUp = () => {
    if (erasing.current) rubbed.current = erasing.current.on
    erasing.current = null
    endGesture()
    if (box) {
      const b = ordered(box)
      setBox(null)
      if (b.right - b.left > 3 || b.bottom - b.top > 3) {
        const hit = tracks.flatMap((t, row) => (row * LANE < b.bottom && (row + 1) * LANE > b.top ? t.clips.filter((c) => c.start * zoom < b.right && clipEnd(c) * zoom > b.left).map((c) => c.id) : []))
        set((s) => ({ clips: [...new Set([...s.clips, ...hit])] }))
      }
      return
    }
    const g = gesture.current
    gesture.current = null
    if (g?.toggle && !g.moved) set({ clips: chosen.filter((c) => c !== g.toggle) })
    if (g?.moved && g.originals.length === 1) {
      const owner = get().project.tracks.find((t) => t.clips.some((c) => c.id === g.originals[0].clip.id))
      if (owner) set({ track: owner.id })
    }
  }
  const rubbed = useRef(false)
  const laneContext = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault()
    // Windows ouvre le menu au relâchement : après un coup de gomme, il n'a rien à faire là.
    if (rubbed.current) return void (rubbed.current = false)
    const beat = Math.max(0, beatAt(e.clientX))
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-clip]')?.dataset.clip
    if (id) clipMenu(e, id, snapTo(beat, step))
    else laneMenu(e, tracks[Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / LANE)], snapTo(beat, step))
  }
  const laneDouble = (e: React.MouseEvent<HTMLDivElement>) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-clip]')?.dataset.clip
    if (id) return openClip(id)
    const lane = tracks[Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / LANE)]
    if (lane && lane.instrument.kind !== 'audio') addClip(lane, Math.floor(beatAt(e.clientX) / 4) * 4)
  }

  const dropAt = (e: DragEvent) => ({ beat: Math.max(0, Math.floor(beatAt(e.clientX) / Math.max(1, step)) * Math.max(1, step)), row: Math.floor((e.clientY - lanes.current!.getBoundingClientRect().top) / LANE) })
  const dragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.some((t) => t === DRAG.sound || t === DRAG.preset || t === DRAG.plugin || t === 'Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setDrop(dropAt(e))
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrop(null)
    const { beat, row } = dropAt(e)
    // Des fichiers venus du bureau : ils se posent là où on les lâche.
    if (e.dataTransfer.files.length) return void dropFiles([...e.dataTransfer.files], beat)
    const preset = presetOf(e.dataTransfer.getData(DRAG.preset))
    if (preset) return void addPreset(preset)
    const plugin = useRack.getState().shelf?.plugins.find((p) => p.class === e.dataTransfer.getData(DRAG.plugin))
    if (plugin) {
      // Un effet lâché sur une piste s'y ajoute ; ailleurs, il va à la piste choisie.
      if (tracks[row]) selectTrack(tracks[row].id)
      return void placePlugin(plugin)
    }
    const sound = get().sounds[e.dataTransfer.getData(DRAG.sound)]
    if (!sound) return
    const lane = tracks[row]
    if (lane?.instrument.kind !== 'audio') return void addSound(sound, beat)
    const clip = soundClip(sound, beat, get().project.bpm)
    editTrack(lane.id, (t) => void t.clips.push(clip))
    set({ clips: [clip.id], open: clip.id, track: lane.id })
  }

  // La règle : en haut on trace la boucle, en bas on place la tête de lecture.
  const ruler = useRef<{ loop: boolean; from: number } | null>(null)
  const rulerMove = (e: PointerEvent, down = false) => {
    const r = ruler.current
    if (!r) return
    const beat = Math.max(0, beatAt(e.clientX))
    if (!r.loop) return engine.seek(e.altKey ? beat : snapTo(beat, step))
    const a = snapTo(r.from, step)
    const b = snapTo(beat, step)
    if (down || a === b) return
    edit((p) => { p.looping = true; p.loopStart = Math.min(a, b); p.loopEnd = Math.max(a, b) }, 'loop')
  }
  const bars = Array.from({ length: Math.ceil(beats / BEATS_PER_BAR) }, (_, i) => i)
  const every = zoom * 4 < 22 ? 8 : zoom * 4 < 46 ? 4 : zoom * 4 < 90 ? 2 : 1
  const line = (size: number, color: string) => `linear-gradient(to right, ${color} 1px, transparent 1px) 0 0 / ${size}px 100%`

  return (
    <div className="absolute inset-0 bg-canvas" style={{ bottom }}>
      <div ref={scroller} onPointerDownCapture={panWithWheel} className="scroll absolute inset-0 overflow-auto" style={{ '--bar-start': `${x0 + 4}px`, '--bar-end': `${right + 4}px`, '--bar-top': `${TOOLBAR + RULER}px` } as CSSProperties} onDragOver={dragOver} onDragLeave={() => setDrop(null)} onDrop={onDrop}>
        <div className="relative flex min-h-full" onContextMenu={tracksMenu} style={{ width: x0 + beats * zoom + right, paddingTop: TOOLBAR + RULER }}>
          <div className="sticky z-10 shrink-0" style={{ left, width: HEADER, marginLeft: left, height: 'max-content' }}>
            {/* Le coin : la règle qui défile passe dessous. */}
            <div className="sticky z-10 flex items-center bg-canvas" style={{ top: TOOLBAR, height: RULER, marginTop: -RULER, marginLeft: -left, width: x0, paddingLeft: left + 6 }}><LaneMenu /></div>
            <div role="listbox" aria-label="Pistes" className="overflow-hidden rounded-l-xl bg-[var(--material)] backdrop-blur-2xl">
              {tracks.map((t) => <Header key={t.id} track={t} selected={t.id === current && bus === null} />)}
              {buses.map((b) => <BusHeader key={b.id} bus={b} selected={b.id === bus} />)}
            </div>
            {tracks.length === 0 && <p className="p-4 text-label-2">Ajoute un instrument depuis la bibliothèque, ou dépose un son ici.</p>}
          </div>
          <div
            ref={lanes} className="relative" style={{ width: beats * zoom, minHeight: (tracks.length + buses.length) * LANE }}
            onPointerDown={laneDown} onPointerMove={laneMove} onPointerUp={laneUp} onPointerCancel={laneUp} onDoubleClick={laneDouble} onContextMenu={laneContext}
          >
            {tracks.map((t) => (
              <div key={t.id} className={`relative border-b border-separator ${t.mute || (only && !t.clips.some((c) => c.id === only)) ? 'opacity-45' : ''}`} style={{ height: LANE, background: `${line(BEATS_PER_BAR * zoom, 'var(--grid-strong)')}, ${zoom > 14 ? `${line(zoom, 'var(--grid)')}, ` : ''}${t.id === current ? 'var(--lane)' : 'transparent'}` }}>
                <div className={curve ? 'pointer-events-none absolute inset-0 opacity-30 saturate-50' : 'contents'}>{t.clips.map((c) => <ClipView key={c.id} clip={c} color={t.color} zoom={zoom} selected={!curve && chosen.includes(c.id)} />)}</div>
                {curve && <CurveLane track={t} param={curve} zoom={zoom} step={step} beats={beats} />}
              </div>
            ))}
            {curve && buses.map((b) => <div key={`bus${b.id}`} className={`relative border-b border-separator ${b.mute ? 'opacity-45' : ''}`} style={{ height: LANE, background: `${line(BEATS_PER_BAR * zoom, 'var(--grid-strong)')}, ${b.id === bus ? 'var(--lane)' : 'transparent'}` }}><CurveLane track={b} param={curve} zoom={zoom} step={step} beats={beats} /></div>)}
            {looping && <div aria-hidden className="pointer-events-none absolute inset-y-0 border-x border-accent/50 bg-accent/[0.05]" style={{ left: loopStart * zoom, width: (loopEnd - loopStart) * zoom }} />}
            <Rolling zoom={zoom} />
            {box && (({ left, top, right, bottom }) => <div aria-hidden className="pointer-events-none absolute rounded-md border border-accent bg-accent/15" style={{ left, top, width: right - left, height: bottom - top }} />)(ordered(box))}
            {drop && <div aria-hidden className="pointer-events-none absolute w-0.5 rounded bg-accent" style={{ left: drop.beat * zoom, top: Math.min(drop.row, tracks.length) * LANE, height: LANE }} />}
          </div>
          {/* La règle et la tête passent au-dessus des pistes, sous la barre d'outils. */}
          <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: x0 }}>
            <div
              aria-label="Règle" className="pointer-events-auto sticky z-[5] touch-none overflow-hidden border-b border-separator" style={{ top: TOOLBAR, height: RULER, marginTop: 0, background: 'color-mix(in srgb, var(--canvas) 86%, transparent)', backdropFilter: 'blur(14px)' }}
              onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); ruler.current = { loop: e.clientY - e.currentTarget.getBoundingClientRect().top < 11, from: beatAt(e.clientX) }; rulerMove(e, true) }}
              onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) addMarker(Math.max(0, snapTo(beatAt(e.clientX), step))) }}
              onContextMenu={(e) => rulerMenu(e, Math.max(0, snapTo(beatAt(e.clientX), step)))}
              onPointerMove={(e) => rulerMove(e)} onPointerUp={() => (ruler.current = null)} onPointerCancel={() => (ruler.current = null)}
            >
              <div title="Glisser ici pour tracer la boucle" onDoubleClick={(e) => e.stopPropagation()} className="absolute inset-x-0 top-0 h-[11px] cursor-col-resize hover:bg-fill" />
              <div aria-hidden className={`pointer-events-none absolute top-[3px] h-1.5 rounded-full ${looping ? 'bg-accent' : 'bg-fill-strong'}`} style={{ left: loopStart * zoom, width: (loopEnd - loopStart) * zoom }} />
              {bars.filter((b) => b % every === 0).map((b) => <span key={b} className="pointer-events-none absolute bottom-0 h-4 border-l border-[var(--grid-strong)] pl-1.5 text-sub text-label-2 tabular-nums" style={{ left: b * BEATS_PER_BAR * zoom }}>{b + 1}</span>)}
              {markers?.map((m) => (
                <button
                  key={m.id} type="button" aria-label={`Repère ${m.name}`} title={`${m.name}. Double-clic : renommer.`} style={{ left: m.beat * zoom }}
                  onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => markerMenu(e, m.id)} onClick={() => engine.seek(m.beat)} onDoubleClick={() => set({ renaming: m.id })} onKeyDown={(e) => { if (e.key === 'Delete') { e.preventDefault(); removeMarker(m.id) } }}
                  className="absolute bottom-0 z-[1] h-[17px] max-w-32 truncate rounded-tr-md rounded-br-md bg-label px-1.5 text-sub leading-[17px] font-semibold text-canvas"
                >{m.name}</button>
              ))}
            </div>
            <div ref={head} aria-hidden className="absolute bottom-0 left-0 z-[6] w-0" style={{ top: TOOLBAR }}>
              <span className="sticky block h-0" style={{ top: TOOLBAR + 14 }}><svg width="12" height="13" viewBox="0 0 12 13" className="absolute -left-1.5 fill-[var(--label)]"><path d="M2 0h8a2 2 0 0 1 2 2v4.6a2 2 0 0 1-.6 1.4L6 13 .6 8A2 2 0 0 1 0 6.6V2a2 2 0 0 1 2-2Z" /></svg></span>
              <span className="absolute top-7 bottom-0 -left-px w-0.5 bg-label" />
            </div>
          </div>
        </div>
      </div>
      {/* Bord de défilement : ce qui passe sous la barre d'outils s'efface (HIG, Scroll views). */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[8]" style={{ height: TOOLBAR, background: 'linear-gradient(var(--canvas) 8%, color-mix(in srgb, var(--canvas) 72%, transparent) 62%, transparent)' }} />
    </div>
  )
}
