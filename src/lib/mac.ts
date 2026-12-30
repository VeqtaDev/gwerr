/** Ce qui change sur un Mac : la touche Commande, le nom des touches, et les boutons de fenêtre du système. */
import { isTauri } from '@tauri-apps/api/core'

export const mac = /^Mac/.test(globalThis.navigator?.platform ?? '')
/** Gwerr y porte les boutons rouge, orange et vert du système, à gauche. */
export const macApp = mac && isTauri()
if (macApp) document.documentElement.dataset.mac = ''

type Keys = { ctrlKey: boolean; metaKey: boolean }
/** Ctrl, ou Commande sur un Mac. */
export const ctrl = (e: Keys) => e.ctrlKey || (mac && e.metaKey)
/** Quitter, masquer, réduire, fermer : ces touches-là sont au système. */
export const system = (e: Keys & { key: string }) => mac && e.metaKey && !e.ctrlKey && /^[qhmw,]$/i.test(e.key)

const AZERTY: Record<string, string> = { KeyQ: 'a', KeyA: 'q', KeyW: 'z', KeyZ: 'w', Semicolon: 'm' }
/** La lettre d'une touche. Sur un Mac, Option écrit un autre signe (Option C donne ©) : on regarde alors sa place. */
export function letter(e: KeyboardEvent) {
  if (!mac || !e.altKey) return e.key.toLowerCase()
  return (/^fr(-FR|-BE)?$/.test(navigator.language) ? AZERTY[e.code] : undefined) ?? /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase() ?? e.key.toLowerCase()
}

/** « Ctrl Maj S » s'écrit ⇧⌘S sur un Mac. */
export const combo = (text: string) =>
  !mac ? text : text.replace(/Ctrl Maj /g, '⇧⌘').replace(/Ctrl ([QHM])\b/g, '⌃$1').replace(/Ctrl \+/g, '⌘ +').replace(/Ctrl /g, '⌘').replace(/Alt \+/g, '⌥ +').replace(/Alt /g, '⌥').replace(/Suppr/g, '⌫')
