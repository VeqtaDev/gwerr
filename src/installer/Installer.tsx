import { useEffect, useRef, useState, type ReactNode } from 'react'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { bridge, type Setup } from './bridge'
import { Mouth, type Mood } from './Mouth'

type Step = { at: 'ready' } | { at: 'waiting' } | { at: 'working' } | { at: 'done' } | { at: 'failed'; why: string }

export const said = (e: unknown) => (typeof e === 'string' ? e : 'Quelque chose a bloqué. Réessaie, ou redémarre le PC si ça recommence.')
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function Installer() {
  const [setup, setSetup] = useState<Setup | null>(null)
  const [step, setStep] = useState<Step>({ at: 'ready' })
  const [folder, setFolder] = useState('')
  const [shortcut, setShortcut] = useState(true)
  const [progress, setProgress] = useState(0)
  const [note, setNote] = useState('')
  /** Change à chaque essai : un essai annulé ne reprend pas la main. */
  const turn = useRef(0)
  const main = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bridge.setup().then((s) => { setSetup(s); setFolder(s.folder); setShortcut(s.shortcut) }, (e) => setStep({ at: 'failed', why: said(e) }))
  }, [])
  // Entrée fait toujours l'action principale.
  useEffect(() => main.current?.querySelector<HTMLElement>('[data-main]')?.focus({ focusVisible: false } as FocusOptions), [step.at, setup])

  async function install() {
    const mine = ++turn.current
    setNote('')
    setProgress(0)
    try {
      while (await bridge.running(folder)) {
        if (mine !== turn.current) return
        setStep({ at: 'waiting' })
        await wait(600)
      }
      if (mine !== turn.current) return
      setStep({ at: 'working' })
      // La copie dure moins d'une seconde : l'affichage la suit sans la dépasser, assez lentement pour voir les dents s'allumer.
      let real = 0
      let on = true
      const shown = (async () => {
        let p = 0
        let last = performance.now()
        while (on && p < 1) {
          await wait(16)
          const now = performance.now()
          p = Math.min(real, p + (now - last) / 1300)
          last = now
          setProgress(p)
        }
      })()
      try {
        await bridge.install(folder, shortcut, (p) => (real = Math.max(real, p * 0.95)))
        real = 1
        await shown
      } finally {
        on = false
      }
      await wait(350)
      setStep({ at: 'done' })
    } catch (e) {
      setStep({ at: 'failed', why: said(e) })
    }
  }
  const open = () => bridge.launch(folder).then(bridge.close, (e) => setNote(said(e)))
  const choose = () => bridge.choose(folder).then((f) => f && setFolder(f), (e) => setNote(said(e)))

  if (!setup && step.at !== 'failed') return <Frame mood="rest" progress={0}>{null}</Frame>
  const { version, size, installed, compare } = setup ?? { version: '', size: 0, installed: null, compare: 1 }
  const mb = `${Math.ceil(size / 1_000_000)} Mo`

  const [title, text, buttons]: [string, string, ReactNode] =
    step.at === 'waiting' ? ['Gwerr est ouvert', 'Enregistre ton projet et ferme Gwerr. L’installation continue toute seule.', <Second key="a" onClick={() => { turn.current++; setStep({ at: 'ready' }) }}>Annuler</Second>]
    : step.at === 'working' ? [installed && compare > 0 ? 'Mise à jour…' : 'Installation…', 'Encore quelques secondes.', null]
    : step.at === 'done' ? ['Gwerr est prêt', shortcut ? 'Il est dans le menu Démarrer et sur le bureau.' : 'Il est dans le menu Démarrer.', <><Second onClick={bridge.close}>Fermer</Second><Main onClick={open}>Ouvrir Gwerr</Main></>]
    : step.at === 'failed' ? ['Gwerr n’est pas installé', step.why, <><Second onClick={() => setup ? setStep({ at: 'ready' }) : bridge.close()}>{setup ? 'Retour' : 'Fermer'}</Second>{setup && <Main onClick={install}>Réessayer</Main>}</>]
    : !installed ? ['Gwerr', `Version ${version}, ${mb}`, <Main key="i" onClick={install}>Installer</Main>]
    : compare > 0 ? ['Mettre à jour Gwerr', `De la ${installed} à la ${version}. Tes projets et tes réglages restent là.`, <Main key="i" onClick={install}>Mettre à jour</Main>]
    : compare === 0 ? ['Gwerr est déjà installé', `Version ${version}. Tes projets et tes réglages restent là.`, <><Second onClick={install}>Réinstaller</Second><Main onClick={open}>Ouvrir Gwerr</Main></>]
    : ['Ta version est plus récente', `La ${installed} est installée, ce fichier contient la ${version}.`, <><Second onClick={install}>Remplacer</Second><Main onClick={open}>Ouvrir Gwerr</Main></>]

  return (
    <Frame mood={step.at === 'working' ? 'work' : step.at === 'failed' ? 'sad' : 'rest'} progress={progress}>
      <div ref={main} className="flex h-[74px] items-center justify-between gap-6">
        <div key={title} className="arrive min-w-0" role={step.at === 'failed' ? 'alert' : 'status'}>
          <h1 className="text-[26px] leading-8 font-bold tracking-[-0.02em]">{title}</h1>
          <p className="mt-1 text-[14px] leading-[19px] text-pretty text-[var(--ink-2)]">{note || text}</p>
        </div>
        {step.at === 'working'
          ? <span role="progressbar" aria-label="Avancement" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="shrink-0 text-[26px] font-bold tabular-nums">{Math.round(progress * 100)} %</span>
          : <div key={step.at} className="arrive flex shrink-0 gap-2.5">{buttons}</div>}
      </div>
      {/* Une mise à jour garde le dossier et le raccourci qu'elle trouve. */}
      {!installed && setup && (
        <div className={`flex h-12 items-center justify-between gap-6 border-t border-[rgb(20_41_10/0.18)] pt-1 text-body transition-opacity duration-300 ${step.at === 'ready' ? '' : 'invisible opacity-0'}`}>
          <div className="flex min-w-0 items-center gap-1">
            <span className="truncate text-[var(--ink-2)]" title={folder} dir="rtl"><bdi dir="ltr">{folder}</bdi></span>
            <button type="button" onClick={choose} className="h-8 shrink-0 rounded-full px-2.5 font-semibold underline decoration-[rgb(20_41_10/0.35)] underline-offset-3 hover:decoration-current focus-visible:outline-[var(--ink)]">Changer</button>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <span aria-hidden>Raccourci sur le bureau</span>
            <span role="group" aria-label="Raccourci sur le bureau"><Switch size="sm" checked={shortcut} onChange={setShortcut} label="" theme="light" color="#14290a" /></span>
          </div>
        </div>
      )}
    </Frame>
  )
}

export const Main = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <GlassButton data-main="" size="lg" material="tinted" className="bg-[#14181a] text-white" onClick={onClick}>{children}</GlassButton>
export const Second = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <GlassButton size="lg" onClick={onClick}>{children}</GlassButton>

export function Frame({ mood, progress, children }: { mood: Mood; progress: number; children: ReactNode }) {
  const icon = (d: string) => <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d={d} /></svg>
  return (
    <main data-tauri-drag-region className="relative flex h-full flex-col px-8 pb-4">
      <div className="absolute top-3 right-3 z-10">
        <GlassButtonGroup aria-label="Fenêtre">
          <GlassButtonGroupItem aria-label="Réduire" title="Réduire" onClick={() => void bridge.minimize()}>{icon('M1.5 6h9')}</GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Fermer" title="Fermer" disabled={mood === 'work'} onClick={() => void bridge.close()}>{icon('M2 2l8 8M10 2l-8 8')}</GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="pointer-events-none flex min-h-0 flex-1 items-center justify-center pt-7 pb-3"><Mouth mood={mood} progress={progress} className="h-full" /></div>
      <div className="min-h-[90px]">{children}</div>
      <div aria-hidden className="window-frame" />
    </main>
  )
}
