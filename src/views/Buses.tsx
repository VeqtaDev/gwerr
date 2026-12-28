/** Les bus : où sort une piste, et la tranche où plusieurs se retrouvent. */
import { ArrowDown01Icon, Cancel01Icon, Delete02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu'
import { VolumeSlider } from '@/components/gwerr/VolumeSlider'
import { Knob } from '@/components/gwerr/Knob'
import { Section } from '@/components/gwerr/bits'
import { deleteBus, newBus } from '@/project/actions'
import { isBus, paramOf, type Channel } from '@/project/automation'
import { editBus, editTrack, route, selectTrack, set, useStore } from '@/project/store'
import { COLOR_LABELS, COLORS, formatDb, formatPan, formatPercent, gainToTravel, signed, travelToGain, type Bus, type Param, type Track } from '@/project/types'
import { busMenu } from './menus'
import { EffectsSection } from './Plugins'
import { showCurve } from './Toolbar'

const DIRECT = 'direct'
const NONE: Bus[] = []
const db = (v: number) => `${signed(v, 1)} dB`

/** Le menu qui choisit où sort une piste. */
export function OutputMenu({ track, compact = false }: { track: Track; /** Sous une tranche du mixage : toute la place va au nom. */ compact?: boolean }) {
  const buses = useStore((s) => s.project.buses ?? NONE)
  const now = buses.find((b) => b.id === track.output)
  return (
    <GlassMenu>
      <GlassMenuTrigger asChild>
        <button type="button" title={`Où sort ${track.name}`} className={`flex min-w-0 items-center rounded-full bg-fill text-sub font-medium hover:bg-fill-strong ${compact ? '-my-0.5 h-5 max-w-full gap-1 px-2' : 'h-6 gap-1.5 px-2.5'}`}>
          {now && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--${now.color})` }} />}
          <span className="truncate">{now?.name ?? 'Sortie'}</span>
          {!compact && <HugeiconsIcon icon={ArrowDown01Icon} size={11} strokeWidth={2.4} className="shrink-0" />}
        </button>
      </GlassMenuTrigger>
      <GlassMenuContent className="min-w-52">
        <GlassMenuRadioGroup value={now ? String(now.id) : DIRECT} onValueChange={(v: unknown) => editTrack(track.id, (t) => route(t, v === DIRECT ? undefined : Number(v)))}>
          <GlassMenuRadioItem value={DIRECT}>Sortie générale</GlassMenuRadioItem>
          {buses.map((b) => <GlassMenuRadioItem key={b.id} value={String(b.id)}>{b.name}</GlassMenuRadioItem>)}
        </GlassMenuRadioGroup>
        <GlassMenuSeparator />
        <GlassMenuItem onSelect={() => newBus(track.id)}>Nouveau bus</GlassMenuItem>
      </GlassMenuContent>
    </GlassMenu>
  )
}

/** Dans l'inspecteur d'une piste : sa sortie, et ce qu'elle envoie en plus aux autres bus. */
export function OutputSection({ track }: { track: Track }) {
  const buses = useStore((s) => s.project.buses ?? NONE)
  const others = buses.filter((b) => b.id !== track.output)
  const send = (bus: number) => (amount: number) =>
    editTrack(track.id, (t) => {
      const rest = (t.sends ?? []).filter((s) => s.bus !== bus)
      t.sends = amount > 0.001 ? [...rest, { bus, amount }] : rest
    }, `send${bus}`)
  return (
    <Section title="Sortie">
      <div className="flex items-center justify-between gap-3">
        <span className="text-label-2">Passe par</span>
        <OutputMenu track={track} />
      </div>
      {others.length > 0 && (
        <>
          <span className="text-label-2">Envoyer aussi vers</span>
          <div className="grid grid-cols-3 gap-y-3">
            {others.map((b) => <Knob key={b.id} label={b.name} min={0} max={1} reset={0} value={track.sends?.find((s) => s.bus === b.id)?.amount ?? 0} format={formatPercent} onChange={send(b.id)} />)}
          </div>
        </>
      )}
    </Section>
  )
}

/** Un réglage qui suit une courbe ne répond plus à la main : on le dit, et on y mène. */
export function Driven({ channel }: { channel: Channel }) {
  const clear = (param: Param) => (c: Channel) => void (c.automation = c.automation?.filter((l) => l.param !== param))
  if (!channel.automation?.length) return null
  return (
    <ul className="flex flex-col gap-1">
      {channel.automation.map(({ param }) => (
        <li key={param} className="flex h-8 items-center gap-1 rounded-lg bg-fill pr-1 pl-2.5">
          <span className="min-w-0 flex-1 truncate">Courbe : {paramOf(param).label}</span>
          <button type="button" onClick={() => showCurve(param)} className="rounded-full px-2 py-0.5 font-medium text-accent hover:bg-fill-strong">Voir</button>
          <button type="button" aria-label={`Effacer la courbe de ${paramOf(param).label.toLowerCase()}`} title="Effacer la courbe" onClick={() => (isBus(channel) ? editBus(channel.id, clear(param)) : editTrack(channel.id, clear(param)))} className="grid size-6 place-items-center rounded-full text-label-2 hover:bg-fill-strong hover:text-label"><HugeiconsIcon icon={Delete02Icon} size={13} strokeWidth={1.8} /></button>
        </li>
      ))}
    </ul>
  )
}

/** L'inspecteur quand un bus est choisi dans le mixage. */
export function BusInspector({ bus }: { bus: Bus }) {
  const tracks = useStore((s) => s.project.tracks)
  const inside = tracks.filter((t) => t.output === bus.id)
  const sent = tracks.filter((t) => t.sends?.some((s) => s.bus === bus.id))
  const mix = (key: 'pan' | 'reverb' | 'delay' | 'eqLow' | 'eqMid' | 'eqHigh' | 'drive' | 'squeeze') => (v: number) => editBus(bus.id, (b) => void (b[key] = v), key)
  return (
    <div key={bus.id} onContextMenu={(e) => busMenu(e, bus)} className="scroll h-full overflow-x-hidden overflow-y-auto">
      <header className="flex flex-col gap-3 px-4 pt-4 pb-4">
        <div className="flex items-center gap-1">
          <input
            aria-label="Nom du bus" value={bus.name} maxLength={40} spellCheck={false}
            onChange={(e) => editBus(bus.id, (b) => void (b.name = e.target.value), 'name')}
            onBlur={() => { if (!bus.name.trim()) editBus(bus.id, (b) => void (b.name = 'Bus'), 'name') }}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }}
            className="-ml-1.5 min-w-0 flex-1 rounded-lg px-1.5 py-1 text-title font-semibold outline-none hover:bg-fill focus:bg-fill"
          />
          <button type="button" onClick={() => deleteBus(bus.id)} aria-label={`Supprimer ${bus.name}`} title="Supprimer le bus" className="grid size-8 place-items-center rounded-full text-label-2 hover:bg-fill hover:text-label"><HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.8} /></button>
        </div>
        <div role="radiogroup" aria-label="Couleur du bus" className="flex justify-between">
          {COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={bus.color === c} aria-label={COLOR_LABELS[c]} title={COLOR_LABELS[c]} onClick={() => editBus(bus.id, (b) => void (b.color = c))} className="grid size-5 place-items-center rounded-full" style={{ background: `var(--${c})` }}>
              {bus.color === c && <span className="size-2 rounded-full bg-white shadow-[0_0_2px_rgb(0_0_0/0.4)]" />}
            </button>
          ))}
        </div>
      </header>
      <Section title="Pistes">
        {inside.length + sent.length === 0 && <p className="text-label-2">Aucune piste ne passe ici. Choisis ce bus dans la sortie d’une piste.</p>}
        {[...inside.map((t) => ({ t, how: 'tout' })), ...sent.map((t) => ({ t, how: formatPercent(t.sends!.find((s) => s.bus === bus.id)!.amount) }))].map(({ t, how }) => (
          <button key={`${t.id}${how}`} type="button" title={`Voir ${t.name}`} onClick={() => { selectTrack(t.id); set({ bus: null }) }} className="-mx-1.5 flex items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-fill">
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--${t.color})` }} />
            <span className="min-w-0 flex-1 truncate">{t.name}</span>
            <span className="text-label-2 tabular-nums">{how}</span>
          </button>
        ))}
      </Section>
      <Section title="Mixage">
        <div className="relative">
          <div className="-mx-1"><VolumeSlider label="Volume" gain={bus.volume} onChange={(v) => editBus(bus.id, (b) => void (b.volume = v), 'volume')} onCurve={() => showCurve('volume')} /></div>
          <span className="absolute top-0 right-0 text-label-2 tabular-nums">{formatDb(bus.volume)}</span>
        </div>
        <div className="flex justify-around">
          <Knob label="Balance" min={-1} max={1} reset={0} origin={0} value={bus.pan} format={formatPan} onChange={mix('pan')} onCurve={() => showCurve('pan')} />
          <Knob label="Réverb" min={0} max={1} reset={0} value={bus.reverb} format={formatPercent} onChange={mix('reverb')} onCurve={() => showCurve('reverb')} />
          <Knob label="Écho" min={0} max={1} reset={0} value={bus.delay} format={formatPercent} onChange={mix('delay')} onCurve={() => showCurve('delay')} />
        </div>
        <Driven channel={bus} />
      </Section>
      <Section title="Effets">
        <div className="flex justify-around">
          <Knob label="Saturation" min={0} max={1} reset={0} value={bus.drive} format={formatPercent} onChange={mix('drive')} onCurve={() => showCurve('drive')} />
          <Knob label="Compress." min={0} max={1} reset={0} value={bus.squeeze} format={formatPercent} onChange={mix('squeeze')} onCurve={() => showCurve('squeeze')} />
        </div>
      </Section>
      <EffectsSection channel={bus} />
      <Section title="Égaliseur">
        <div className="flex justify-around">
          <Knob label="Grave" min={-15} max={15} reset={0} origin={0} value={bus.eqLow} format={db} onChange={mix('eqLow')} />
          <Knob label="Médium" min={-15} max={15} reset={0} origin={0} value={bus.eqMid} format={db} onChange={mix('eqMid')} />
          <Knob label="Aigu" min={-15} max={15} reset={0} origin={0} value={bus.eqHigh} format={db} onChange={mix('eqHigh')} />
        </div>
      </Section>
    </div>
  )
}
