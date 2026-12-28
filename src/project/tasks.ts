/** Une seule grosse opération à la fois : ouvrir, importer, exporter. La suivante attend son tour, et on dit pourquoi. */
import { create } from 'zustand'
import { toast } from '@ui-sdk/react/toast'
import { tell } from '@/lib/say'

type Task = { name: string; /** L'écran attend : rien ne peut être modifié pendant ce temps. */ blocking: boolean }
export const useTask = create<{ task: Task | null }>(() => ({ task: null }))
export const TASK = 'tache'

let since = 0
/** Rend `undefined` sans rien lancer si une autre opération n'est pas finie. */
export async function task<T>(name: string, run: (progress: (part: number) => void) => Promise<T>, { blocking = false, stop }: { blocking?: boolean; stop?: () => void } = {}): Promise<T | undefined> {
  const now = useTask.getState().task
  if (now) {
    // Un double-clic n'est pas une question : on ne répond qu'à une vraie deuxième demande.
    if (performance.now() - since > 600) tell(`${now.name} : encore un instant`, now.name === name ? 'C’est déjà en cours.' : `« ${name} » pourra commencer juste après.`)
    return
  }
  since = performance.now()
  useTask.setState({ task: { name, blocking } })
  let shown = -1
  const show = (part: number) => {
    shown = part
    toast.loading(`${name}…`, { id: TASK, priority: 'polite', dismissible: false, description: part > 0 ? `${part} %` : undefined, ...(stop ? { cancel: { label: 'Arrêter', onCancel: stop } } : {}) })
  }
  // Rien ne clignote pour ce qui finit aussitôt.
  const timer = setTimeout(() => show(Math.max(0, shown)), 350)
  try {
    return await run((part) => {
      const whole = Math.min(99, Math.floor((part * 100) / 2) * 2)
      if (whole === shown) return
      if (performance.now() - since > 350) show(whole)
      else shown = whole
    })
  } finally {
    clearTimeout(timer)
    useTask.setState({ task: null })
    // Le résultat a pu prendre la place du message d'attente.
    if (toast.toasts().some((t) => t.id === TASK && t.type === 'loading')) toast.dismiss(TASK)
  }
}
