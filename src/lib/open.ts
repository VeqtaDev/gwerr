import { openUrl } from '@tauri-apps/plugin-opener'
import { native } from './engine'

/** Ouvre une page dans le navigateur de l'utilisateur. */
export const openPage = (url: string) => (native ? openUrl(url) : void window.open(url, '_blank', 'noopener'))
