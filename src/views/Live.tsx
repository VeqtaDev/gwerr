import { ArrowLeft01Icon, MicOff01Icon, PauseIcon, PlayIcon, SkipBackIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useState } from 'react'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassSlideToConfirm } from '@/components/liquid-glass'
import { VolumeSlider } from '@/components/gwerr/VolumeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { LevelMeter } from '@/components/gwerr/LevelMeter'
import { native } from '@/lib/engine'
import { openPage } from '@/lib/open'
import { togglePlay, toStart } from '@/project/actions'
import { editTrack, set, useStore } from '@/project/store'
import { formatDb, gainToTravel, travelToGain, type Track } from '@/project/types'
import { sourceMenu } from './menus'
import { change, useDevices } from './Settings'
import { WindowControls } from './Toolbar'

/** Le nom court d'un appareil, tant qu'il reste unique. */
const short = (name: string, all: string[]) => {
  const s = name.replace(/ \(.*\)$/, '')
  return all.filter((n) => n.replace(/ \(.*\)$/, '') === s).length > 1 ? name : s
}
/** Les câbles virtuels connus : ce qu'on y joue ressort comme un micro. */
const CABLE = /cable|voicemeeter|virtual|blackhole/i

function Source({ track }: { track: Track }) {
  const on = !track.mute
  return (
    <li onContextMenu={(e) => sourceMenu(e, track)} className="flex h-[76px] items-center gap-4 border-b border-separator px-5 last:border-0">
      <span aria-hidden className="h-9 w-1 rounded-full" style={{ background: `var(--${track.color})` }} />
      <div className={`min-w-0 flex-1 ${on ? '' : 'opacity-50'}`}>
        <div className="mb-2 flex items-baseline gap-2"><span className="truncate text-head font-semibold">{track.name}</span>{track.input && on && (
          <button type="button" aria-pressed={track.input.monitor} onClick={() => editTrack(track.id, (t) => void (t.input && (t.input.monitor = !t.input.monitor)))} className="rounded-full px-2 text-sub font-medium text-accent hover:bg-fill">{track.input.monitor ? 'Couper l’entrée' : 'Ouvrir l’entrée'}</button>
        )}</div>
        <LevelMeter slots={[track.id]} horizontal />
      </div>
      <div className="live-volume -mt-2 w-40"><VolumeSlider label={`Volume de ${track.name}`} gain={track.volume} onChange={(v) => editTrack(track.id, (t) => void (t.volume = v), 'volume')} /></div>
      {/* Dit exactement ce qui part : éteint, ni l'entrée ni les clips ne passent. Rallumer rouvre l'entrée. */}
      <Switch checked={on} label="" onChange={(v) => editTrack(track.id, (t) => { t.mute = !v; if (t.input) t.input.monitor = v })} />
    </li>
  )
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id) }, [])
  const s = Math.max(0, Math.floor((now - since) / 1000))
  return <span className="tabular-nums">{[Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':')}</span>
}

/** Pour jouer en live : tout gros, tout de suite. Le mixage part vers un câble que TikTok ou OBS voit comme un micro. */
export function Live() {
  const tracks = useStore((s) => s.project.tracks)
  const name = useStore((s) => s.project.name)
  const playing = useStore((s) => s.playing)
  const { gain, onAir, muted } = useStore((s) => s.live)
  const goal = useStore((s) => s.audio.live)
  const devices = useDevices()
  const outputs = devices?.drivers.find((d) => d.name === 'WASAPI')?.outputs ?? devices?.drivers[0]?.outputs ?? []
  const cable = outputs.find((o) => CABLE.test(o))
  const names = [...new Set(goal ? [...outputs, goal] : outputs)].sort((a, b) => Number(CABLE.test(b)) - Number(CABLE.test(a)))
  const live = (patch: Partial<{ gain: number; onAir: number | null; muted: boolean }>) => set((s) => ({ live: { ...s.live, ...patch } }))
  return (
    <section aria-label="Mode live" className="absolute inset-0 flex flex-col bg-canvas">
      <header data-tauri-drag-region className="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 pr-[calc(12px+var(--window-end))] pl-[calc(12px+var(--window-start))]">
        <GlassButtonGroup aria-label="Retour" className="justify-self-start">
          <GlassButtonGroupItem onClick={() => set({ screen: 'studio' })}><HugeiconsIcon icon={ArrowLeft01Icon} />{name}</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup aria-label="Lecture">
          <GlassButtonGroupItem aria-label="Revenir au début" title="Revenir au début" onClick={toStart}><HugeiconsIcon icon={SkipBackIcon} /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={playing ? 'Mettre en pause' : 'Lire'} title={playing ? 'Mettre en pause (Espace)' : 'Lire (Espace)'} onClick={togglePlay}><HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} /></GlassButtonGroupItem>
        </GlassButtonGroup>
        <div data-tauri-drag-region className="flex justify-end">{native && <WindowControls />}</div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_360px] gap-6 px-8 pt-2 pb-8">
        <div className="flex min-h-0 flex-col">
          <h2 className="mb-3 text-title font-semibold">Ce que les gens entendent</h2>
          <ul className="scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto rounded-[22px] bg-panel">
            {tracks.map((t) => <Source key={t.id} track={t} />)}
            {!tracks.length && <li className="p-8 text-center text-label-2">Ce projet n’a pas encore de piste.</li>}
          </ul>
        </div>
        <aside aria-label="Diffusion" className="flex flex-col gap-5 rounded-[22px] bg-panel p-6">
          <div className="flex items-center gap-2.5 text-title font-semibold" role="status">
            <span aria-hidden className="size-3 rounded-full" style={{ background: onAir === null ? 'var(--label-3)' : muted ? 'var(--orange)' : 'var(--red)' }} />
            {onAir === null ? 'Hors antenne' : muted ? 'Son coupé' : 'À l’antenne'}
            {onAir !== null && <span className="ml-auto"><Clock since={onAir} /></span>}
          </div>
          <LevelMeter slots={[0]} from="live" horizontal />
          <div className="flex flex-col gap-2">
            <GlassSelect label="Envoyer le son vers" className="w-full" placeholder="Choisir…" options={names.map((value) => ({ value, label: outputs.includes(value) ? short(value, names) : `${short(value, names)} (débranché)` }))} value={goal} onValueChange={(v) => change({ live: v })} />
            {devices && !cable && (
              <p className="text-sub text-label-2">
                Il te faut un câble virtuel, que ton logiciel de live verra comme un micro.{' '}
                <button type="button" onClick={() => void openPage('https://vb-audio.com/Cable/')} className="font-medium text-accent">Voir VB-CABLE</button>
              </p>
            )}
            {cable && goal !== cable && !CABLE.test(goal ?? '') && <p className="text-sub text-label-2">Choisis « {short(cable, names)} » pour que ton logiciel de live le voie comme un micro.</p>}
            {goal && CABLE.test(goal) && <p className="text-sub text-label-2">Dans TikTok LIVE Studio ou OBS, choisis « {short(goal, names).replace(/input/i, 'Output')} » comme micro.</p>}
          </div>
          <div className="relative">
            <div className="-mx-1"><VolumeSlider label="Volume du live" gain={gain} onChange={(gain) => live({ gain })} /></div>
            <span className="absolute top-0 right-0 text-label-2 tabular-nums">{formatDb(gain)}</span>
          </div>
          {devices?.problem && <p role="alert" className="rounded-xl bg-[color-mix(in_srgb,var(--orange)_18%,transparent)] px-3 py-2">{devices.problem}</p>}
          <div className="mt-auto flex flex-col gap-3">
            {onAir === null ? (
              <GlassSlideToConfirm className="w-full" disabled={!goal} resetAfter={0} fillClassName="bg-[#e5383b] text-white" successLabel="À l’antenne" onConfirm={() => live({ onAir: Date.now(), muted: false })}>Glisser pour diffuser</GlassSlideToConfirm>
            ) : (
              <>
                <GlassButton size="lg" aria-pressed={muted} material={muted ? 'tinted' : 'clear'} className={muted ? 'bg-[#f0801a] text-black' : ''} icon={<HugeiconsIcon icon={MicOff01Icon} />} onClick={() => live({ muted: !muted })}>{muted ? 'Remettre le son' : 'Couper le son'}</GlassButton>
                <GlassButton size="lg" onClick={() => live({ onAir: null, muted: false })}>Arrêter la diffusion</GlassButton>
              </>
            )}
            <p className="text-center text-sub text-label-2">Le métronome n’est jamais diffusé.</p>
          </div>
        </aside>
      </div>
    </section>
  )
}
