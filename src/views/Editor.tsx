import { MagicWand01Icon, Magnet01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useRef, type PointerEvent } from 'react'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from '@/components/liquid-glass'
import { GlassMenu, GlassMenuCheckboxItem, GlassMenuContent, GlassMenuItem, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuShortcut, GlassMenuSub, GlassMenuSubContent, GlassMenuSubTrigger, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { NumberField } from '@/components/gwerr/NumberField'
import { Waveform } from '@/components/gwerr/bits'
import { done } from '@/lib/say'
import { toggleRecording } from '@/project/actions'
import { applyTool, fillRow, guessTempo, stretchClip, toggleSlide, unstretchClip } from '@/project/editing'
import { arpeggiate, CHORDS, chop, glue, humanize, legato, quantize, ROOTS, rotate, SCALES, strum } from '@/project/notes'
import { addClip, editClip, findClip, set, useStore, type EditorTab } from '@/project/store'
import { clamp, formatTime, readTempo, signed, playedAs, type Clip, type Track } from '@/project/types'
import { Mixer } from './Mixer'
import { clipMenu } from './menus'
import { PianoRoll } from './PianoRoll'
import { StepSequencer } from './StepSequencer'
import { combo } from '@/lib/mac'

const TABS = (kind?: string) => [
  { value: 'edit' as EditorTab, label: kind === 'drums' ? 'Séquenceur' : kind === 'audio' ? 'Audio' : 'Piano roll' },
  { value: 'mixer' as EditorTab, label: 'Mixage' },
]
const GRID = [[1, 'Noires'], [0.5, 'Croches'], [0.25, 'Doubles croches'], [0.125, 'Triples croches']] as const

function Snap() {
  const snap = useStore((s) => s.snap)
  return (
    <GlassMenu>
      <GlassButtonGroup aria-label="Grille">
        <GlassMenuTrigger asChild>
          <GlassButtonGroupItem title="Pas de la grille"><HugeiconsIcon icon={Magnet01Icon} />{GRID.find(([v]) => v === snap)?.[1]}</GlassButtonGroupItem>
        </GlassMenuTrigger>
      </GlassButtonGroup>
      <GlassMenuContent align="end" side="top">
        <GlassMenuRadioGroup value={String(snap)} onValueChange={(v) => set({ snap: Number(v) })}>
          {GRID.map(([v, label]) => <GlassMenuRadioItem key={v} value={String(v)}>{label}</GlassMenuRadioItem>)}
        </GlassMenuRadioGroup>
      </GlassMenuContent>
    </GlassMenu>
  )
}

const NO_SCALE = 'none'
/** Ce qui transforme les notes choisies, ou la ligne choisie du séquenceur. */
function Tools({ drums }: { drums: boolean }) {
  const { ghosts, scale, chord } = useStore()
  const item = (label: string, keys: string, run: () => void) => <GlassMenuItem onSelect={run}>{label}{keys && <GlassMenuShortcut>{combo(keys)}</GlassMenuShortcut>}</GlassMenuItem>
  return (
    <GlassMenu>
      <GlassButtonGroup aria-label="Outils">
        <GlassMenuTrigger asChild><GlassButtonGroupItem title={drums ? 'Remplir et décaler' : 'Outils de notes, gamme et accords'}><HugeiconsIcon icon={MagicWand01Icon} />Outils</GlassButtonGroupItem></GlassMenuTrigger>
      </GlassButtonGroup>
      <GlassMenuContent align="end" side="top" className="min-w-64">
        {drums ? (
          <>
            {item('Un coup tous les 2 pas', '', () => fillRow(2))}
            {item('Un coup tous les 4 pas', '', () => fillRow(4))}
            {item('Un coup tous les 8 pas', '', () => fillRow(8))}
            {item('Au hasard', '', () => fillRow(1, 0.4))}
            {item('Vider la ligne', '', () => fillRow(0))}
            <GlassMenuSeparator />
            {item('Décaler tout à gauche', 'Ctrl Maj ←', () => applyTool(rotate(-1)))}
            {item('Décaler tout à droite', 'Ctrl Maj →', () => applyTool(rotate(1)))}
          </>
        ) : (
          <>
            {item('Caler sur la grille', 'Ctrl Q', () => applyTool(quantize))}
            {item('Lier les notes', 'Ctrl L', () => applyTool(legato))}
            {item('Réunir les notes', 'Ctrl G', () => applyTool(glue))}
            {item('Trancher à la grille', 'Ctrl U', () => applyTool(chop))}
            {item('Varier la force', 'Alt R', () => applyTool(humanize))}
            {item('Gratter les accords', 'Alt S', () => applyTool(strum))}
            {item('Glisser vers ces notes', 'Alt G', toggleSlide)}
            <GlassMenuSub>
              <GlassMenuSubTrigger>Arpéger les accords</GlassMenuSubTrigger>
              <GlassMenuSubContent className="min-w-48">
                {item('Vers l’aigu', 'Alt A', () => applyTool(arpeggiate('up')))}
                {item('Vers le grave', '', () => applyTool(arpeggiate('down')))}
                {item('Aller et retour', '', () => applyTool(arpeggiate('both')))}
              </GlassMenuSubContent>
            </GlassMenuSub>
            <GlassMenuSeparator />
            <GlassMenuSub>
              <GlassMenuSubTrigger>Poser un accord</GlassMenuSubTrigger>
              <GlassMenuSubContent className="min-w-48">
                <GlassMenuRadioGroup value={chord} onValueChange={(chord) => set({ chord: String(chord) })}>
                  {CHORDS.map(([id, label]) => <GlassMenuRadioItem key={id} value={id}>{label}</GlassMenuRadioItem>)}
                </GlassMenuRadioGroup>
              </GlassMenuSubContent>
            </GlassMenuSub>
            <GlassMenuSub>
              <GlassMenuSubTrigger>Tonique de la gamme</GlassMenuSubTrigger>
              <GlassMenuSubContent className="min-w-40">
                <GlassMenuRadioGroup value={String(scale?.root ?? 0)} onValueChange={(root) => set({ scale: { root: Number(root), kind: scale?.kind ?? 'minor' } })}>
                  {ROOTS.map((label, i) => <GlassMenuRadioItem key={label} value={String(i)}>{label}</GlassMenuRadioItem>)}
                </GlassMenuRadioGroup>
              </GlassMenuSubContent>
            </GlassMenuSub>
            <GlassMenuSub>
              <GlassMenuSubTrigger>Montrer une gamme</GlassMenuSubTrigger>
              <GlassMenuSubContent className="min-w-56">
                <GlassMenuRadioGroup value={scale?.kind ?? NO_SCALE} onValueChange={(kind) => set({ scale: kind === NO_SCALE ? null : { root: scale?.root ?? 0, kind: String(kind) } })}>
                  <GlassMenuRadioItem value={NO_SCALE}>Aucune</GlassMenuRadioItem>
                  {SCALES.map(([id, label]) => <GlassMenuRadioItem key={id} value={id}>{label}</GlassMenuRadioItem>)}
                </GlassMenuRadioGroup>
              </GlassMenuSubContent>
            </GlassMenuSub>
            <GlassMenuCheckboxItem value="ghosts" checked={ghosts} onCheckedChange={(on: boolean) => set({ ghosts: on })}>Notes des autres pistes</GlassMenuCheckboxItem>
          </>
        )}
      </GlassMenuContent>
    </GlassMenu>
  )
}

function AudioView({ clip }: { clip: Clip }) {
  const sound = useStore((s) => (clip.sample ? s.sounds[clip.sample] : undefined))
  const bpm = useStore((s) => s.project.bpm)
  if (!sound) return <Empty text="Le fichier de ce clip est introuvable." />
  const tempo = readTempo(clip, bpm)
  const a = (clip.offset * 60) / tempo
  const b = Math.min(sound.seconds, ((clip.offset + clip.length) * 60) / tempo)
  const stretch = (goal: number, key = '') => editClip(clip.id, (c) => stretchClip(c, { ...c }, goal, bpm), key)
  const bars = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} mesure${v >= 2 ? 's' : ''}`
  return (
    <div className="flex h-full flex-col gap-3 px-4 pb-4">
      {/* En haut : les messages passent en bas de l'écran et couvriraient ces réglages. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2 text-label-2">
          Suivre le tempo
          <Switch size="sm" checked={clip.tempo !== undefined} onChange={(on) => editClip(clip.id, (c) => (on ? stretchClip(c, { ...c }, bpm, bpm) : unstretchClip(c, bpm)))} label="" />
        </div>
        {clip.tempo !== undefined && (
          <>
            <label className="flex items-center gap-1.5 text-label-2">
              Tempo du son
              <NumberField showLabel={false} label="Tempo du son" min={bpm / 4} max={bpm * 4} step={0.1} distance={700} value={clip.tempo} format={(v) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} BPM`} onChange={(v) => stretch(v, 'stretch')} className="text-label" />
            </label>
            <label className="flex items-center gap-1.5 text-label-2">
              Durée
              <NumberField showLabel={false} label="Durée du clip" min={(clip.length * bpm) / clip.tempo / 16} max={(clip.length * bpm) / clip.tempo} step={0.25} value={clip.length / 4} format={bars} onChange={(v) => stretch((clip.tempo! * v * 4) / clip.length, 'stretch')} className="text-label" />
            </label>
          </>
        )}
        <label className="flex items-center gap-1.5 text-label-2">
          Hauteur
          <NumberField showLabel={false} label="Hauteur du son" min={-24} max={24} step={1} value={clip.tune ?? 0} format={(v) => `${signed(v)} demi-ton${Math.abs(v) > 1 ? 's' : ''}`} onChange={(v) => editClip(clip.id, (c) => { if (v) c.tune = v; else delete c.tune }, 'tune')} className="text-label" />
        </label>
        <GlassButton size="sm" title="Étire la boucle pour qu’elle tombe juste sur les mesures" onClick={() => { const goal = guessTempo(sound.name, b - a, bpm); stretch(goal); done(`« ${clip.name} » calé au tempo`, { id: 'etirer', description: `Son lu à ${goal.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} BPM. Si ce n’est pas ça, change le tempo du son.` }) }}>Caler au tempo</GlassButton>
        <p className="ml-auto text-sub text-label-2">{formatTime(b - a)} sur {formatTime(sound.seconds)}{Math.abs(tempo / bpm - 1) > 0.001 && `, étiré à ${Math.round((tempo / bpm) * 100)} %`}</p>
      </div>
      <div onContextMenu={(e) => clipMenu(e, clip.id, clip.start)} className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-fill text-accent">
        <Waveform sound={sound} from={0} to={sound.seconds} />
        {/* Ce que le clip ne joue pas est voilé. */}
        <span className="absolute inset-y-0 left-0 bg-panel/75" style={{ width: `${(a / sound.seconds) * 100}%` }} />
        <span className="absolute inset-y-0 right-0 bg-panel/75" style={{ width: `${(1 - b / sound.seconds) * 100}%` }} />
      </div>
    </div>
  )
}

export const Empty = ({ text, action }: { text: string; action?: { label: string; run: () => void } }) => (
  <div className="grid h-full place-items-center">
    <div className="flex flex-col items-center gap-3 text-label-2">
      {text}
      {action && <button type="button" onClick={action.run} className="h-8 rounded-full bg-fill px-4 font-medium text-accent hover:bg-fill-strong">{action.label}</button>}
    </div>
  </div>
)

function Content({ track, clip }: { track?: Track; clip: Clip | null }) {
  if (!track) return <Empty text="Choisis une piste." />
  if (!clip && track.input) return <Empty text="Joue ou chante : la prise se pose ici." action={{ label: 'Enregistrer', run: () => void toggleRecording() }} />
  if (!clip) return <Empty text={`« ${track.name} » n’a pas encore de clip.`} action={track.instrument.kind === 'audio' ? undefined : { label: 'Créer un clip', run: () => addClip(track, 0) }} />
  if (track.instrument.kind === 'drums') return <StepSequencer key={clip.id} track={track} pads={track.instrument.pads} clip={clip} />
  if (playedAs(track) === 'synth') return <PianoRoll key={clip.id} track={track} clip={clip} />
  return <AudioView clip={clip} />
}

/** Panneau du bas : une vue partagée classique, qu'on redimensionne et qu'on masque. */
export function Editor() {
  const tab = useStore((s) => s.tab)
  const height = useStore((s) => s.editorHeight)
  const track = useStore((s) => s.project.tracks.find((t) => t.id === s.track))
  const found = useStore((s) => findClip(s.project, s.open)?.clip ?? null)
  const clip = track?.clips.some((c) => c.id === found?.id) ? found : null
  const drag = useRef<{ y: number; height: number } | null>(null)
  const resize = (h: number) => set({ editorHeight: clamp(h, 232, Math.max(232, window.innerHeight - 260)) })
  useEffect(() => {
    const fit = () => resize(useStore.getState().editorHeight)
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  const beats = clip && clip.pattern
  return (
    <section aria-label="Éditeur" className="relative flex h-full flex-col border-t border-separator bg-panel">
      <div
        role="separator" aria-orientation="horizontal" aria-label="Hauteur de l’éditeur" aria-valuenow={height} tabIndex={0} className="absolute inset-x-0 -top-1 z-10 h-2 cursor-ns-resize touch-none"
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, height } }}
        onPointerMove={(e) => drag.current && resize(drag.current.height + drag.current.y - e.clientY)}
        onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => { const d = { ArrowUp: 24, ArrowDown: -24 }[e.key]; if (d) { e.preventDefault(); resize(height + d) } }}
      />
      <header className="flex h-14 shrink-0 items-center gap-4 px-4">
        <GlassTabs aria-label="Vue de l’éditeur" options={TABS(track?.instrument.kind)} value={tab} onValueChange={(tab) => set({ tab })} />
        {tab === 'edit' && clip && (
          <>
            <input
              aria-label="Nom du clip" value={clip.name} maxLength={40} spellCheck={false} onChange={(e) => editClip(clip.id, (c) => void (c.name = e.target.value), 'clip-name')}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }}
              className="min-w-0 flex-1 rounded-lg px-2 py-1 text-head font-semibold outline-none hover:bg-fill focus:bg-fill"
            />
            {!!beats && (
              <label className="flex items-center gap-1.5 text-label-2">
                Motif
                <NumberField showLabel={false} label="Longueur du motif" min={1} max={16} step={1} value={Math.round(beats / 4) || 1} format={(v) => `${v} mesure${v > 1 ? 's' : ''}`} onChange={(v) => editClip(clip.id, (c) => void (c.pattern = v * 4), 'pattern')} className="text-label" />
              </label>
            )}
            {track?.instrument.kind !== 'audio' && <Tools drums={track?.instrument.kind === 'drums'} />}
            {track && playedAs(track) === 'synth' && <Snap />}
          </>
        )}
      </header>
      <div className="min-h-0 flex-1">{tab === 'mixer' ? <Mixer height={height - 56} /> : <Content track={track} clip={clip} />}</div>
    </section>
  )
}
