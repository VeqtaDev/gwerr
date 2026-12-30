import { AlertCircleIcon, PuzzleIcon, Add01Icon, ArrowRight01Icon, AudioWave01Icon, Cancel01Icon, DrumIcon, FolderMusicIcon, GuitarIcon, Mic01Icon, MusicNote03Icon, PlayIcon, Search01Icon, StopIcon, VolumeHighIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { native } from '@/lib/engine'
import { importAudio, tooMany } from '@/project/actions'
import { fontPresets, importFont, onFontAdded, originOf, useFonts } from '@/project/fonts'
import { fits, giveTo, hasMine, listen, listenTo, setMine, stopListening, toggleListen, useListen } from '@/project/listen'
import { GROUPS, PRESETS, type Preset } from '@/project/presets'
import { addPreset, addSound, useStore } from '@/project/store'
import { scan, useRack } from '@/project/plugins'
import { useTask } from '@/project/tasks'
import type { Sound } from '@/project/types'
import { whisper } from '@/lib/say'
import { fontMenu, presetMenu, SOUND_GROUPS, soundMenu } from './menus'
import { matches, pluginMenu, placePlugin } from './Plugins'
import { ctrl, mac } from '@/lib/mac'

const ICONS: Record<string, IconSvgElement> = { guitar: GuitarIcon, voice: Mic01Icon }
const iconOf = (p: Preset) => ICONS[p.id] ?? (p.group === 'drums' || p.color === 'orange' ? DrumIcon : p.id.startsWith('guitar') ? GuitarIcon : MusicNote03Icon)
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const DRAG = { sound: 'application/x-gwerr-sound', preset: 'application/x-gwerr-preset', plugin: 'application/x-gwerr-plugin' }
const full = (added: boolean, name: string) => (added ? whisper(`${name} : piste ajoutée`) : tooMany())
const addSoundTrack = (s: Sound) => full(!!addSound(s), s.name)
const addPresetTrack = (p: Preset) => full(!!addPreset(p), p.name)

/** Un clic écoute, deux clics ajoutent. Sans écoute possible, un clic ajoute. */
function Row({ id, icon, name, color, onPlay, onAdd, onMenu, drag, first }: { id: string; onMenu: (e: MouseEvent) => void; icon: IconSvgElement; name: string; color?: string; onPlay?: () => void; onAdd: () => void; drag: [string, string]; first?: boolean }) {
  const chosen = useListen((s) => s.tried?.key === id)
  const playing = useListen((s) => s.playing && s.tried?.key === id)
  const none = useListen((s) => !s.tried)
  const keys = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' && !ctrl(e)) { e.preventDefault(); if (!e.repeat) onAdd() }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    e.stopPropagation()
    // D'une ligne à l'autre, d'une famille ouverte à l'autre : on compare sans quitter le clavier.
    const all = [...e.currentTarget.closest('[data-library]')!.querySelectorAll<HTMLButtonElement>('[data-row]')]
    const next = all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]
    next?.focus()
    next?.scrollIntoView({ block: 'nearest' })
    if (next?.dataset.row === 'listen') next.click()
  }
  return (
    <li
      draggable onDragStart={(e: DragEvent) => { e.dataTransfer.setData(drag[0], drag[1]); e.dataTransfer.effectAllowed = 'copy' }}
      onDoubleClick={onPlay && onAdd} onContextMenu={onMenu}
      className={`group flex h-8 items-center gap-2 rounded-lg pr-1 pl-2 ${chosen ? 'bg-fill-strong' : 'hover:bg-fill focus-within:bg-fill'}`}
    >
      <button type="button" data-row={onPlay ? 'listen' : 'add'} tabIndex={chosen || (none && first) ? 0 : -1} aria-current={chosen || undefined} onKeyDown={keys} onClick={onPlay ? (e) => { if (e.detail < 2) onPlay() } : (e) => { if (e.detail < 2) onAdd() }} aria-label={onPlay ? `Écouter ${name}` : `Ajouter une piste ${name}`} title={onPlay ? `${name}\nClic : écouter. Double-clic : ajouter.` : name} className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left">
        <HugeiconsIcon icon={playing ? VolumeHighIcon : icon} size={16} strokeWidth={1.8} style={{ color: color ?? 'var(--accent)' }} className="shrink-0" />
        <span className={`truncate ${chosen ? 'font-medium' : ''}`}>{name}</span>
      </button>
      <button type="button" tabIndex={-1} onClick={(e) => { if (e.detail < 2) onAdd() }} onDoubleClick={(e) => e.stopPropagation()} aria-label={`Ajouter ${name} au projet`} title="Ajouter au projet" className={`grid size-6 shrink-0 place-items-center rounded-full text-label-2 group-hover:opacity-100 hover:bg-fill-strong hover:text-label focus-visible:opacity-100 ${chosen ? '' : 'opacity-0'}`}>
        <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2.2} />
      </button>
    </li>
  )
}

/** Ce qui est déplié, gardé d'une fois sur l'autre. */
const FOLDS = 'gwerr:familles'
const readFolds = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(FOLDS) ?? '{}') ?? {} } catch { return {} } }

function Group({ id, title, count, open, onToggle, action, onMenu, children }: { id: string; title: string; count?: number; open: boolean; onToggle: () => void; action?: ReactNode; onMenu?: (e: MouseEvent) => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)
  return (
    <section ref={box} aria-label={title} data-group={id}>
      <header onContextMenu={onMenu} className="flex h-7 items-center rounded-lg pr-1 hover:bg-fill">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-full min-w-0 flex-1 items-center gap-1 rounded-lg px-1 text-left text-sub font-semibold text-label-2">
          <HugeiconsIcon icon={ArrowRight01Icon} size={12} strokeWidth={2.6} className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
          <span className="truncate">{title}</span>
          {count !== undefined && !open && <span className="ml-auto pr-1 font-normal tabular-nums">{count}</span>}
        </button>
        {action}
      </header>
      {open && <ul>{children}</ul>}
    </section>
  )
}
const LINK = 'shrink-0 rounded-full px-2 py-0.5 text-sub font-medium text-accent hover:bg-fill-strong disabled:opacity-50'

const PILL = 'h-8 w-full truncate rounded-full bg-fill-strong px-3 font-medium'
/** Ce qu'on est en train d'essayer, et ce qu'on peut en faire. */
function Trying() {
  const { tried, playing, mine } = useListen()
  const track = useStore((s) => s.project.tracks.find((t) => t.id === s.track))
  // Relu quand on change de clip : ses notes servent peut-être d'essai.
  useStore((s) => s.open)
  if (!tried) return <p className="border-t border-separator px-4 py-3 text-sub text-label-2">Clique sur un son pour l’écouter, double-clique pour l’ajouter.</p>
  const p = tried.preset
  const own = !!p && p.group !== 'input' && hasMine(p)
  return (
    <section aria-label="Essai" className="flex flex-col gap-2.5 border-t border-separator p-3">
      <div className="flex items-center gap-2">
        <button type="button" disabled={p?.group === 'input'} onClick={toggleListen} aria-label={playing ? `Arrêter ${tried.name}` : `Réécouter ${tried.name}`} className="grid size-8 shrink-0 place-items-center rounded-full bg-fill-strong text-accent disabled:opacity-40">
          <HugeiconsIcon icon={playing && p ? StopIcon : PlayIcon} size={15} strokeWidth={2.2} />
        </button>
        <span className="min-w-0 flex-1 truncate font-medium" title={tried.name}>{tried.name}</span>
      </div>
      {p && p.group !== 'input' && (
        <label className={`flex items-center gap-2 text-sub ${own ? 'text-label' : 'text-label-2'}`} title={own ? undefined : 'Choisis une piste qui a déjà des notes du même genre.'}>
          <input type="checkbox" checked={mine} disabled={!own && !mine} onChange={(e) => setMine(e.target.checked)} className="size-3.5 accent-[var(--accent)]" />
          Écouter avec mes notes
        </label>
      )}
      <div className="flex flex-col gap-1.5">
        {p && track && fits(track, p) && originOf(track.instrument)?.id !== p.id && <button type="button" onClick={() => giveTo(track, p)} title={`Remplacer l’instrument de « ${track.name} », en gardant ses clips`} className={PILL}>Mettre sur « {track.name} »</button>}
        <button type="button" onClick={(e) => { if (e.detail < 2) { if (p) addPresetTrack(p); else addSoundTrack(tried.sound!) } }} className={PILL}>Nouvelle piste</button>
      </div>
    </section>
  )
}

export function Library() {
  const [query, setQuery] = useState('')
  const [folds, setFolds] = useState(readFolds)
  const sounds = useStore((s) => s.sounds)
  const fonts = Object.values(useFonts((s) => s.fonts)).filter((f) => f.mine)
  const find = fold(query.trim())
  const match = (name: string) => !find || fold(name).includes(find)
  const all = Object.values(sounds).filter((s) => match(s.name))
  const shelf = useRack((s) => s.shelf)
  const busy = useTask((s) => !!s.task)
  const plugins = shelf?.plugins.filter((p) => matches(p, query.trim())) ?? []
  const files = all.filter((s) => !s.factory)
  useEffect(() => stopListening, [])
  const toggle = (id: string, open: boolean) => setFolds((f) => {
    const next = { ...f, [id]: open }
    localStorage.setItem(FOLDS, JSON.stringify(next))
    return next
  })
  useEffect(() => onFontAdded((id) => {
    setQuery('')
    toggle(`font:${id}`, true)
    requestAnimationFrame(() => document.querySelector(`[data-group="${CSS.escape(`font:${id}`)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }), [])
  // Une recherche déplie tout ce qu'elle trouve.
  const group = (id: string, usual = false) => { const open = !!find || (folds[id] ?? usual); return { id, open, onToggle: () => toggle(id, !open) } }

  let first = true
  const lead = () => first && !(first = false)
  const preset = (p: Preset) => <Row key={p.id} id={p.id} first={lead()} icon={iconOf(p)} color={`var(--${p.color})`} name={p.name} drag={[DRAG.preset, p.id]} onMenu={(e) => presetMenu(e, p)} onPlay={p.group === 'input' ? undefined : () => void listen(p)} onAdd={() => addPresetTrack(p)} />
  const sound = (s: Sound) => <Row key={s.id} id={s.id} icon={s.factory ? DrumIcon : AudioWave01Icon} name={s.name} drag={[DRAG.sound, s.id]} onMenu={(e) => soundMenu(e, s)} onPlay={() => listenTo(s)} onAdd={() => addSoundTrack(s)} />
  const families = GROUPS.map((g) => ({ ...g, list: PRESETS.filter((p) => p.group === g.id && (match(p.name) || (!!find && fold(g.name).includes(find)))) })).filter((g) => g.list.length)
  const banks = fonts.map((f) => ({ font: f, list: fontPresets(f).filter((p) => match(p.name) || (!!find && fold(f.name).includes(find))) })).filter((b) => b.list.length)
  const hits = SOUND_GROUPS.map((g) => ({ name: g.name, list: all.filter((s) => s.factory && g.has.test(s.id)) })).filter((g) => g.list.length)
  return (
    <aside aria-label="Bibliothèque" className="material flex h-full flex-col overflow-hidden rounded-[22px]">
      <div className="p-3 pb-2">
        <label className="flex h-8 items-center gap-2 rounded-full bg-fill px-3 focus-within:outline-2 focus-within:outline-[var(--focus)]">
          <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={2} className="text-label-2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setQuery('') }} placeholder="Rechercher" aria-label="Rechercher un son" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-label-2" />
          {query && <button type="button" aria-label="Effacer la recherche" onClick={() => setQuery('')} className="text-label-2"><HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.4} /></button>}
        </label>
      </div>
      <div data-library className="scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-3">
        {families.map((g) => <Group key={g.id} {...group(g.id, g.id === 'keys')} title={g.name} count={g.list.length}>{g.list.map(preset)}</Group>)}
        {banks.map(({ font, list }) => <Group key={font.id} {...group(`font:${font.id}`)} title={font.name} count={list.length} onMenu={(e) => fontMenu(e, font)}>{list.map(preset)}</Group>)}
        {!find && <button type="button" disabled={busy} onClick={() => void importFont()} title="Des centaines d’instruments dans un seul fichier .sf2" className="flex h-8 shrink-0 items-center gap-2.5 rounded-lg px-2 text-left font-medium text-accent hover:bg-fill disabled:opacity-50"><HugeiconsIcon icon={Add01Icon} size={15} strokeWidth={2.2} />Ajouter une soundfont…</button>}
        {native && !mac && (plugins.length > 0 || !find) && (
          <Group {...group('vst', true)} title="Plugins VST" count={plugins.length} action={<button type="button" disabled={busy} onClick={() => void scan()} className={LINK}>Chercher</button>}>
            {plugins.map((p) => <Row key={p.class} id={p.class} icon={p.blocked ? AlertCircleIcon : p.instrument ? MusicNote03Icon : PuzzleIcon} color={p.blocked ? 'var(--orange)' : undefined} name={p.name} drag={[DRAG.plugin, p.class]} onMenu={(e) => pluginMenu(e, p)} onAdd={() => placePlugin(p)} />)}
            {plugins.length === 0 && <li className="px-2 py-1.5 text-sub text-label-2">{shelf?.scanned ? 'Aucun VST3 trouvé sur ce PC.' : 'Instruments et effets VST3 de ce PC.'}</li>}
          </Group>
        )}
        {hits.map((g) => <Group key={g.name} {...group(`son:${g.name}`)} title={g.name} count={g.list.length}>{g.list.map(sound)}</Group>)}
        {(files.length > 0 || !find) && (
          <Group {...group('files', true)} title="Mes fichiers" count={files.length} action={<button type="button" onClick={() => void importAudio()} className={LINK}>Importer…</button>}>
            {files.map(sound)}
            {files.length === 0 && (
              <li className="flex items-center gap-2.5 px-2 py-1.5 text-sub text-label-2">
                <HugeiconsIcon icon={FolderMusicIcon} size={16} strokeWidth={1.8} className="shrink-0" />
                WAV, MP3, FLAC, OGG ou M4A
              </li>
            )}
          </Group>
        )}
        {find && !all.length && !families.length && !banks.length && !plugins.length && <p className="px-3 py-8 text-center text-label-2">Aucun résultat pour « {query.trim()} »</p>}
      </div>
      <Trying />
    </aside>
  )
}
