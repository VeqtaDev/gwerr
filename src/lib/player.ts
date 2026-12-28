/** Écoute l'extrait d'un projet sans l'ouvrir. Un seul à la fois. */
import { create } from 'zustand'

type Player = { key: string | null; playing: boolean; loading: boolean }
export const usePlayer = create<Player>(() => ({ key: null, playing: false, loading: false }))
let audio: HTMLAudioElement | null = null
let url = ''

export function stopPreview() {
  audio?.pause()
  audio = null
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  url = ''
  usePlayer.setState({ key: null, playing: false, loading: false })
}

/** `source` rend le son lui-même, ou son adresse. */
export async function togglePreview(key: string, source: () => Promise<ArrayBuffer | string>) {
  const now = usePlayer.getState()
  if (now.key === key) {
    if (now.loading) return stopPreview()
    if (audio) return now.playing ? audio.pause() : audio.play()
  }
  stopPreview()
  usePlayer.setState({ key, loading: true })
  try {
    const sound = await source()
    // Un autre extrait a été demandé entre-temps.
    if (usePlayer.getState().key !== key) return
    url = typeof sound === 'string' ? sound : URL.createObjectURL(new Blob([sound], { type: 'audio/wav' }))
    const a = (audio = new Audio(url))
    a.onplay = () => usePlayer.setState({ playing: true, loading: false })
    a.onpause = () => usePlayer.setState({ playing: false })
    a.onended = stopPreview
    await a.play()
  } catch (e) {
    if (usePlayer.getState().key === key) stopPreview()
    throw e
  }
}
export const previewTime = () => audio?.currentTime ?? 0
