import { AlertCircleIcon, PuzzleIcon, Add01Icon, AudioWave01Icon, Cancel01Icon, DrumIcon, FolderMusicIcon, GuitarIcon, Mic01Icon, MusicNote03Icon, Search01Icon, VolumeHighIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { engine, native } from '@/lib/engine'
import { importAudio, tooMany } from '@/project/actions'
import { PRESETS } from '@/project/presets'
import { addPreset, addSound, useStore } from '@/project/store'
import { scan, useRack } from '@/project/plugins'
import { useTask } from '@/project/tasks'
import { whisper } from '@/lib/say'
import { presetMenu, soundMenu } from './menus'
import { matches, pluginMenu, placePlugin } from './Plugins'

const ICONS: Record<string, IconSvgElement> = { drums: DrumIcon, guitar: GuitarIcon, voice: Mic01Icon }
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const DRAG = { sound: 'application/x-gwerr-sound', preset: 'application/x-gwerr-preset', plugin: 'application/x-gwerr-plugin' }
const full = (added: boolean, name: string) => (added ? whisper(`${name} : piste ajoutée`) : tooMany())

function Row({ icon, name, color, onPlay, onAdd, onMenu, drag }: { onMenu: (e: MouseEvent) => void; icon: IconSvgElement; name: string; color?: string; onPlay?: () => void; onAdd: () => void; drag: [string, string] }) {
  return (
    <li
      draggable onDragStart={(e: DragEvent) => { e.dataTransfer.setData(drag[0], drag[1]); e.dataTransfer.effectAllowed = 'copy' }}
      onDoubleClick={onPlay && onAdd} onContextMenu={onMenu}
      className="group flex h-8 items-center gap-2 rounded-lg pr-1 pl-2 hover:bg-fill focus-within:bg-fill"
    >
      <button type="button" onClick={onPlay ?? ((e) => { if (e.detail < 2) onAdd() })} aria-label={onPlay ? `Écouter ${name}` : `Ajouter une piste ${name}`} className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left">
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.8} style={{ color: color ?? 'var(--accent)' }} className="shrink-0" />
        <span className="truncate">{name}</span>
      </button>
      <button type="button" onClick={(e) => { if (e.detail < 2) onAdd() }} onDoubleClick={(e) => e.stopPropagation()} aria-label={`Ajouter ${name} au projet`} title="Ajouter au projet" className="grid size-6 shrink-0 place-items-center rounded-full text-label-2 opacity-0 group-hover:opacity-100 hover:bg-fill-strong hover:text-label focus-visible:opacity-100">
        <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2.2} />
      </button>
    </li>
  )
}

const Group = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section aria-label={title}>
    <header className="flex h-7 items-center justify-between px-2">
      <h3 className="text-sub font-semibold text-label-2">{title}</h3>
      {action}
    </header>
    <ul>{children}</ul>
  </section>
)

export function Library() {
  const [query, setQuery] = useState('')
  const sounds = useStore((s) => s.sounds)
  const find = fold(query.trim())
  const match = (name: string) => !find || fold(name).includes(find)
  const all = Object.values(sounds).filter((s) => match(s.name))
  const shelf = useRack((s) => s.shelf)
  const busy = useTask((s) => !!s.task)
  const plugins = shelf?.plugins.filter((p) => matches(p, query.trim())) ?? []
  const presets = PRESETS.filter((p) => match(p.name))
  const factory = all.filter((s) => s.factory)
  const files = all.filter((s) => !s.factory)
  return (
    <aside aria-label="Bibliothèque" className="material flex h-full flex-col rounded-[22px]">
      <div className="p-3 pb-2">
        <label className="flex h-8 items-center gap-2 rounded-full bg-fill px-3 focus-within:outline-2 focus-within:outline-[var(--focus)]">
          <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={2} className="text-label-2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setQuery('') }} placeholder="Rechercher" aria-label="Rechercher un son" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-label-2" />
          {query && <button type="button" aria-label="Effacer la recherche" onClick={() => setQuery('')} className="text-label-2"><HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.4} /></button>}
        </label>
      </div>
      <div className="scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3">
        {presets.length > 0 && (
          <Group title="Instruments">
            {presets.map((p) => <Row key={p.id} icon={ICONS[p.id] ?? MusicNote03Icon} color={`var(--${p.color})`} name={p.name} drag={[DRAG.preset, p.id]} onMenu={(e) => presetMenu(e, p.id)} onAdd={() => full(!!addPreset(p), p.name)} />)}
          </Group>
        )}
        {native && (plugins.length > 0 || !find) && (
          <Group title="Plugins VST" action={<button type="button" disabled={busy} onClick={() => void scan()} className="rounded-full px-2 py-0.5 text-sub font-medium text-accent hover:bg-fill disabled:opacity-50">Chercher</button>}>
            {plugins.map((p) => <Row key={p.class} icon={p.blocked ? AlertCircleIcon : p.instrument ? MusicNote03Icon : PuzzleIcon} color={p.blocked ? 'var(--orange)' : undefined} name={p.name} drag={[DRAG.plugin, p.class]} onMenu={(e) => pluginMenu(e, p)} onAdd={() => placePlugin(p)} />)}
            {plugins.length === 0 && <li className="px-2 py-1.5 text-sub text-label-2">{shelf?.scanned ? 'Aucun VST3 trouvé sur ce PC.' : 'Instruments et effets VST3 de ce PC.'}</li>}
          </Group>
        )}
        {factory.length > 0 && (
          <Group title="Percussions">
            {factory.map((s) => <Row key={s.id} icon={VolumeHighIcon} name={s.name} drag={[DRAG.sound, s.id]} onMenu={(e) => soundMenu(e, s)} onPlay={() => engine.audition(s.id)} onAdd={() => full(!!addSound(s), s.name)} />)}
          </Group>
        )}
        {(files.length > 0 || !find) && (
          <Group title="Mes fichiers" action={<button type="button" onClick={() => void importAudio()} className="rounded-full px-2 py-0.5 text-sub font-medium text-accent hover:bg-fill">Importer…</button>}>
            {files.map((s) => <Row key={s.id} icon={AudioWave01Icon} name={s.name} drag={[DRAG.sound, s.id]} onMenu={(e) => soundMenu(e, s)} onPlay={() => engine.audition(s.id)} onAdd={() => full(!!addSound(s), s.name)} />)}
            {files.length === 0 && (
              <li className="flex items-center gap-2.5 px-2 py-1.5 text-sub text-label-2">
                <HugeiconsIcon icon={FolderMusicIcon} size={16} strokeWidth={1.8} className="shrink-0" />
                WAV, MP3, FLAC, OGG ou M4A
              </li>
            )}
          </Group>
        )}
        {find && !all.length && !presets.length && !plugins.length && <p className="px-3 py-8 text-center text-label-2">Aucun résultat pour « {query.trim()} »</p>}
      </div>
    </aside>
  )
}
