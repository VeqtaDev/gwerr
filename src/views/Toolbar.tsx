import { ArrowDown01Icon, Download04Icon, Home01Icon, KeyboardIcon, LiveStreaming02Icon, MetronomeIcon, PanelBottomIcon, PanelLeftIcon, PanelRightIcon, PauseIcon, PlayIcon, Redo02Icon, RepeatIcon, RepeatOne01Icon, SkipBackIcon, Undo02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { GlassActionButton, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassCard } from '@/components/liquid-glass'
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuShortcut, GlassMenuSub, GlassMenuSubContent, GlassMenuSubTrigger, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu'
import { NumberField } from '@/components/gwerr/NumberField'
import { beatNow, native, onFrame } from '@/lib/engine'
import { toggleTyping } from '@/lib/typing'
import * as ed from '@/project/editing'
import { lostOf, exportQuietly, exportWav, importAudio, importMidi, importProject, newProject, openProject, panic, relink, replacing, saveProject, stopRecording, togglePlay, toggleRecording, tooMany, toStart, useSaving } from '@/project/actions'
import { PARAMS } from '@/project/automation'
import { useFonts } from '@/project/fonts'
import { edit, get, redo, set, splitAt, undo, useStore } from '@/project/store'
import { useTask } from '@/project/tasks'
import { positionMenu, toolbarMenu } from './menus'
import { clamp, formatBeat, type Param } from '@/project/types'
import { combo, macApp } from '@/lib/mac'

/** Quitter l'écran arrête la prise, et la garde. */
const stopRecordingFirst = (next: () => void) => void (get().recording ? stopRecording().then(next) : next())
let lastCurve: Param = 'volume'
export const showCurve = (curve: Param | null) => { if (curve) lastCurve = curve; set({ curve }) }
const flip = (key: 'library' | 'inspector' | 'editor') => () => set((s) => ({ [key]: !s[key] }))
export const COMMANDS = {
  home: () => { stopRecordingFirst(() => set({ screen: 'home' })) },
  live: () => { stopRecordingFirst(() => set({ screen: 'live' })) },
  record: () => void toggleRecording(),
  settings: () => set({ settings: true }),
  midi: importMidi,
  foreign: () => void importProject(),
  new: () => void replacing(() => newProject()),
  open: () => void openProject(),
  rename: () => set({ renaming: 'project' }),
  save: () => void saveProject(),
  saveAs: () => void saveProject(true),
  import: () => void importAudio(),
  split: () => splitAt(beatNow()),
  loop: () => edit((p) => void (p.looping = !p.looping)),
  metronome: () => edit((p) => void (p.metronome = !p.metronome)),
  help: () => set({ help: true }),
  ghosts: () => set((s) => ({ ghosts: !s.ghosts })),
  duplicateTrack: () => { if (get().track !== null && !ed.duplicateTrack()) tooMany() },
  /** Les clips, ou la courbe du dernier réglage montré. */
  curves: () => set((s) => (s.curve ? { curve: null } : { curve: lastCurve })),
  /** L'arrangement connaît sa largeur : c'est lui qui répond. */
  fit: () => void window.dispatchEvent(new Event('gwerr:fit')),
  zoom: (by: number) => set((s) => ({ zoom: clamp(s.zoom * by, 3, 240) })),
  library: flip('library'),
  inspector: flip('inspector'),
  editor: () => set((s) => (s.editor && s.tab === 'edit' ? { editor: false } : { editor: true, tab: 'edit' })),
  mixer: () => set((s) => (s.editor && s.tab === 'mixer' ? { editor: false } : { editor: true, tab: 'mixer' })),
}

function Menu() {
  const name = useStore((s) => s.project.name)
  const dirty = useStore((s) => s.dirty)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const hasClips = useStore((s) => s.clips.length > 0)
  const { library, inspector, editor, tab, curve } = useStore()
  const known = useFonts((s) => s.fonts)
  const missing = useStore((s) => lostOf(s.project, s.sounds, known).length)
  const saving = useSaving((s) => s.saving)
  const item = (label: string, keys: string, run: () => void, disabled = false) => (
    <GlassMenuItem onSelect={run} disabled={disabled}>
      {label}
      {keys && <GlassMenuShortcut>{combo(keys)}</GlassMenuShortcut>}
    </GlassMenuItem>
  )
  return (
    <GlassMenu>
      <GlassButtonGroup aria-label="Projet">
        <GlassMenuTrigger asChild>
          <GlassButtonGroupItem title="Menu du projet">
            <span className="max-w-40 truncate">{name}</span>
            {(dirty || saving) && <span role="status" aria-label={saving ? 'Enregistrement en cours' : 'Modifications non enregistrées'} title={saving ? 'Enregistrement en cours' : 'Modifications non enregistrées'} className={`size-1.5 rounded-full bg-current opacity-50 ${saving ? 'animate-pulse' : ''}`} />}
            <HugeiconsIcon icon={ArrowDown01Icon} />
          </GlassButtonGroupItem>
        </GlassMenuTrigger>
      </GlassButtonGroup>
      <GlassMenuContent className="min-w-60">
        {item('Nouveau projet', 'Ctrl N', COMMANDS.new)}
        {item('Ouvrir…', 'Ctrl O', COMMANDS.open)}
        {item('Enregistrer', 'Ctrl S', COMMANDS.save)}
        {item('Enregistrer sous…', 'Ctrl Maj S', COMMANDS.saveAs)}
        {item('Renommer le projet…', 'F2', COMMANDS.rename)}
        {item('Exporter en WAV…', 'Ctrl R', exportQuietly)}
        {item('Importer de l’audio…', 'Ctrl I', COMMANDS.import)}
        {item('Importer un fichier MIDI…', '', COMMANDS.midi)}
        {item('Importer de FL Studio, Reaper, Ableton…', '', COMMANDS.foreign)}
        {missing > 0 && item(`Retrouver ${missing > 1 ? `${missing} sons manquants` : 'le son manquant'}…`, '', () => void relink())}
        <GlassMenuSeparator />
        <GlassMenuSub>
          <GlassMenuSubTrigger>Édition</GlassMenuSubTrigger>
          <GlassMenuSubContent className="min-w-64">
            {item('Annuler', 'Ctrl Z', () => undo(), !canUndo)}
            {item('Rétablir', 'Ctrl Maj Z', redo, !canRedo)}
            {item('Copier', 'Ctrl C', () => ed.copyAloud(false), !hasClips)}
            {item('Couper', 'Ctrl X', () => ed.cut(false), !hasClips)}
            {item('Coller à la tête de lecture', 'Ctrl V', () => ed.paste())}
            {item('Dupliquer les clips', 'Ctrl B', () => ed.duplicate(false), !hasClips)}
            {item('Rendre muets ou réveiller', 'Alt M', ed.muteClips, !hasClips)}
            {item('Couper à la tête de lecture', 'Ctrl E', COMMANDS.split)}
            {item('Dupliquer la piste', 'Alt C', COMMANDS.duplicateTrack)}
            {item('Supprimer les clips', 'Suppr', ed.removeClips, !hasClips)}
          </GlassMenuSubContent>
        </GlassMenuSub>
        <GlassMenuSub>
          <GlassMenuSubTrigger>Lecture</GlassMenuSubTrigger>
          <GlassMenuSubContent className="min-w-60">
            {item('Lire ou mettre en pause', 'Espace', togglePlay)}
            {item('Revenir au début', 'Début', toStart)}
            {item('Lecture en boucle', 'C', COMMANDS.loop)}
            {item('N’écouter que le clip ouvert', 'L', ed.toggleOnly)}
            {item('Poser un repère…', 'Alt T', () => ed.addMarker())}
            {item('Repère suivant', 'Alt →', () => ed.jumpMarker(1))}
            {item('Repère précédent', 'Alt ←', () => ed.jumpMarker(-1))}
            {item('Jouer au clavier de l’ordinateur', 'Ctrl T', toggleTyping)}
            {item('Taper le tempo', 'T', () => ed.tapTempo())}
            {item('Tout taire', 'Ctrl H', panic)}
            {item('Métronome', 'K', COMMANDS.metronome)}
            {item('Enregistrer une prise', 'R', COMMANDS.record)}
            {item('Mode live', '', COMMANDS.live)}
          </GlassMenuSubContent>
        </GlassMenuSub>
        <GlassMenuSub>
          <GlassMenuSubTrigger>Présentation</GlassMenuSubTrigger>
          <GlassMenuSubContent className="min-w-64">
            {item('Voir tout le morceau', 'Z', COMMANDS.fit)}
            {item(curve ? 'Revenir aux clips' : 'Afficher les courbes', 'A', COMMANDS.curves)}
            {item(library ? 'Masquer la bibliothèque' : 'Afficher la bibliothèque', 'Y', COMMANDS.library)}
            {item(inspector ? 'Masquer l’inspecteur' : 'Afficher l’inspecteur', 'I', COMMANDS.inspector)}
            {item(editor && tab === 'edit' ? 'Masquer l’éditeur' : 'Afficher l’éditeur', 'E', COMMANDS.editor)}
            {item(editor && tab === 'mixer' ? 'Masquer le mixage' : 'Afficher le mixage', 'X', COMMANDS.mixer)}
          </GlassMenuSubContent>
        </GlassMenuSub>
        <GlassMenuSeparator />
        {item('Raccourcis clavier', 'F1', COMMANDS.help)}
        {item('Audio et MIDI…', '', COMMANDS.settings)}
      </GlassMenuContent>
    </GlassMenu>
  )
}

/** Ce que montrent les pistes : les clips, ou la courbe d'un réglage. */
export function LaneMenu() {
  const buses = useStore((s) => !!s.project.buses?.length)
  const curve = useStore((s) => s.curve)
  const used = useStore((s) => PARAMS.filter((p) => [...s.project.tracks, ...(s.project.buses ?? [])].some((t) => t.automation?.some((l) => l.param === p.id))).map((p) => p.id).join())
  return (
    <GlassMenu>
      <GlassMenuTrigger asChild>
        <button type="button" title="Clips ou courbes (A)" className={`flex h-6 items-center gap-1 rounded-full px-2.5 text-sub font-semibold hover:bg-fill-strong ${curve ? 'bg-accent text-white hover:bg-accent' : 'bg-fill'}`}>
          {curve ? `Courbe : ${PARAMS.find((p) => p.id === curve)!.label}` : 'Clips'}
          <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2.4} />
        </button>
      </GlassMenuTrigger>
      <GlassMenuContent className="min-w-52">
        <GlassMenuRadioGroup value={curve ?? 'clips'} onValueChange={(v: unknown) => showCurve(v === 'clips' ? null : (v as Param))}>
          <GlassMenuRadioItem value="clips">Clips</GlassMenuRadioItem>
          {PARAMS.filter((p) => p.on.includes('track') || buses).map((p) => <GlassMenuRadioItem key={p.id} value={p.id}>{p.label}{used.split(',').includes(p.id) && <GlassMenuShortcut>en service</GlassMenuShortcut>}</GlassMenuRadioItem>)}
        </GlassMenuRadioGroup>
      </GlassMenuContent>
    </GlassMenu>
  )
}

/** Position et tempo : la seule information de la barre, au centre comme dans un vrai magnétophone. */
function Readout() {
  const bpm = useStore((s) => s.project.bpm)
  const count = useStore((s) => s.count)
  const position = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let shown = ''
    return onFrame((beat) => {
      const next = formatBeat(beat)
      if (next !== shown && position.current) position.current.textContent = shown = next
    })
  }, [])
  return (
    <GlassCard surface="hybrid" className="flex h-10 items-center gap-3 rounded-full px-4 text-head font-semibold tabular-nums">
      {count > 0 && <span role="status" aria-label={`Départ dans ${count}`} className="w-[4.6rem] text-center text-[var(--red)]">{count}</span>}
      <span ref={position} onContextMenu={positionMenu} hidden={count > 0} aria-label="Position" title="Mesure, temps, double croche" className="w-[4.6rem] text-center" />
      <span aria-hidden className="h-4 w-px bg-current opacity-20" />
      <NumberField label="Tempo" showLabel={false} min={20} max={400} step={1} distance={500} value={bpm} format={(v) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} BPM`} onChange={(v) => edit((p) => void (p.bpm = v), 'bpm')} className="w-[5.4rem]" />
    </GlassCard>
  )
}

/** Un bouton d'état : allumé, il porte un fond. `spare` : éteint, il laisse sa place dans une fenêtre étroite (le menu et le clavier l'ont aussi). */
const Toggle = ({ on, label, onClick, spare = false, children }: { on: boolean; label: string; onClick: () => void; spare?: boolean; children: ReactNode }) => (
  <GlassButtonGroupItem aria-label={label} title={label} aria-pressed={on} onClick={onClick} className={`!px-2.5 ${on ? 'bg-current/15' : 'opacity-75'} ${spare && !on ? 'max-[1260px]:hidden' : ''}`}>
    {children}
  </GlassButtonGroupItem>
)

export function Toolbar() {
  const playing = useStore((s) => s.playing)
  const recording = useStore((s) => s.recording)
  const looping = useStore((s) => s.project.looping)
  const metronome = useStore((s) => s.project.metronome)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const onAir = useStore((s) => s.live.onAir !== null)
  const busy = useTask((s) => !!s.task)
  const { library, inspector, editor, only, typing } = useStore()
  return (
    <header data-tauri-drag-region onContextMenu={toolbarMenu} className="absolute inset-x-0 top-0 z-30 grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 pr-[calc(12px+var(--window-end))] pl-[calc(12px+var(--window-start))]">
      <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
        <GlassButtonGroup aria-label="Navigation">
          <GlassButtonGroupItem aria-label="Accueil" title="Accueil" onClick={COMMANDS.home}><HugeiconsIcon icon={Home01Icon} /></GlassButtonGroupItem>
        </GlassButtonGroup>
        <Menu />
        <div className="max-[1380px]:hidden"><GlassButtonGroup aria-label="Historique">
          <GlassButtonGroupItem aria-label="Annuler" title={combo('Annuler (Ctrl Z)')} disabled={!canUndo} onClick={() => undo()}><HugeiconsIcon icon={Undo02Icon} /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Rétablir" title={combo('Rétablir (Ctrl Maj Z)')} disabled={!canRedo} onClick={redo}><HugeiconsIcon icon={Redo02Icon} /></GlassButtonGroupItem>
        </GlassButtonGroup></div>
      </div>
      <div className="flex items-center gap-2">
        <GlassButtonGroup aria-label="Lecture">
          <GlassButtonGroupItem aria-label="Revenir au début" title="Revenir au début (Début)" onClick={toStart}><HugeiconsIcon icon={SkipBackIcon} /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={playing ? 'Mettre en pause' : 'Lire'} title={playing ? 'Mettre en pause (Espace)' : 'Lire (Espace)'} onClick={togglePlay}><HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={recording ? 'Arrêter la prise' : 'Enregistrer une prise'} title={recording ? 'Arrêter la prise (R)' : 'Enregistrer une prise (R)'} aria-pressed={recording} onClick={COMMANDS.record}><span aria-hidden className={`block size-3.5 bg-[#ff3b3f] ${recording ? 'rounded-[3px]' : 'rounded-full'}`} /></GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <Toggle on={looping} label="Lecture en boucle (C)" onClick={COMMANDS.loop}><HugeiconsIcon icon={RepeatIcon} /></Toggle>
          <Toggle on={only} spare label="N’écouter que le clip ouvert (L)" onClick={ed.toggleOnly}><HugeiconsIcon icon={RepeatOne01Icon} /></Toggle>
          <Toggle on={metronome} label="Métronome (K)" onClick={COMMANDS.metronome}><HugeiconsIcon icon={MetronomeIcon} /></Toggle>
          <Toggle on={typing} spare label={combo('Jouer au clavier de l’ordinateur (Ctrl T)')} onClick={toggleTyping}><HugeiconsIcon icon={KeyboardIcon} /></Toggle>
        </GlassButtonGroup>
        <Readout />
      </div>
      <div data-tauri-drag-region className="flex items-center justify-end gap-2">
        <div className="max-[1260px]:hidden"><GlassButtonGroup aria-label="Panneaux">
          <Toggle on={library} label="Bibliothèque (Y)" onClick={COMMANDS.library}><HugeiconsIcon icon={PanelLeftIcon} /></Toggle>
          <Toggle on={editor} label="Éditeur (E)" onClick={() => set((s) => ({ editor: !s.editor }))}><HugeiconsIcon icon={PanelBottomIcon} /></Toggle>
          <Toggle on={inspector} label="Inspecteur (I)" onClick={COMMANDS.inspector}><HugeiconsIcon icon={PanelRightIcon} /></Toggle>
        </GlassButtonGroup></div>
        <div className="max-[1260px]:hidden"><GlassButtonGroup aria-label="Diffusion">
          <GlassButtonGroupItem aria-label="Mode live" title="Mode live" aria-pressed={onAir} onClick={COMMANDS.live} className={onAir ? 'text-[var(--red)]' : ''}><HugeiconsIcon icon={LiveStreaming02Icon} /></GlassButtonGroupItem>
        </GlassButtonGroup></div>
        <GlassActionButton material="tinted" className="bg-[#0a6fe8] text-white" pendingLabel="Export…" successLabel="Exporté" resetAfter={2500} icon={<HugeiconsIcon icon={Download04Icon} />} onAction={exportWav} disabled={busy} title={combo('Exporter en WAV (Ctrl R)')}>Exporter</GlassActionButton>
        {native && <WindowControls />}
      </div>
    </header>
  )
}

/** Les boutons de fenêtre de Windows, à leur place habituelle. */
export function WindowControls() {
  return macApp ? null : <OwnControls />
}
function OwnControls() {
  const w = getCurrentWindow()
  const [full, setFull] = useState(false)
  useEffect(() => {
    const read = () => void w.isMaximized().then(setFull)
    read()
    const off = w.onResized(read)
    return () => void off.then((stop) => stop())
  }, [w])
  const button = (label: string, path: string, run: () => Promise<void>, close = false) => (
    <GlassButtonGroupItem aria-label={label} title={label} onClick={() => void run()} className={close ? 'hover:text-[var(--red)]' : ''}>
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>
    </GlassButtonGroupItem>
  )
  return (
    <GlassButtonGroup aria-label="Fenêtre">
      {button('Réduire', 'M1.5 6h9', () => w.minimize())}
      {full ? button('Restaurer', 'M1.5 4.5h6v6h-6zM4.5 4.5v-3h6v6h-3', () => w.toggleMaximize()) : button('Agrandir', 'M2 2h8v8H2z', () => w.toggleMaximize())}
      {button('Fermer', 'M2 2l8 8M10 2l-8 8', () => w.close(), true)}
    </GlassButtonGroup>
  )
}

/**
 * Le bord de la fenêtre, dessiné par Gwerr : un filet clair qui accroche la lumière en haut, sombre en bas, au rayon des
 * coins de Windows 11. Plein écran, il disparaît ; en arrière-plan, les boutons de fenêtre s'effacent un peu.
 */
export function WindowFrame() {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const w = getCurrentWindow()
    const read = () => void w.isMaximized().then(setFull)
    read()
    const offs = [w.onResized(read), w.onFocusChanged(({ payload }) => void document.documentElement.toggleAttribute('data-idle', !payload))]
    return () => offs.forEach((off) => void off.then((stop) => stop()))
  }, [])
  return full ? null : <div aria-hidden className="window-frame" />
}
