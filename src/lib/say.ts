/** Tout ce que Gwerr dit à l'utilisateur. Un même sujet garde son `id` : le message est remplacé, jamais empilé. */
import { toast, type ToastActionData } from '@ui-sdk/react/toast'
import { get, undo, useStore } from '@/project/store'
import { cancelled, explain } from './explain'

/** Un guillemet ou un « ? » ne passe jamais seul à la ligne. */
export const tidy = (s: string) => s.replace(/« /g, '«\u00a0').replace(/ ([»?!:;])/g, '\u00a0$1')

type Action = { label: string; run: () => unknown }
const button = (a?: Action): { action?: ToastActionData<string> } => (a ? { action: { label: a.label, onAction: () => void a.run() } } : {})

export const done = (title: string, { id = title, description, action }: { id?: string; description?: string; action?: Action } = {}) =>
  toast.success(tidy(title), { id, description: description && tidy(description), duration: action || description ? 5_000 : 2_200, ...button(action) })
export const tell = (title: string, description?: string, action?: Action) => toast.info(tidy(title), { id: title, description: description && tidy(description), ...button(action) })
export const warn = (title: string, description?: string, action?: Action) => toast.warning(tidy(title), { id: title, description: description && tidy(description), duration: 9_000, ...button(action) })
/** Un échec reste assez longtemps pour être lu, dit la cause, et propose une issue quand il y en a une. */
export function fail(title: string, e: unknown, action?: Action, id = title) {
  if (cancelled(e)) return void toast.dismiss(id)
  console.error(title, e)
  toast.error(tidy(title), { id, description: tidy(explain(e)), duration: 12_000, ...button(action) })
}

/** Confirme un geste et propose de revenir dessus. Le message part dès qu'autre chose change : « Annuler » n'annule que ce qu'il annonce. */
export function undoable(what: string) {
  const title = tidy(what)
  const made = get().project
  const id = toast.success(title, { id: 'geste', duration: 6_000, action: { label: 'Annuler', onAction: () => { if (get().project === made) undo(true) } } })
  const stop = useStore.subscribe((s) => {
    if (s.project === made) return
    stop()
    if (toast.toasts().some((t) => t.id === id && t.title === title)) toast.dismiss(id)
  })
}
/** Un mot sous les yeux, puis plus rien. */
export const whisper = (title: string) => toast(tidy(title), { id: 'geste', duration: 1_300 })
