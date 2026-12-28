import { Delete02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useState } from 'react'
import { GlassTabs } from '@/components/liquid-glass'
import { VolumeSlider } from '@/components/gwerr/VolumeSlider'
import { EnvelopeEditor, FilterEditor } from '@/components/gwerr/Curves'
import { Knob } from '@/components/gwerr/Knob'
import { Section, WAVE_LABELS, WaveIcon } from '@/components/gwerr/bits'
import { engine } from '@/lib/engine'
import { deleteTrack } from '@/project/actions'
import { editTrack, useStore } from '@/project/store'
import { COLOR_LABELS, COLORS, formatDb, formatPan, formatPercent, gainToTravel, signed, travelToGain, type Pad, type SynthParams, type Track, type Wave } from '@/project/types'
import { AmpSection, InputSection } from './AudioInput'
import { BusInspector, Driven, OutputSection } from './Buses'
import { padMenu, trackMenu } from './menus'
import { EffectsSection, InstrumentSection } from './Plugins'
import { showCurve } from './Toolbar'

const WAVES: Wave[] = ['sine', 'triangle', 'saw', 'square']
const waveOptions = WAVES.map((value) => ({ value, label: '', 'aria-label': WAVE_LABELS[value], icon: <WaveIcon wave={value} /> }))
const db = (v: number) => `${signed(v, 1)} dB`

function Identity({ track }: { track: Track }) {
  return (
    <header className="flex flex-col gap-3 px-4 pt-4 pb-4">
      <div className="flex items-center gap-1">
        <input
          aria-label="Nom de la piste" value={track.name} maxLength={40} spellCheck={false}
          onChange={(e) => editTrack(track.id, (t) => void (t.name = e.target.value), 'name')}
          onBlur={() => { if (!track.name.trim()) editTrack(track.id, (t) => void (t.name = 'Piste'), 'name') }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }}
          className="-ml-1.5 min-w-0 flex-1 rounded-lg px-1.5 py-1 text-title font-semibold outline-none hover:bg-fill focus:bg-fill"
        />
        <button type="button" onClick={() => deleteTrack(track.id)} aria-label={`Supprimer la piste ${track.name}`} title="Supprimer la piste" className="grid size-8 place-items-center rounded-full text-label-2 hover:bg-fill hover:text-label"><HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.8} /></button>
      </div>
      <div role="radiogroup" aria-label="Couleur de la piste" className="flex justify-between">
        {COLORS.map((c) => (
          <button
            key={c} type="button" role="radio" aria-checked={track.color === c} aria-label={COLOR_LABELS[c]} title={COLOR_LABELS[c]} onClick={() => editTrack(track.id, (t) => void (t.color = c))}
            className="grid size-5 place-items-center rounded-full" style={{ background: `var(--${c})` }}
          >
            {track.color === c && <span className="size-2 rounded-full bg-white shadow-[0_0_2px_rgb(0_0_0/0.4)]" />}
          </button>
        ))}
      </div>
    </header>
  )
}

function Synth({ track, params }: { track: Track; params: SynthParams }) {
  const change = (patch: Partial<SynthParams>, key: string) => editTrack(track.id, (t) => { if (t.instrument.kind === 'synth') Object.assign(t.instrument.params, patch) }, key)
  return (
    <>
      <Section title="Oscillateurs">
        {(['waveA', 'waveB'] as const).map((k) => (
          <div key={k} className="flex items-center justify-between">
            <span className="text-label-2">{k === 'waveA' ? 'Onde A' : 'Onde B'}</span>
            <GlassTabs size="sm" aria-label={k === 'waveA' ? 'Onde A' : 'Onde B'} options={waveOptions} value={params[k]} onValueChange={(w) => change({ [k]: w }, '')} />
          </div>
        ))}
        <div className="flex justify-around">
          <Knob label="Mélange" min={0} max={1} reset={0.5} origin={0.5} value={params.mix} format={(v) => (Math.abs(v - 0.5) < 0.005 ? 'A = B' : v < 0.5 ? `A ${Math.round((1 - v) * 100)} %` : `B ${Math.round(v * 100)} %`)} onChange={(mix) => change({ mix }, 'mix')} />
          <Knob label="Désaccord" min={0} max={50} reset={0} value={params.detune} format={(v) => `${Math.round(v)} cts`} onChange={(detune) => change({ detune }, 'detune')} />
          <Knob label="Octave B" min={-2} max={2} step={1} reset={0} origin={0} value={params.octave} format={(v) => signed(v)} onChange={(octave) => change({ octave }, 'octave')} />
        </div>
      </Section>
      <Section title="Filtre"><FilterEditor params={params} onChange={change} /></Section>
      <Section title="Enveloppe"><EnvelopeEditor params={params} onChange={change} /></Section>
    </>
  )
}

function Drums({ track, pads }: { track: Track; pads: Pad[] }) {
  const sounds = useStore((s) => s.sounds)
  const [at, setAt] = useState(0)
  const pad = pads[Math.min(at, pads.length - 1)]
  const change = (patch: Partial<Pad>, key: string) => editTrack(track.id, (t) => { if (t.instrument.kind === 'drums') Object.assign(t.instrument.pads[at], patch) }, `${key}${at}`)
  return (
    <Section title="Pads">
      <div className="grid grid-cols-3 gap-2">
        {pads.map((p, i) => (
          <button
            key={i} type="button" aria-pressed={i === at} onPointerDown={() => { setAt(i); engine.noteOn(track.id, i, 1) }} onKeyDown={(e) => { if (e.key === 'Enter') { setAt(i); engine.noteOn(track.id, i, 1) } }} onContextMenu={(e) => { setAt(i); padMenu(e, track, i) }}
            className="flex h-12 items-end rounded-xl p-2 text-left text-sub leading-tight font-medium transition-[scale,background] duration-150 active:scale-[0.96]"
            style={{ background: i === at ? `color-mix(in srgb, var(--${track.color}) 34%, var(--canvas))` : 'var(--fill)', boxShadow: i === at ? `inset 0 0 0 1.5px var(--${track.color})` : undefined }}
          >
            <span className="line-clamp-2">{sounds[p.sound]?.name ?? p.sound}</span>
          </button>
        ))}
      </div>
      {pad && (
        <div className="flex items-center justify-around pt-1">
          <Knob label="Niveau" min={0} max={1.5} reset={1} value={pad.gain} format={formatPercent} onChange={(gain) => change({ gain }, 'gain')} />
          <Knob label="Hauteur" min={-12} max={12} step={1} reset={0} origin={0} value={pad.tune} format={(v) => `${signed(v)} dt`} onChange={(tune) => change({ tune }, 'tune')} />
        </div>
      )}
    </Section>
  )
}

export function Inspector() {
  const track = useStore((s) => s.project.tracks.find((t) => t.id === s.track))
  const bus = useStore((s) => s.project.buses?.find((b) => b.id === s.bus))
  if (bus) return <aside aria-label="Inspecteur" className="material h-full overflow-hidden rounded-[22px]"><BusInspector bus={bus} /></aside>
  if (!track)
    return (
      <aside aria-label="Inspecteur" className="material grid h-full place-items-center rounded-[22px] p-8 text-center text-label-2">
        Choisis une piste pour régler son son.
      </aside>
    )
  const mix = (key: 'pan' | 'reverb' | 'delay' | 'eqLow' | 'eqMid' | 'eqHigh') => (v: number) => editTrack(track.id, (t) => void (t[key] = v), key)
  return (
    <aside aria-label="Inspecteur" className="material h-full overflow-hidden rounded-[22px]">
      {/* La clé remet les poignées en place d'un coup quand on change de piste. */}
      <div key={track.id} onContextMenu={(e) => trackMenu(e, track)} className="scroll h-full overflow-x-hidden overflow-y-auto">
        <Identity track={track} />
        <Section title="Mixage">
          {/* La lib aligne son libellé à 4 px du bord : la marge négative le remet sur la colonne. */}
          <div className="relative">
            <div className="-mx-1"><VolumeSlider label="Volume" gain={track.volume} onChange={(v) => editTrack(track.id, (t) => void (t.volume = v), 'volume')} onCurve={() => showCurve('volume')} /></div>
            <span className="absolute top-0 right-0 text-label-2 tabular-nums">{formatDb(track.volume)}</span>
          </div>
          <div className="flex justify-around">
            <Knob label="Balance" min={-1} max={1} reset={0} origin={0} value={track.pan} format={formatPan} onChange={mix('pan')} onCurve={() => showCurve('pan')} />
            <Knob label="Réverb" min={0} max={1} reset={0} value={track.reverb} format={formatPercent} onChange={mix('reverb')} onCurve={() => showCurve('reverb')} />
            <Knob label="Écho" min={0} max={1} reset={0} value={track.delay} format={formatPercent} onChange={mix('delay')} onCurve={() => showCurve('delay')} />
          </div>
          <Driven channel={track} />
        </Section>
        {track.instrument.kind === 'audio' && <><InputSection track={track} /><AmpSection track={track} /></>}
        {track.instrument.kind === 'synth' && <Synth track={track} params={track.instrument.params} />}
        {track.instrument.kind === 'drums' && <Drums track={track} pads={track.instrument.pads} />}
        {track.instrument.kind === 'plugin' && <InstrumentSection track={track} plug={track.instrument.plugin} />}
        <EffectsSection channel={track} />
        <Section title="Égaliseur">
          <div className="flex justify-around">
            <Knob label="Grave" min={-15} max={15} reset={0} origin={0} value={track.eqLow} format={db} onChange={mix('eqLow')} />
            <Knob label="Médium" min={-15} max={15} reset={0} origin={0} value={track.eqMid} format={db} onChange={mix('eqMid')} />
            <Knob label="Aigu" min={-15} max={15} reset={0} origin={0} value={track.eqHigh} format={db} onChange={mix('eqHigh')} />
          </div>
        </Section>
        <OutputSection track={track} />
      </div>
    </aside>
  )
}
