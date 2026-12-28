import { useState } from 'react'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { Knob } from '@/components/gwerr/Knob'
import { LevelMeter } from '@/components/gwerr/LevelMeter'
import { Tuner } from '@/components/gwerr/Tuner'
import { Section } from '@/components/gwerr/bits'
import { setInput } from '@/project/actions'
import { AMPS } from '@/project/presets'
import { editTrack, set, useStore } from '@/project/store'
import { formatPercent, signed, type Amp, type Track } from '@/project/types'

const CHANNELS = [{ value: '0', label: '1' }, { value: '1', label: '2' }, { value: '2', label: '1+2' }]
const tone = (v: number) => `${signed((v - 0.5) * 24, 1)} dB`

/** Ce qui entre dans une piste audio : la prise de la carte son, le retour, l'accordeur. */
export function InputSection({ track }: { track: Track }) {
  const source = useStore((s) => s.audio.input)
  const [tuning, setTuning] = useState(false)
  const input = track.input
  return (
    <Section title="Entrée">
      {!input ? (
        <GlassButton size="sm" className="self-start" onClick={() => setInput(track.id, 0)}>Brancher une guitare ou un micro</GlassButton>
      ) : (
        <>
          <button type="button" onClick={() => set({ settings: true })} className="-mx-1.5 flex items-center justify-between gap-3 rounded-lg px-1.5 py-1 text-left hover:bg-fill">
            <span className="text-label-2">Carte son</span>
            <span className="min-w-0 truncate font-medium">{source ?? 'Choisir…'}</span>
          </button>
          <div className="flex items-center justify-between">
            <span className="text-label-2">Prise</span>
            <GlassTabs size="sm" aria-label="Prise de la carte son" options={CHANNELS} value={String(input.channel)} onValueChange={(v) => setInput(track.id, Number(v) as 0 | 1 | 2)} />
          </div>
          <LevelMeter slots={input.channel === 2 ? [0, 1] : [input.channel]} from="input" horizontal />
          <div className="flex items-center justify-between">
            <span className="text-label-2">M’entendre jouer</span>
            <Switch size="sm" checked={input.monitor} onChange={(monitor) => editTrack(track.id, (t) => void (t.input && (t.input.monitor = monitor)))} label="" />
          </div>
          {input.monitor && <p className="text-sub text-label-2">Mets un casque : avec des enceintes, un micro peut siffler.</p>}
          <div className="flex items-center justify-between">
            <span className="text-label-2">Accordeur</span>
            <Switch size="sm" checked={tuning} onChange={setTuning} label="" />
          </div>
          {tuning && <Tuner />}
        </>
      )}
    </Section>
  )
}

export function AmpSection({ track }: { track: Track }) {
  const amp = track.amp
  const change = (key: Exclude<keyof Amp, 'cabinet'>) => (v: number) => editTrack(track.id, (t) => void (t.amp && (t.amp[key] = v)), `amp-${key}`)
  const same = AMPS.find((a) => amp && (Object.keys(a.amp) as (keyof Amp)[]).every((k) => a.amp[k] === amp[k]))
  return (
    <Section title="Ampli guitare">
      <div className="flex items-center justify-between">
        <span className="text-label-2">Allumé</span>
        <Switch size="sm" checked={!!amp} onChange={(on) => editTrack(track.id, (t) => void (t.amp = on ? { ...AMPS[1].amp } : undefined))} label="" />
      </div>
      {amp && (
        <>
          <GlassTabs size="sm" aria-label="Son d’ampli" className="self-center" options={AMPS.map((a) => ({ value: a.id, label: a.name }))} value={same?.id ?? null} onValueChange={(id) => editTrack(track.id, (t) => void (t.amp = { ...AMPS.find((a) => a.id === id)!.amp }))} />
          <div className="flex justify-around">
            <Knob label="Gain" min={0} max={1} reset={0.4} value={amp.drive} format={formatPercent} onChange={change('drive')} />
            <Knob label="Porte" min={0} max={1} reset={0.3} value={amp.gate} format={(v) => (v < 0.005 ? 'Ouverte' : formatPercent(v))} onChange={change('gate')} />
            <Knob label="Niveau" min={0} max={1} reset={0.7} value={amp.level} format={formatPercent} onChange={change('level')} />
          </div>
          <div className="flex justify-around">
            <Knob label="Graves" min={0} max={1} reset={0.5} origin={0.5} value={amp.bass} format={tone} onChange={change('bass')} />
            <Knob label="Médiums" min={0} max={1} reset={0.5} origin={0.5} value={amp.middle} format={tone} onChange={change('middle')} />
            <Knob label="Aigus" min={0} max={1} reset={0.5} origin={0.5} value={amp.treble} format={tone} onChange={change('treble')} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-label-2">Haut-parleur simulé</span>
            <Switch size="sm" checked={amp.cabinet} onChange={(on) => editTrack(track.id, (t) => void (t.amp && (t.amp.cabinet = on)))} label="" />
          </div>
        </>
      )}
    </Section>
  )
}
