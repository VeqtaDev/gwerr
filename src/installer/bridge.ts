import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

export type Setup = {
  version: string
  /** Taille du programme installé, en octets. */
  size: number
  folder: string
  /** La version déjà installée, s'il y en a une. */
  installed: string | null
  /** La version de ce fichier face à celle installée : 1 plus récente, 0 la même, -1 plus ancienne. */
  compare: number
  shortcut: boolean
}

const real = {
  setup: () => invoke<Setup>('setup'),
  choose: (from: string) => invoke<string | null>('choose', { from }),
  running: (folder: string) => invoke<boolean>('running', { folder }),
  install: (folder: string, shortcut: boolean, onProgress: (p: number) => void) => {
    const progress = new Channel<number>()
    progress.onmessage = onProgress
    return invoke<void>('install', { folder, shortcut, progress })
  },
  launch: (folder: string) => invoke<void>('launch', { folder }),
  minimize: () => getCurrentWindow().minimize(),
  close: () => getCurrentWindow().close(),
}

/** Dans un navigateur, rien ne s'installe : `?cas=…` montre chaque état de la fenêtre. */
function pretend(): typeof real {
  const what = new URLSearchParams(location.search).get('cas') ?? 'neuf'
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
  let tries = 0
  return {
    setup: async () => ({
      version: '0.2.0', size: 14_000_000, folder: 'C:\\Users\\camille\\AppData\\Local\\Gwerr', shortcut: true,
      installed: what === 'maj' ? '0.1.0' : what === 'meme' ? '0.2.0' : what === 'ancien' ? '0.3.0' : null, compare: what === 'meme' ? 0 : what === 'ancien' ? -1 : 1,
    }),
    choose: async () => 'D:\\Musique\\Logiciels de son\\Studio de la maison\\Gwerr',
    running: async () => what === 'ouvert' && tries++ < 4,
    install: async (_folder, _shortcut, onProgress) => {
      for (let i = 1; i <= 10; i++) { await wait(120); onProgress(i / 10); if (what === 'echec' && i === 6) throw 'Il n’y a pas la place sur ce disque. Libère de l’espace ou choisis un autre dossier.' }
    },
    launch: async () => { if (what === 'perdu') throw 'Gwerr ne s’ouvre pas.' },
    minimize: async () => {}, close: async () => {},
  }
}

export const bridge = isTauri() ? real : pretend()

/** La désinstallation (src-tauri/src/uninstall.rs). `?cas=ouvert`, `?cas=echec` : les états rares, dans un navigateur. */
export const parting = isTauri() ? {
  about: () => invoke<{ version: string; projects: string | null }>('uninstall_about'),
  running: () => invoke<boolean>('uninstall_running'),
  go: (everything: boolean) => invoke<void>('uninstall_go', { everything }),
  close: () => void getCurrentWindow().close(),
} : (() => {
  const what = new URLSearchParams(location.search).get('cas')
  let tries = 0
  return {
    about: async () => ({ version: '0.1.0', projects: 'C:\\Users\\camille\\Documents\\Gwerr' as string | null }),
    running: async () => what === 'ouvert' && tries++ < 4,
    go: async (_everything: boolean) => { await new Promise((done) => setTimeout(done, 900)); if (what === 'echec') throw 'Un fichier de Gwerr résiste. Redémarre le PC, puis recommence.' },
    close: () => {},
  }
})()
