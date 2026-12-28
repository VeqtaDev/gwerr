import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { parting } from './bridge'
import { Frame, Main, said, Second, wait } from './Installer'

type Step = { at: 'ready' } | { at: 'waiting' } | { at: 'working' } | { at: 'done' } | { at: 'failed'; why: string }

/** Le même décor qu'à l'arrivée ; les dents s'éteignent une à une. */
export function Uninstaller() {
  const [about, setAbout] = useState<{ version: string; projects: string | null }>({ version: '', projects: null })
  const [step, setStep] = useState<Step>({ at: 'ready' })
  const [everything, setEverything] = useState(false)
  const [gone, setGone] = useState(0)
  const turn = useRef(0)
  const main = useRef<HTMLDivElement>(null)
  useEffect(() => { parting.about().then(setAbout, () => {}) }, [])
  // Entrée ne désinstalle pas : le bouton le plus sûr est choisi d'avance.
  useEffect(() => main.current?.querySelector<HTMLElement>('button')?.focus({ focusVisible: false } as FocusOptions), [step.at])

  async function go() {
    const mine = ++turn.current
    try {
      while (await parting.running()) {
        if (mine !== turn.current) return
        setStep({ at: 'waiting' })
        await wait(600)
      }
      if (mine !== turn.current) return
      setGone(0)
      setStep({ at: 'working' })
      let over = false
      const work = parting.go(everything).finally(() => (over = true))
      work.catch(() => {})
      // On ne sait pas où il en est : l'affichage avance, puis attend la vraie fin.
      let last = performance.now()
      for (let p = 0; p < 1;) {
        await wait(16)
        const now = performance.now()
        p = Math.min(over ? 1 : 0.9, p + (now - last) / 1300)
        last = now
        setGone(p)
        if (over) await work
      }
      await wait(250)
      setStep({ at: 'done' })
    } catch (e) {
      setStep({ at: 'failed', why: said(e) })
    }
  }
  const [title, text, buttons]: [string, string, ReactNode] =
    step.at === 'waiting' ? ['Gwerr est ouvert', 'Enregistre ton projet et ferme Gwerr. La désinstallation continue toute seule.', <Second key="a" onClick={() => { turn.current++; setStep({ at: 'ready' }) }}>Annuler</Second>]
    : step.at === 'working' ? ['Désinstallation…', 'Encore quelques secondes.', null]
    : step.at === 'done' ? ['Gwerr est parti', about.projects ? 'Tes projets t’attendent dans Documents, dossier Gwerr.' : 'Rien d’autre n’a bougé sur ton PC.', <Main key="f" onClick={parting.close}>Fermer</Main>]
    : step.at === 'failed' ? ['Gwerr est encore là', step.why, <><Second onClick={parting.close}>Fermer</Second><Main onClick={go}>Réessayer</Main></>]
    : ['Désinstaller Gwerr ?', 'Tes projets enregistrés ne sont pas touchés.', <><Second onClick={parting.close}>Garder Gwerr</Second><Main onClick={go}>Désinstaller</Main></>]
  return (
    <Frame mood={step.at === 'working' ? 'work' : step.at === 'failed' || step.at === 'done' ? 'sad' : 'rest'} progress={1 - gone}>
      <div ref={main} className="flex h-[74px] items-center justify-between gap-6">
        <div key={title} className="arrive min-w-0" role={step.at === 'failed' ? 'alert' : 'status'}>
          <h1 className="text-[26px] leading-8 font-bold tracking-[-0.02em]">{title}</h1>
          <p className="mt-1 text-[14px] leading-[19px] text-pretty text-[var(--ink-2)]">{text}</p>
        </div>
        {buttons && <div key={step.at} className="arrive flex shrink-0 gap-2.5">{buttons}</div>}
      </div>
      <div className={`flex h-12 items-center justify-between gap-6 border-t border-[rgb(20_41_10/0.18)] pt-1 text-body transition-opacity duration-300 ${step.at === 'ready' ? '' : 'invisible opacity-0'}`}>
        <span aria-hidden>{everything ? 'Tes réglages et le morceau jamais enregistré seront effacés' : 'Effacer aussi mes réglages'}</span>
        <span role="group" aria-label="Effacer aussi mes réglages et le morceau jamais enregistré"><Switch size="sm" checked={everything} onChange={setEverything} label="" theme="light" color="#14290a" /></span>
      </div>
    </Frame>
  )
}
