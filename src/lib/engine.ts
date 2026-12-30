/** Le lien avec le moteur Rust, et l'horloge que l'affichage lit entre deux nouvelles de lui. */
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { Take } from '@/project/take'
import type { Font } from '@/project/fonts'
import { bare } from '@/project/plugs'
import { listen } from '@tauri-apps/api/event'
import { MAX_BUSES, MAX_TRACKS, type Project, type Sound } from '@/project/types'
import { open as pickFile, save as pickPlace } from '@tauri-apps/plugin-dialog'
import { chooseInPage, placeInPage, previewEngine } from './preview'

export const native = isTauri()
let preview: ReturnType<typeof previewEngine> | null = null
const call = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  native ? invoke<T>(command, args) : new Promise((done) => done((preview ??= previewEngine(receive))(command, args) as T))
/** Demande des fichiers ; vide si l'utilisateur renonce. */
export const choose = async (filters: { name: string; extensions: string[] }[], defaultPath?: string, multiple = true): Promise<string[]> =>
  native ? [(await pickFile({ filters, multiple, defaultPath })) ?? []].flat() : chooseInPage(filters)
/** Demande où écrire ; `null` si l'utilisateur renonce. Le nom proposé est débarrassé de ce que Windows refuse. */
export async function place(name: string, kind: string, extension: string, folder?: string): Promise<string | null> {
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'Sans titre'
  return native ? pickPlace({ filters: [{ name: kind, extensions: [extension] }], defaultPath: `${folder ? `${folder}${folder.includes('/') ? '/' : '\\'}` : ''}${clean}.${extension}` }) : placeInPage(clean, kind, extension)
}
/** Le nom d'un fichier, sans dossier ni extension. */
export const fileName = (path: string) => path.split(/[\\/]/).at(-1)!.replace(/\.\w+$/, '')
/** Pour les gestes joués à la volée : une note perdue ne mérite pas une alerte. */
const fire = (command: string, args?: Record<string, unknown>) => void call(command, args).catch(() => {})

export type Tick = { playing: boolean; beat: number; peaks: number[]; master: [number, number]; recording: boolean; count: number; input: [number, number]; live: number; midi: number; pitch: number }

export const clock = { playing: false, beat: 0, at: 0, bpm: 120, loop: null as null | [number, number], /** Les 64 pistes, puis les 8 bus. */ peaks: new Float32Array(MAX_TRACKS + MAX_BUSES), master: new Float32Array(2), input: new Float32Array(2), live: new Float32Array(1), pitch: 0, midi: 0 }

/** Position affichée maintenant : la dernière reçue, prolongée au tempo. */
export function beatNow() {
  // Pendant le décompte, la tête attend.
  if (!clock.playing || transport.count) return clock.beat
  const ahead = Math.min(0.12, (performance.now() - clock.at) / 1000)
  const beat = clock.beat + (ahead * clock.bpm) / 60
  const loop = clock.loop
  return loop && clock.beat < loop[1] && beat >= loop[1] ? loop[0] + (beat - loop[1]) : beat
}

type Frame = (beat: number) => void
const frames = new Set<Frame>()
/** Ce qui change rarement, et que React affiche. */
export type Transport = { playing: boolean; recording: boolean; count: number }
const playListeners = new Set<(t: Transport) => void>()
let transport: Transport = { playing: false, recording: false, count: 0 }
let running = 0
let quiet = 0
const wake = () => {
  quiet = 0
  running ||= requestAnimationFrame(loop)
}
function loop() {
  const beat = beatNow()
  let sounding = clock.playing
  for (let i = 0; i < clock.peaks.length; i++) sounding ||= clock.peaks[i] > 0.0005
  sounding ||= clock.input[0] + clock.input[1] + clock.live[0] > 0.0005
  frames.forEach((f) => f(beat))
  // Les crêtes retombent d'elles-mêmes : 26 dB par seconde environ.
  for (let i = 0; i < clock.peaks.length; i++) clock.peaks[i] *= 0.95
  for (const cells of [clock.master, clock.input, clock.live]) for (let i = 0; i < cells.length; i++) cells[i] *= 0.95
  quiet = sounding ? 0 : quiet + 1
  running = quiet < 30 ? requestAnimationFrame(loop) : 0
}
/** Appelé à chaque image tant que quelque chose joue ou retombe. */
export function onFrame(f: Frame) {
  frames.add(f)
  f(beatNow())
  return () => void frames.delete(f)
}
export function onTransport(f: (t: Transport) => void) {
  playListeners.add(f)
  return () => void playListeners.delete(f)
}

function receive(t: Tick) {
  const changed = t.playing !== transport.playing || t.recording !== transport.recording || t.count !== transport.count
  const moved = t.beat !== clock.beat || t.pitch !== clock.pitch || t.midi !== clock.midi
  clock.playing = t.playing
  clock.beat = t.beat
  clock.at = performance.now()
  clock.pitch = t.pitch
  clock.midi = t.midi
  let sounding = false
  t.peaks.forEach((p, i) => {
    if (p > clock.peaks[i]) clock.peaks[i] = p
    sounding ||= p > 0.0005
  })
  t.master.forEach((p, i) => void (p > clock.master[i] && (clock.master[i] = p)))
  for (const [cells, values] of [[clock.input, t.input], [clock.live, [t.live]]] as const)
    values.forEach((p, i) => {
      if (p > cells[i]) cells[i] = p
      sounding ||= p > 0.0005
    })
  if (changed) {
    transport = { playing: t.playing, recording: t.recording, count: t.count }
    playListeners.forEach((f) => f(transport))
  }
  if (changed || moved || sounding) wake()
}

let refused = false
/** Qui prévenir quand le moteur refuse un projet : ce qu'on entend n'est alors plus ce qu'on voit. */
let complain: (e: unknown) => void = (e) => console.error(e)
export const onRefusal = (f: typeof complain) => void (complain = f)
let pending: Project | null = null
let sending = false
/** Envoie le dernier état du projet ; les états intermédiaires d'un geste rapide sont sautés. */
export function sync(project: Project) {
  clock.bpm = project.bpm
  clock.loop = project.looping ? [project.loopStart, project.loopEnd] : null
  pending = project
  if (sending) return
  sending = true
  void (async () => {
    while (pending) {
      const next = pending
      pending = null
      await call('set_project', { project: bare(next) }).then(() => (refused = false)).catch((e) => { if (!refused) complain(e); refused = true })
    }
    sending = false
  })()
}

export type AudioSettings = { driver: string | null; output: string | null; input: string | null; live: string | null; buffer: number | null }
export type Devices = { drivers: { name: string; outputs: string[]; inputs: string[] }[]; keyboards: string[]; rate: number; latency: number; problem: string | null }
export type Listed = { class: string; name: string; vendor: string; version: string; instrument: boolean; family: string; path: string; /** Pourquoi il est tenu à l'écart. */ blocked: string | null }
export type Shelf = { plugins: Listed[]; broken: [path: string, why: string][]; folders: [path: string, own: boolean][]; scanned: boolean }
export type PluginNews = { id: string; what: 'edited' | 'space' | 'closed' | 'changed' }
export type PluginKnob = { id: number; name: string; text: string; value: number; default: number; /** 0 : continu ; 1 : interrupteur. */ steps: number }
export type Card = { path: string; modified: number; content: string; from: number }

export const engine = {
  library: () => call<Sound[]>('library'),
  watch: () => {
    if (!native) return call<void>('watch')
    const channel = new Channel<Tick>()
    channel.onmessage = receive
    return call<void>('watch', { channel })
  },
  play: () => call<void>('play'),
  pause: () => call<void>('pause'),
  seek: (beat: number) => {
    clock.beat = Math.max(0, beat)
    clock.at = performance.now()
    wake()
    fire('seek', { beat: clock.beat })
  },
  noteOn: (track: number, pitch: number, velocity = 0.8) => fire('note_on', { track, pitch, velocity }),
  noteOff: (track: number, pitch: number) => fire('note_off', { track, pitch }),
  audition: (id: string) => fire('audition', { id }),
  /** Joue un petit projet à part du morceau, à la place du précédent. */
  demo: (project: Project) => call<void>('demo', { project }),
  demoStop: () => fire('demo_stop'),
  fonts: {
    list: () => call<Font[]>('list_fonts'),
    /** Celle qu'un projet apporte : lue où elle est. */
    load: (path: string) => call<Font>('load_font', { path }),
    /** Copiée dans la bibliothèque de Gwerr. */
    import: (path: string) => call<Font>('import_font', { path }),
    keep: (name: string, data: Uint8Array) => invoke<Font>('keep_font', data, { headers: { name: encodeURIComponent(name) } }),
    drop: (id: string) => call<void>('drop_font', { id }),
  },
  importAudio: (path: string) => call<Sound>('import_audio', { path }),
  /** Le contenu d'un projet FL Studio, Reaper ou Ableton. */
  readForeign: (path: string) => call<ArrayBuffer>('read_foreign', { path }),
  /** Où sont, sur ce PC, les sons que ce projet nomme. */
  locate: (project: string, wanted: string[]) => call<(string | null)[]>('locate_sounds', { project, wanted }),
  /** `progress` reçoit la part déjà faite, de 0 à 1. */
  exportWav: (path: string, project: Project, progress: (part: number) => void) => {
    if (!native) return call<number>('export_wav', { path, project, progress })
    const channel = new Channel<number>()
    channel.onmessage = progress
    return call<number>('export_wav', { path, project: bare(project), progress: channel })
  },
  cancelExport: () => fire('cancel_export'),
  /** Ce qui empêche le son de passer, en une phrase ; `null` : tout va bien. */
  trouble: () => call<string | null>('trouble'),
  restart: () => call<void>('restart'),
  /** La piste que le clavier MIDI joue. */
  target: (track: number | null) => fire('target', { track }),
  devices: () => call<Devices>('devices'),
  setDevices: (settings: AudioSettings) => fire('set_devices', { settings }),
  setLive: (onAir: boolean, gain: number) => fire('set_live', { onAir, gain }),
  setTuner: (on: boolean) => fire('set_tuner', { on }),
  record: (name: string, channels: number[]) => call<void>('record', { name, channels }),
  finishTake: () => call<Take>('finish_take'),

  /** Les plugins VST3 : seulement dans l'application. */
  plugins: {
    list: () => call<Shelf>('list_plugins'),
    scan: (again: boolean, progress: (part: number) => void) => {
      const channel = new Channel<number>()
      channel.onmessage = progress
      return call<Shelf>('scan_plugins', { again, progress: channel })
    },
    pickFolder: () => pickFile({ directory: true, title: 'Dossier de plugins VST3' }),
    folder: (path: string, keep: boolean) => call<Shelf>('plugin_folder', { path, keep }),
    /** Oublie qu'il a planté : il sera vérifié de nouveau. */
    forgive: (kind: string) => call<void>('forgive_plugin', { class: kind }),
    load: (id: string, kind: string, state?: string, copy?: string) => call<void>('load_plugin', { id, class: kind, state, copy }),
    /** Referme tous les autres. */
    keep: (ids: string[]) => call<void>('keep_plugins', { ids }),
    states: (ids: string[]) => call<[string, string][]>('plugin_states', { ids }),
    /** `false` : il n'a pas de fenêtre à lui. */
    show: (id: string, title: string) => call<boolean>('show_plugin', { id, title }),
    hide: (id: string) => fire('hide_plugin', { id }),
    knobs: (id: string) => call<PluginKnob[]>('plugin_knobs', { id }),
    turn: (id: string, knob: number, value: number) => fire('turn_plugin', { id, knob, value }),
    onNews: (f: (n: PluginNews) => void) => void listen<PluginNews>('plugin', (e) => f(e.payload)),
  },

  /** Le `.gwerr` double-cliqué dans Windows, s'il y en a un. */
  launchFile: () => call<string | null>('launch_file'),
  /** Un autre `.gwerr` est double-cliqué pendant que Gwerr tourne : `launchFile` dit lequel. */
  onAsked: (f: () => void) => { if (native) void listen('asked', f) },
  projectFolder: () => call<string>('project_folder'),
  projects: (recent: string[]) => call<Card[]>('list_projects', { recent }),
  save: (path: string, project: Project, content: string, sounds: [string, string][], full = false) => call<void>('save_project', { path, project: bare(project), content, sounds, full }),
  open: (path: string) => call<{ content: string; sounds: [string, string][] }>('open_project', { path }),
  preview: (path: string) => call<ArrayBuffer>('project_preview', { path }),
  /** Retire un projet de l'accueil. Son fichier reste où il est. */
  forget: (path: string) => call<void>('forget_project', { path }),
  bytes: (path: string) => call<ArrayBuffer>('project_bytes', { path }),
  /** Garde un son lâché sur la fenêtre, dont on ne connaît pas le dossier ; rend son chemin. */
  keepSound: (name: string, data: Uint8Array) => invoke<string>('keep_sound', data, { headers: { name: encodeURIComponent(name) } }),
  /** Range un projet téléchargé dans le dossier Gwerr ; rend son chemin. */
  keep: (name: string, data: Uint8Array) => (native ? invoke<string>('keep_download', data, { headers: { name: encodeURIComponent(name) } }) : call<string>('keep_download', { name })),
}
