import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, Delete02Icon, PlayIcon, StopIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useState } from 'react'
import { GlassTabs } from '@/components/liquid-glass'
import { VolumeSlider } from '@/components/gwerr/VolumeSlider'
import { EnvelopeEditor, FilterEditor } from '@/components/gwerr/Curves'
import { Knob } from '@/components/gwerr/Knob'
import { Section, WAVE_LABELS, WaveIcon } from '@/components/gwerr/bits'
import { engine } from '@/lib/engine'
import { deleteTrack } from '@/project/actions'
import { nameOf, neighbours, originOf, useFonts } from '@/project/fonts'
import { fits, give, listen, stopListening, useListen } from '@/project/listen'
import { trackFrom } from '@/project/presets'
import { editTrack, get, useStore } from '@/project/store'
import { COLOR_LABELS, COLORS, formatDb, formatHz, formatTime, playedAs, formatPan, formatPercent, gainToTravel, signed, travelToGain, type FmOp, type FmParams, type Pad, type SamplerParams, type SynthParams, type Track, type Wave } from '@/project/types'
import { AmpSection, InputSection } from './AudioInput'
import { BusInspector, Driven, OutputSection } from './Buses'
import { instrumentMenu, padMenu, trackMenu } from './menus'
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

const ROUND = 'grid size-7 shrink-0 place-items-center rounded-full text-label-2 hover:bg-fill-strong hover:text-label disabled:opacity-40'
/** Son nom, celui d'avant, celui d'après : on fait défiler les sons en les écoutant, à part ou dans le morceau s'il joue. */
function Chosen({ track }: { track: Track }) {
  useFonts()
  const playing = useStore((s) => s.playing)
  const tried = useListen((s) => (s.playing ? s.tried?.key : undefined))
  const now = originOf(track.instrument)
  const near = neighbours(track.instrument).filter((p) => fits(track, p))
  const at = near.findIndex((p) => p.id === now?.id || (!!now && p.name === now.name))
  // Tel qu'il est réglé sur cette piste, et non tel qu'il est dans la bibliothèque.
  const mine = () => ({ ...(now ?? { id: `piste:${track.id}`, name: nameOf(track.instrument), color: track.color, group: track.instrument.kind === 'drums' ? ('drums' as const) : ('keys' as const) }), instrument: track.instrument, mix: { ...trackFrom({ id: '', name: '', color: 'blue', group: 'keys', instrument: track.instrument }, 0), chorus: track.chorus, amp: track.amp, reverb: track.reverb } })
  const heard = tried !== undefined && tried === (now?.id ?? `piste:${track.id}`)
  const step = (by: number) => {
    const next = near[(Math.max(at, by > 0 ? -1 : 0) + by + near.length) % near.length]
    give(track.id, next, 'instrument')
    if (!get().playing) void listen(next)
  }
  return (
    <Section title="Instrument">
      <div className="flex h-10 items-center gap-0.5 rounded-xl bg-fill px-1.5">
        <button type="button" disabled={near.length < 2} aria-label="Son précédent" title="Son précédent" onClick={() => step(-1)} className={ROUND}><HugeiconsIcon icon={ArrowLeft01Icon} size={15} strokeWidth={2.2} /></button>
        <button type="button" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); instrumentMenu({ clientX: b.left, clientY: b.bottom + 4, preventDefault() {}, stopPropagation() {} }, track) }} aria-haspopup="menu" title="Choisir un autre instrument" className="flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 font-medium hover:bg-fill-strong">
          <span className="truncate">{nameOf(track.instrument)}</span>
          <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2.4} className="shrink-0 text-label-2" />
        </button>
        <button type="button" disabled={near.length < 2} aria-label="Son suivant" title="Son suivant" onClick={() => step(1)} className={ROUND}><HugeiconsIcon icon={ArrowRight01Icon} size={15} strokeWidth={2.2} /></button>
        <button type="button" disabled={playing} aria-label={heard ? 'Arrêter l’écoute' : 'Écouter ce son'} title={playing ? 'Le morceau joue déjà' : heard ? 'Arrêter' : 'Écouter'} onClick={() => (heard ? stopListening() : void listen(mine()))} className={`${ROUND} text-accent`}><HugeiconsIcon icon={heard ? StopIcon : PlayIcon} size={14} strokeWidth={2.2} /></button>
      </div>
    </Section>
  )
}

const cents = (v: number) => `${Math.round(v)} cts`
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
      <Section title="Épaisseur">
        <div className="flex justify-around">
          <Knob label="Voix" min={1} max={7} step={1} reset={1} value={params.voices || 1} format={(v) => String(Math.round(v))} onChange={(voices) => change({ voices }, 'voices')} />
          <Knob label="Écart" min={0} max={60} reset={0} value={params.spread ?? 0} format={cents} onChange={(spread) => change({ spread }, 'spread')} />
          <Knob label="Largeur" min={0} max={1} reset={0} value={params.width ?? 0} format={formatPercent} onChange={(width) => change({ width }, 'width')} />
        </div>
        {(params.voices ?? 1) < 2 && !!((params.spread ?? 0) + (params.width ?? 0)) && <p className="text-sub text-label-2">L’écart et la largeur s’entendent à partir de deux voix.</p>}
        <div className="flex justify-around">
          <Knob label="Grave" min={0} max={1} reset={0} value={params.sub ?? 0} format={formatPercent} onChange={(sub) => change({ sub }, 'sub')} />
          <Knob label="Souffle" min={0} max={1} reset={0} value={params.noise ?? 0} format={formatPercent} onChange={(noise) => change({ noise }, 'noise')} />
          <Knob label="Saturation" min={0} max={1} reset={0} value={params.drive ?? 0} format={formatPercent} onChange={(drive) => change({ drive }, 'drive')} />
        </div>
        <div className="flex justify-around">
          <Knob label="Vibrato" min={0} max={1} reset={0} value={params.vibrato ?? 0} format={(v) => `${Math.round(v * 100)} cts`} onChange={(vibrato) => change({ vibrato }, 'vibrato')} />
          <Knob label="Pulsation" min={0} max={1} reset={0} value={params.pwm ?? 0} format={formatPercent} onChange={(pwm) => change({ pwm }, 'pwm')} />
        </div>
      </Section>
      <Section title="Filtre">
        <FilterEditor params={params} onChange={change} />
        <div className="flex items-center justify-around">
          <Knob label="Chute" min={0} max={4} curve="square" reset={0} value={params.filterDecay ?? 0} format={(v) => (v < 0.005 ? 'Avec le son' : formatTime(v))} onChange={(filterDecay) => change({ filterDecay: filterDecay < 0.005 ? 0 : filterDecay }, 'filterDecay')} />
          <GlassTabs size="sm" aria-label="Pente du filtre" options={[{ value: 'soft', label: 'Douce' }, { value: 'steep', label: 'Raide' }]} value={params.steep ? 'steep' : 'soft'} onValueChange={(v) => change({ steep: v === 'steep' }, '')} />
        </div>
      </Section>
      <Section title="Enveloppe"><EnvelopeEditor params={params} onChange={change} /></Section>
    </>
  )
}

/** Ce qu'on entend, et qui module qui, pour chaque montage (engine/src/fm.rs). */
const ALGORITHMS: [heard: number[], wires: [number, number][]][] = [
  [[4], [[1, 2], [2, 3], [3, 4]]], [[4], [[1, 3], [2, 3], [3, 4]]], [[4], [[1, 4], [2, 3], [3, 4]]], [[4], [[1, 2], [2, 4], [3, 4]]],
  [[2, 4], [[1, 2], [3, 4]]], [[2, 3, 4], [[1, 2], [1, 3], [1, 4]]], [[2, 3, 4], [[1, 2]]], [[1, 2, 3, 4], []],
]
function Fm({ track, params }: { track: Track; params: FmParams }) {
  const [at, setAt] = useState('4')
  const i = Number(at) - 1
  const op = params.ops[i]
  const change = (patch: Partial<FmParams>, key: string) => editTrack(track.id, (t) => { if (t.instrument.kind === 'fm') Object.assign(t.instrument.params, patch) }, key)
  const turn = (patch: Partial<FmOp>, key: string) => editTrack(track.id, (t) => { if (t.instrument.kind === 'fm') Object.assign(t.instrument.params.ops[i], patch) }, `${key}${i}`)
  const [heard, wires] = ALGORITHMS[params.algorithm]
  const goals = wires.filter(([a]) => a === i + 1).map(([, b]) => b)
  return (
    <>
      <Section title="Synthé FM">
        <div className="flex justify-around">
          <Knob label="Montage" min={1} max={8} step={1} reset={1} value={params.algorithm + 1} format={(v) => String(Math.round(v))} onChange={(v) => change({ algorithm: Math.round(v) - 1 }, 'algorithm')} />
          <Knob label="Retour" min={0} max={1} reset={0} value={params.feedback} format={formatPercent} onChange={(feedback) => change({ feedback }, 'feedback')} />
          <Knob label="Vibrato" min={0} max={1} reset={0} value={params.vibrato} format={(v) => `${Math.round(v * 100)} cts`} onChange={(vibrato) => change({ vibrato }, 'vibrato')} />
        </div>
      </Section>
      <Section title="Opérateurs">
        <GlassTabs size="sm" aria-label="Opérateur" options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))} value={at} onValueChange={setAt} />
        <p className="text-sub text-label-2">{heard.includes(i + 1) ? 'On l’entend directement' : 'On ne l’entend pas'}{goals.length ? `${heard.includes(i + 1) ? ', et il' : ' : il'} colore le ${goals.join(', le ').replace(/, le (?=\d$)/, ' et le ')}.` : '.'}</p>
        <div className="flex justify-around">
          <Knob label="Niveau" min={0} max={1} reset={0.7} value={op.level} format={formatPercent} onChange={(level) => turn({ level }, 'level')} />
          <Knob label="Multiple" min={0} max={15} step={0.5} reset={1} value={op.ratio} format={(v) => `× ${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`} onChange={(ratio) => turn({ ratio }, 'ratio')} />
          <Knob label="Désaccord" min={-50} max={50} reset={0} origin={0} value={op.detune} format={(v) => `${signed(v)} cts`} onChange={(detune) => turn({ detune }, 'detune')} />
          <Knob label="Toucher" min={0} max={1} reset={0.4} value={op.touch} format={formatPercent} onChange={(touch) => turn({ touch }, 'touch')} />
        </div>
        <EnvelopeEditor key={i} params={op} onChange={turn} />
      </Section>
    </>
  )
}

function Sampler({ track, params }: { track: Track; params: SamplerParams }) {
  const change = (patch: Partial<SamplerParams>, key: string) => editTrack(track.id, (t) => { if (t.instrument.kind === 'sampler') Object.assign(t.instrument.params, patch) }, key)
  return (
    <Section title="Retouches">
      <div className="flex justify-around">
        <Knob label="Attaque" min={0} max={3} curve="square" reset={0} value={params.attack} format={(v) => (v < 0.002 ? 'D’origine' : `+${formatTime(v)}`)} onChange={(attack) => change({ attack }, 'attack')} />
        <Knob label="Relâche" min={0.1} max={6} curve="log" reset={1} value={params.release} format={(v) => `× ${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}`} onChange={(release) => change({ release }, 'release')} />
        <Knob label="Filtre" min={80} max={20_000} curve="log" reset={20_000} value={params.cutoff} format={(v) => (v > 19_000 ? 'Ouvert' : formatHz(v))} onChange={(cutoff) => change({ cutoff }, 'cutoff')} onCurve={() => showCurve('cutoff')} />
        <Knob label="Hauteur" min={-24} max={24} step={1} reset={0} origin={0} value={params.tune} format={(v) => `${signed(v)} dt`} onChange={(tune) => change({ tune }, 'tune')} />
      </div>
    </Section>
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
  const mix = (key: 'pan' | 'reverb' | 'delay' | 'chorus' | 'eqLow' | 'eqMid' | 'eqHigh') => (v: number) => editTrack(track.id, (t) => void (t[key] = v), key)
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
            <Knob label="Chorus" min={0} max={1} reset={0} value={track.chorus ?? 0} format={formatPercent} onChange={mix('chorus')} />
          </div>
          <Driven channel={track} />
        </Section>
        {track.instrument.kind === 'audio' && <><InputSection track={track} /><AmpSection track={track} /></>}
        {track.instrument.kind !== 'audio' && track.instrument.kind !== 'plugin' && <Chosen track={track} />}
        {track.instrument.kind === 'fm' && <Fm track={track} params={track.instrument.params} />}
        {track.instrument.kind === 'sampler' && <Sampler track={track} params={track.instrument.params} />}
        {track.instrument.kind === 'synth' && <Synth track={track} params={track.instrument.params} />}
        {track.instrument.kind === 'drums' && <Drums track={track} pads={track.instrument.pads} />}
        {track.instrument.kind === 'plugin' && <InstrumentSection track={track} plug={track.instrument.plugin} />}
        {playedAs(track) === 'synth' && <AmpSection track={track} />}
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
