import { memo, useEffect, useRef } from 'react'
import { Fader } from '@/components/gwerr/Fader'
import { Knob } from '@/components/gwerr/Knob'
import { StateButton } from '@/components/gwerr/bits'
import { newBus } from '@/project/actions'
import { edit, editBus, editTrack, selectTrack, set, useStore } from '@/project/store'
import { laneOf } from '@/project/automation'
import { formatDb, formatPan, MAX_TRACKS, type Bus, type Track } from '@/project/types'
import { OutputMenu } from './Buses'
import { busMenu, mixerMenu, trackMenu } from './menus'
import { showCurve } from './Toolbar'

const Strip = memo(function Strip({ track, height, selected, wired }: { track: Track; height: number; selected: boolean; wired: boolean }) {
  return (
    <div role="group" aria-label={track.name} onContextMenu={(e) => trackMenu(e, track)} onPointerDown={() => selectTrack(track.id)} className={`flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-2xl px-2 pt-2 pb-2.5 ${selected ? 'bg-fill' : ''}`}>
      <Knob label="Balance" size={38} min={-1} max={1} reset={0} origin={0} value={track.pan} format={formatPan} onChange={(v) => editTrack(track.id, (t) => void (t.pan = v), 'pan')} />
      <Fader label={`Volume de ${track.name}`} value={track.volume} height={height} slots={[track.id]} onChange={(v) => editTrack(track.id, (t) => void (t.volume = v), 'volume')} onCurve={() => showCurve('volume')} />
      {laneOf(track, 'volume') ? <button type="button" title="Le volume suit sa courbe : la voir" onClick={() => showCurve('volume')} className="-my-0.5 rounded-full px-2 py-0.5 text-sub font-medium text-accent hover:bg-fill-strong">Courbe</button> : <span className="text-sub text-label-2 tabular-nums">{formatDb(track.volume)}</span>}
      <div className="flex gap-1.5">
        <StateButton on={track.mute} onToggle={() => editTrack(track.id, (t) => void (t.mute = !t.mute))} label={`Couper ${track.name}`} color="var(--orange)">M</StateButton>
        <StateButton on={track.solo} onToggle={() => editTrack(track.id, (t) => void (t.solo = !t.solo))} label={`Écouter seulement ${track.name}`} color="var(--yellow)">S</StateButton>
      </div>
      <span className="flex max-w-full items-center gap-1.5"><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--${track.color})` }} /><span className="truncate font-medium">{track.name}</span></span>
      {wired && <OutputMenu track={track} compact />}
    </div>
  )
})

/** Un bus se règle comme une piste ; il n'a pas de solo, celui de ses pistes suffit. */
const BusStrip = memo(function BusStrip({ bus, height, selected }: { bus: Bus; height: number; selected: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // Un bus tout juste créé hors de l'écran y vient.
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [selected])
  return (
    <div ref={ref} role="group" aria-label={bus.name} onContextMenu={(e) => busMenu(e, bus)} onPointerDown={() => set({ bus: bus.id })} className={`flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-2xl px-2 pt-2 pb-2.5 ${selected ? 'bg-fill' : ''}`}>
      <Knob label="Balance" size={38} min={-1} max={1} reset={0} origin={0} value={bus.pan} format={formatPan} onChange={(v) => editBus(bus.id, (b) => void (b.pan = v), 'pan')} />
      <Fader label={`Volume de ${bus.name}`} value={bus.volume} height={height} slots={[MAX_TRACKS + bus.id]} onChange={(v) => editBus(bus.id, (b) => void (b.volume = v), 'volume')} onCurve={() => showCurve('volume')} />
      {laneOf(bus, 'volume') ? <button type="button" title="Le volume suit sa courbe : la voir" onClick={() => showCurve('volume')} className="-my-0.5 rounded-full px-2 py-0.5 text-sub font-medium text-accent hover:bg-fill-strong">Courbe</button> : <span className="text-sub text-label-2 tabular-nums">{formatDb(bus.volume)}</span>}
      <StateButton on={bus.mute} onToggle={() => editBus(bus.id, (b) => void (b.mute = !b.mute))} label={`Couper ${bus.name}`} color="var(--orange)">M</StateButton>
      <button type="button" title={`Régler ${bus.name}`} onClick={() => set({ bus: bus.id, inspector: true })} className="flex max-w-full items-center gap-1.5 rounded-full px-1.5 hover:bg-fill-strong"><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--${bus.color})` }} /><span className="truncate font-medium">{bus.name}</span></button>
    </div>
  )
})

const NONE: Bus[] = []
/** Une tranche par piste, puis les bus ; la sortie toujours visible à droite. */
export function Mixer({ height }: { height: number }) {
  const tracks = useStore((s) => s.project.tracks)
  const master = useStore((s) => s.project.master)
  const buses = useStore((s) => s.project.buses ?? NONE)
  const current = useStore((s) => (s.bus === null ? s.track : null))
  const bus = useStore((s) => s.bus)
  const travel = Math.max(56, height - (buses.length ? 192 : 168))
  return (
    <div className="flex h-full">
      <div onContextMenu={mixerMenu} className="scroll flex min-w-0 flex-1 gap-1 overflow-x-auto overflow-y-hidden px-3">
        {tracks.map((t) => <Strip key={t.id} track={t} height={travel} selected={t.id === current} wired={buses.length > 0} />)}
        <span aria-hidden className="mx-1.5 my-3 w-px shrink-0 bg-separator" />
        {buses.map((b) => <BusStrip key={b.id} bus={b} height={travel} selected={b.id === bus} />)}
        <button type="button" title="Regrouper des pistes pour les régler ensemble" onClick={() => newBus()} className="mx-1.5 h-8 shrink-0 self-center rounded-full bg-fill px-3.5 font-medium text-accent hover:bg-fill-strong">Nouveau bus</button>
      </div>
      <div role="group" aria-label="Sortie" className="flex w-[104px] shrink-0 flex-col items-center justify-end gap-2 border-l border-separator px-2 pb-2.5">
        <Fader label="Volume général" value={master} height={travel} slots="master" onChange={(v) => edit((p) => void (p.master = v), 'master')} />
        <span className="text-sub text-label-2 tabular-nums">{formatDb(master)}</span>
        <span className="h-6" />
        <span className="font-semibold">Sortie</span>
      </div>
    </div>
  )
}
