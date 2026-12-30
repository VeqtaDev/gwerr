import { Add01Icon, FolderOpenIcon, MoreHorizontalIcon, Settings02Icon, UserCircleIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import logo from '@/assets/logo.svg'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from '@/components/liquid-glass'
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuSeparator, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu'
import { Card, Cover, PlayButton } from '@/components/gwerr/Cover'
import { coverOf } from '@/community/api'
import { community, refreshAccount, signIn, useAccount } from '@/community'
import { engine, native, type Card as FileCard } from '@/lib/engine'
import { fail } from '@/lib/say'
import { forget, newProject, openProject, replacing, reveal } from '@/project/actions'
import { demoProject } from '@/project/demo'
import { unpack } from '@/project/file'
import { set, useStore } from '@/project/store'
import { projectEnd, type Project } from '@/project/types'
import { CommunityView } from './Community'
import { cardMenu, currentMenu, homeMenu } from './menus'
import { PublishDialog } from './Publish'
import { WindowControls } from './Toolbar'
import { combo } from '@/lib/mac'

export type Mine = { path: string; modified: number; from: number; project: Project }
const TABS = [{ value: 'mine' as const, label: 'Mes projets' }, { value: 'community' as const, label: 'Communauté' }]

const days = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' })
export function ago(ms: number) {
  const m = (ms - Date.now()) / 60_000
  if (m > -1) return 'à l’instant'
  if (m > -60) return days.format(Math.round(m), 'minute')
  if (m > -1_440) return days.format(Math.round(m / 60), 'hour')
  if (m > -43_200) return days.format(Math.round(m / 1_440), 'day')
  return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}
export const lasts = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
export const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-x-5 gap-y-7'

function Projects({ list, onPublish }: { list: Mine[] | null; onPublish: (m: Mine) => void }) {
  const current = useStore((s) => s.project)
  const path = useStore((s) => s.path)
  const dirty = useStore((s) => s.dirty)
  const resume = dirty && projectEnd(current) > 0
  if (!list) return null
  if (!list.length && !resume)
    return (
      <div className="grid h-full place-items-center pb-20">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <h2 className="text-title font-semibold">Ton premier morceau commence ici</h2>
          <p className="text-label-2">Tes projets s’affichent sur cette page dès que tu les enregistres, avec un extrait à écouter.</p>
          <div className="flex gap-2">
            <GlassButton onClick={() => void replacing(() => newProject())}>Nouveau projet</GlassButton>
            <GlassButton onClick={() => void replacing(() => newProject(demoProject()))}>Ouvrir l’exemple</GlassButton>
          </div>
        </div>
      </div>
    )
  const shown = resume ? list.filter((m) => m.path !== path) : list
  return (
    <ul className={GRID}>
      {resume && (
        <Card
          title={current.name} detail="Modifications non enregistrées" openLabel={`Reprendre ${current.name}`} onOpen={() => set({ screen: 'studio' })} onMenu={currentMenu}
          cover={<Cover className="h-[158px]" cover={coverOf(current)} bpm={current.bpm} from={0} />}
          badge={<span className="rounded-full bg-[#0a6fe8] px-2.5 py-1 text-sub font-semibold text-white">En cours</span>}
        />
      )}
      {shown.map((m) => (
        <Card
          key={m.path} title={m.project.name} openLabel={`Ouvrir ${m.project.name}`} onOpen={() => void openProject(m.path)} onMenu={(e) => cardMenu(e, m.path, m.project.name, projectEnd(m.project) > 0, () => onPublish(m))}
          detail={<>{ago(m.modified)} · {lasts((projectEnd(m.project) * 60) / m.project.bpm)} · {Math.round(m.project.bpm)} BPM</>}
          cover={<Cover className="h-[158px]" cover={coverOf(m.project)} player={m.path} bpm={m.project.bpm} from={m.from} />}
          play={projectEnd(m.project) > 0 && <PlayButton id={m.path} name={m.project.name} source={() => engine.preview(m.path)} />}
          badge={
            <GlassMenu>
              <GlassMenuTrigger asChild>
                <button type="button" aria-label={`Actions pour ${m.project.name}`} title="Plus d’actions" className="material pointer-events-auto grid size-8 place-items-center rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[open]:opacity-100"><HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={2.2} /></button>
              </GlassMenuTrigger>
              <GlassMenuContent className="min-w-52" align="end">
                <GlassMenuItem onSelect={() => onPublish(m)}>Publier…</GlassMenuItem>
                {native ? <GlassMenuItem onSelect={() => reveal(m.path)}>Voir le fichier</GlassMenuItem> : <GlassMenuItem onSelect={() => void forget(m.path)}>Retirer de l’accueil</GlassMenuItem>}
              </GlassMenuContent>
            </GlassMenu>
          }
        />
      ))}
    </ul>
  )
}

function AccountMenu() {
  const me = useAccount((s) => s.me)
  return (
    <GlassMenu>
      <GlassMenuTrigger asChild>
        <GlassButtonGroupItem aria-label="Compte" title={me?.name ?? 'Compte'}><HugeiconsIcon icon={UserCircleIcon} /></GlassButtonGroupItem>
      </GlassMenuTrigger>
      <GlassMenuContent className="min-w-52" align="end">
        {me ? (
          <>
            <GlassMenuItem disabled>{me.name ?? me.email}</GlassMenuItem>
            <GlassMenuSeparator />
            <GlassMenuItem onSelect={() => void community().then((c) => c?.signOut()).then(refreshAccount)}>Se déconnecter</GlassMenuItem>
          </>
        ) : (
          <GlassMenuItem onSelect={() => void signIn()}>Se connecter…</GlassMenuItem>
        )}
      </GlassMenuContent>
    </GlassMenu>
  )
}

export function Home() {
  const tab = useStore((s) => s.home)
  const [cards, setCards] = useState<FileCard[] | null>(null)
  const [publishing, setPublishing] = useState<Mine | null>(null)
  const [open, setOpen] = useState<boolean | null>(null)
  const refresh = useCallback(() => void engine.projects(useStore.getState().recent).then(setCards).catch((e) => { setCards((c) => c ?? []); fail('Tes projets ne s’affichent pas', e, undefined, 'accueil') }), [])
  useEffect(() => {
    refresh()
    void community().then((c) => { setOpen(!!c); void refreshAccount().catch(() => {}) })
    // Un fichier ajouté dans le dossier apparaît quand on revient à la fenêtre.
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  const list = useMemo(() => cards && cards.flatMap((c): Mine[] => { const project = unpack(c.content, []); return project ? [{ path: c.path, modified: c.modified, from: c.from, project }] : [] }), [cards])
  return (
    <section aria-label="Accueil" onContextMenu={homeMenu} className="absolute inset-0 bg-canvas">
      <div className="scroll absolute inset-0 overflow-y-auto px-8 pt-[84px] pb-10" style={{ '--bar-top': '68px' } as never}>
        {tab === 'mine' ? <Projects list={list} onPublish={setPublishing} /> : <CommunityView open={open} onPublish={() => set({ home: 'mine' })} onDownloaded={refresh} />}
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[8] h-16" style={{ background: 'linear-gradient(var(--canvas) 8%, color-mix(in srgb, var(--canvas) 72%, transparent) 62%, transparent)' }} />
      <header data-tauri-drag-region className="absolute inset-x-0 top-0 z-30 grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 pr-[calc(12px+var(--window-end))] pl-[calc(12px+var(--window-start))]">
        <h1 data-tauri-drag-region className="flex items-center gap-2.5 pl-5 text-title font-semibold">
          <img src={logo} alt="" width={36} height={36} className="pointer-events-none" />
          Gwerr
        </h1>
        <GlassTabs aria-label="Accueil" options={TABS} value={tab} onValueChange={(home) => set({ home })} />
        <div data-tauri-drag-region className="flex items-center justify-end gap-2">
          <GlassButtonGroup aria-label="Réglages">
            {open && <AccountMenu />}
            <GlassButtonGroupItem aria-label="Audio et MIDI" title="Audio et MIDI" onClick={() => set({ settings: true })}><HugeiconsIcon icon={Settings02Icon} /></GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="Ouvrir un fichier" title={combo('Ouvrir un fichier (Ctrl O)')} onClick={() => void openProject()}><HugeiconsIcon icon={FolderOpenIcon} /></GlassButtonGroupItem>
          </GlassButtonGroup>
          <GlassButton material="tinted" className="bg-[#0a6fe8] text-white" icon={<HugeiconsIcon icon={Add01Icon} />} onClick={() => void replacing(() => newProject())}>Nouveau</GlassButton>
          {native && <WindowControls />}
        </div>
      </header>
      {publishing && <PublishDialog mine={publishing} open={!!open} onClose={() => setPublishing(null)} />}
    </section>
  )
}
