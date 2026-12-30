/** Ce qui veille autour de l'app : la fermeture, les pannes, la carte son, une deuxième fenêtre, les fichiers lâchés n'importe où. */
import { getCurrentWindow } from '@tauri-apps/api/window'
import { toast } from '@ui-sdk/react/toast'
import { dropFiles, mayLeave } from '@/project/actions'
import { describe } from '@/project/describe'
import { fontsOf } from '@/project/fonts'
import { claimSession, dropSession, get, keepSession, missingSounds, onHistory, onUnkept, set, useStore } from '@/project/store'
import { useTask } from '@/project/tasks'
import { engine, native, onRefusal } from './engine'
import { cancelled } from './explain'
import { tidyShelf } from './preview'
import { done, fail, tell, warn, whisper } from './say'
import { ctrl } from '@/lib/mac'

/** Les touches par lesquelles un navigateur rechargerait ou quitterait la page. */
const RELOAD = (e: KeyboardEvent) => e.key === 'F5' || (ctrl(e) && e.shiftKey && e.key.toLowerCase() === 'r')
/** Celles qui ouvriraient imprimer, chercher, enregistrer la page. */
const BROWSER = (e: KeyboardEvent) => ctrl(e) && !e.altKey && /^[spfgju]$/i.test(e.key)

/** Deux fenêtres écriraient l'une par-dessus l'autre : une seule tient la session, jusqu'à sa fermeture. */
let asked = false
function own() {
  if (asked) return
  asked = true
  const take = () => {
    claimSession()
    void tidyShelf(new Set([...missingSounds(get().project, {}), ...fontsOf(get().project), ...Object.keys(get().sounds)]))
    return new Promise<void>(() => {})
  }
  if (!navigator.locks) return void take()
  let warned = false
  // Une page qu'on recharge met un instant à lâcher la session : on attend un peu avant d'accuser une autre fenêtre.
  const timer = setTimeout(() => {
    warned = true
    warn('Gwerr est déjà ouvert ailleurs', 'Garde une seule fenêtre. Ici, pense à enregistrer : rien n’est gardé automatiquement.')
  }, 2_500)
  void navigator.locks.request('gwerr', () => {
    clearTimeout(timer)
    if (warned) done('L’autre fenêtre est fermée', { description: 'Ton travail est de nouveau gardé automatiquement ici.' })
    return take()
  })
}

export function guard(): () => void {
  const offs: (() => void)[] = []
  const on = <K extends keyof WindowEventMap>(name: K, f: (e: WindowEventMap[K]) => void, options?: AddEventListenerOptions) => {
    window.addEventListener(name, f, options)
    offs.push(() => window.removeEventListener(name, f, options))
  }

  /* Partir. */
  if (native) {
    const w = getCurrentWindow()
    const off = w.onCloseRequested(async (e) => {
      try {
        if (!(await mayLeave('quit'))) return e.preventDefault()
        // Tout est enregistré, ou l'utilisateur a choisi d'abandonner.
        if (get().dirty) dropSession()
        else keepSession()
      } catch (error) {
        // Une panne ici ne doit jamais enfermer quelqu'un dans la fenêtre.
        console.error(error)
      }
    })
    offs.push(() => void off.then((stop) => stop()))
  } else {
    let armed = true
    // Le rechargement automatique du développement garde la session : rien à demander.
    import.meta.hot?.on('vite:beforeFullReload', () => { armed = false; keepSession() })
    on('beforeunload', (e) => { if (armed && (get().dirty || get().recording || useTask.getState().task)) e.preventDefault() })
  }
  on('pagehide', keepSession)
  document.addEventListener('visibilitychange', keepSession)
  offs.push(() => document.removeEventListener('visibilitychange', keepSession))

  /* Les gestes du navigateur n'ont rien à faire dans un studio. */
  on('keydown', (e) => { if (BROWSER(e) || (native && RELOAD(e))) e.preventDefault() })
  on('contextmenu', (e) => { if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault() })
  on('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
  on('drop', (e) => {
    const list = [...(e.dataTransfer?.files ?? [])]
    if (!list.length) return
    // L'arrangement a pu le prendre, avec l'endroit exact.
    if (e.defaultPrevented) return
    e.preventDefault()
    void dropFiles(list)
  })

  /* Les pannes qu'aucun code n'attendait : dites une fois, sans jargon, travail à l'abri. */
  const broke = (e: unknown) => {
    if (cancelled(e) || /ResizeObserver/.test(String(e))) return
    keepSession()
    fail('Un imprévu, mais ton travail est gardé', e, undefined, 'panne')
  }
  on('error', (e) => broke(e.error ?? e.message))
  on('unhandledrejection', (e) => broke(e.reason))
  onRefusal((e) => fail('Le son ne suit plus ce que tu vois', e, { label: 'Relancer le son', run: engine.restart }, 'son'))
  onUnkept((e) => fail('Ton travail n’est plus gardé automatiquement', e, undefined, 'session'))
  onHistory((what, from, to) => {
    if (what === 'none') return get().recording ? tell('Une prise est en cours', 'Annuler attend qu’elle soit finie.') : whisper('Rien à annuler')
    whisper(`${what === 'undo' ? 'Annulé' : 'Rétabli'} : ${describe(from, to)}`)
  })

  /* Le son : une carte débranchée ou un moteur tombé se voient tout de suite, et leur retour aussi. */
  let known: string | null = null
  const listen = async () => {
    const trouble = await engine.trouble().catch(() => null)
    if (trouble === known) return
    known = trouble
    if (!trouble) return void (toast.dismiss('son'), done('Le son est revenu', { id: 'son' }))
    alarm(trouble)
  }
  const alarm = (trouble: string) => {
    const down = trouble.includes('arrêté')
    toast.warning(down ? 'Le son s’est arrêté' : 'Problème de carte son', { id: 'son', duration: Infinity, description: down ? 'Ton projet n’a rien.' : trouble, action: down ? { label: 'Relancer', onAction: () => void engine.restart().catch((e) => fail('Le son ne repart pas', e, undefined, 'son')) } : { label: 'Audio et MIDI', onAction: () => set({ settings: true }) } })
  }
  const watch = setInterval(() => void listen(), 2_000)
  offs.push(() => clearInterval(watch))

  /* Le nom du projet dans la barre des tâches. */
  const title = () => {
    const { project, dirty } = get()
    const t = `${dirty ? '• ' : ''}${project.name} – Gwerr`
    if (t === document.title) return
    document.title = t
    if (native) void getCurrentWindow().setTitle(t).catch(() => {})
  }
  title()
  offs.push(useStore.subscribe(title))

  own()
  return () => offs.forEach((off) => off())
}
