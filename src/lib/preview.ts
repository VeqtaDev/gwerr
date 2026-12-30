/**
 * Gwerr dans un navigateur, sans l'application : le même moteur Rust, compilé en WebAssembly, joue sur le fil audio de
 * la page. Ce qui touche au disque et aux cartes son reste à l'application.
 */
import type { Take } from '@/project/take'
import type { Font } from '@/project/fonts'
import { HOUSE, type Project, type Sound } from '@/project/types'
import type { Card, Devices, Tick } from './engine'
import { Cancelled } from './explain'
import { shelf } from './shelf'
import { encode, partKey, soundNumber } from './web/encode'
import { crc32, floatWav, readPackage, writePackage, type Opened } from './web/package'
import workletUrl from './web/worklet.js?url&no-inline'

/** Vingt secondes de silence : les projets d'exemple de la communauté n'ont pas de son. */
export function silence(seconds = 20) {
  const n = 8_000 * seconds
  const v = new DataView(new ArrayBuffer(44 + n))
  ;[...'RIFF'].forEach((c, i) => v.setUint8(i, c.charCodeAt(0)))
  ;[...'WAVEfmt '].forEach((c, i) => v.setUint8(8 + i, c.charCodeAt(0)))
  ;[...'data'].forEach((c, i) => v.setUint8(36 + i, c.charCodeAt(0)))
  v.setUint32(4, 36 + n, true); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, 8_000, true); v.setUint32(28, 8_000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); v.setUint32(40, n, true)
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128)
  return v.buffer
}

/** Les fichiers que l'utilisateur a confiés à la page, et la clé de ceux qu'elle peut réécrire. */
const files = new Map<string, File>()
const handles = new Map<string, FileSystemFileHandle>()
type Shelved = { handle: FileSystemFileHandle | null; content: string; modified: number; from: number }

/** Deux fichiers du même nom, venus de deux dossiers, restent deux fichiers. */
function hold(file: File): string {
  const same = (f: File) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified
  for (let i = 1; ; i++) {
    const path = i === 1 ? `page:/${file.name}` : `page:/${i}/${file.name}`
    const known = files.get(path)
    if (known && !same(known)) continue
    files.set(path, file)
    return path
  }
}
async function claim(handle: FileSystemFileHandle): Promise<string> {
  for (const [path, h] of handles) if (await h.isSameEntry(handle)) return path
  for (let i = 1; ; i++) {
    const path = i === 1 ? `disque:/${handle.name}` : `disque:/${i}/${handle.name}`
    if (handles.has(path)) continue
    handles.set(path, handle)
    return path
  }
}
type Pickers = {
  showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>
  showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>
}
const pickers = globalThis as unknown as Pickers
type Permitted = FileSystemFileHandle & { queryPermission?: (o: object) => Promise<string>; requestPermission?: (o: object) => Promise<string> }
/** Après un redémarrage, le navigateur redemande s'il peut toucher au fichier. */
async function allowed(handle: Permitted, mode: 'read' | 'readwrite') {
  if (!handle.queryPermission || (await handle.queryPermission({ mode })) === 'granted') return
  if ((await handle.requestPermission!({ mode })) !== 'granted') throw new Error('Le navigateur n’a pas l’autorisation d’ouvrir ce fichier. Recommence et choisis « Autoriser ».')
}
export async function chooseInPage(filters: { name: string; extensions: string[] }[]): Promise<string[]> {
  const extensions = [...new Set(filters.flatMap((f) => f.extensions))]
  if (pickers.showOpenFilePicker) {
    const picked = await pickers.showOpenFilePicker({ multiple: true, types: [{ description: filters[0].name, accept: { 'application/x-gwerr': extensions.map((e) => `.${e}`) } }] }).catch((e: DOMException) => { if (e.name === 'AbortError') return []; throw e })
    return Promise.all(picked.map(async (h) => (h.name.toLowerCase().endsWith('.gwerr') ? claim(h) : hold(await h.getFile()))))
  }
  return new Promise((done) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = extensions.map((e) => `.${e}`).join()
    input.oncancel = () => done([])
    input.onchange = () => done([...(input.files ?? [])].map(hold))
    input.click()
  })
}
/** Des fichiers lâchés sur la fenêtre. */
export const dropInPage = (list: File[]) => list.map(hold)
/** Où écrire. Un navigateur qui ne sait pas demander range dans Téléchargements. */
export async function placeInPage(name: string, kind: string, extension: string): Promise<string | null> {
  if (!pickers.showSaveFilePicker) return `telechargement:/${name}.${extension}`
  try {
    return await claim(await pickers.showSaveFilePicker({ suggestedName: `${name}.${extension}`, types: [{ description: kind, accept: { [extension === 'wav' ? 'audio/wav' : 'application/x-gwerr']: [`.${extension}`] } }] }))
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return null
    throw e
  }
}
async function write(path: string, data: Blob) {
  const handle = handles.get(path)
  if (handle) {
    await allowed(handle, 'readwrite')
    // Écrit à côté, puis remplace en fermant : une panne n'abîme pas l'ancien fichier.
    const out = await handle.createWritable()
    try {
      await out.write(data)
      await out.close()
    } catch (e) {
      await out.abort().catch(() => {})
      throw e
    }
    return
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: path.split('/').at(-1) })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
async function read(path: string): Promise<Opened> {
  const handle = handles.get(path) ?? (await shelf.get<Shelved>(`projet:${path}`).catch(() => undefined))?.handle
  if (handle) {
    handles.set(path, handle)
    await allowed(handle, 'read')
  }
  const file = handle ? await handle.getFile() : files.get(path)
  if (!file) throw new Error('Le fichier n’est plus là : il a été déplacé, renommé ou supprimé.')
  return readPackage(await file.arrayBuffer())
}
/** Les projets récents gardent une copie de leur contenu : l'accueil les montre sans rien redemander. */
const recall = (path: string, content: string, from: number) => shelf.put(`projet:${path}`, { handle: handles.get(path) ?? null, content, modified: Date.now(), from } satisfies Shelved).catch((e) => console.warn('Projet récent non retenu', e))

/** Au démarrage : oublie les sons importés dont la session gardée ne se sert plus. */
export async function tidyShelf(used: Set<string>) {
  for (const key of await shelf.keys('son:').catch(() => [] as string[])) if (!used.has(key.slice(4))) void shelf.drop(key).catch(() => {})
}

type Stock = { number: number; rate: number; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer>; sound: Sound }

/** Celles que Gwerr apporte. Le serveur de développement les donne ; une page mise en ligne s'en passe. */
const SHIPPED = ['GeneralUser GS', 'STH', 'YDP Grand Piano'].map((n) => `/src-tauri/soundfonts/${n}.sf2`)
async function shippedFont(id: string) {
  if (!import.meta.env.DEV) return
  // Gardée par le navigateur : la relire du serveur retarderait chaque ouverture de plusieurs secondes.
  const kept = await shelf.get<File>(`livrée:${id}`).catch(() => undefined)
  if (kept) return kept
  const file = new File([await (await fetch(id)).blob()], id.split('/').at(-1)!)
  void shelf.put(`livrée:${id}`, file).catch(() => {})
  return file
}

export function previewEngine(send: (t: Tick) => void) {
  let compiled: Promise<WebAssembly.Module> | null = null
  const module = () => (compiled ??= fetch(new URL('./web/moteur.wasm', import.meta.url)).then(async (r) => WebAssembly.compile(await r.arrayBuffer())).catch((e) => { compiled = null; throw e }))
  const stock = new Map<string, Stock>()
  const numbers = new Map<string, number>()
  /** Les instruments pris dans des soundfonts : un petit fichier chacun, connu du moteur et de sa copie. */
  const parts = new Map<string, Uint8Array<ArrayBuffer>>()
  const fontNumbers = new Map<string, number>()
  let context: AudioContext | null = null
  let node: AudioWorkletNode | null = null
  let micro: MediaStream | null = null
  let wantsInput = false
  let problem: string | null = null
  let onAir = 0
  let waiting: unknown[][] = []
  /** Le dernier projet et la piste visée, pour un moteur qui redémarre. */
  let last: { project?: Project; target: unknown } = { target: -1 }
  let crashed = -Infinity
  let finished: ((x: { take: number[] | null; tape: [Float32Array, Float32Array][]; rate: number }) => void) | null = null

  const post = (...m: unknown[]) => void (node ? node.port.postMessage(m) : waiting.push(m))
  /** Un navigateur n'ouvre le son qu'après un geste. */
  const start = () => (starting ??= (async () => {
    context = new AudioContext({ latencyHint: 'interactive' })
    const mine = context
    await context.audioWorklet.addModule(workletUrl)
    const made = new AudioWorkletNode(context, 'gwerr', { outputChannelCount: [2], processorOptions: { module: await module() } })
    made.onprocessorerror = () => crash(mine)
    made.port.onmessage = ({ data }) => {
      if (data === 'crash') return crash(mine)
      if (!(data instanceof Float64Array)) return void (finished?.(data), (finished = null))
      const r = Array.from(data)
      send({ playing: r[0] === 1, beat: r[1], recording: r[2] === 1, count: r[3], master: [r[4], r[5]], input: [r[6], r[7]], pitch: r[8], peaks: r.slice(9), live: Math.max(r[4], r[5]) * onAir, midi: 0 })
    }
    made.connect(context.destination)
    node = made
    waiting.forEach((m) => made.port.postMessage(m))
    waiting = []
    problem = null
    await listen()
  })().catch((e) => { starting = null; throw e }))
  let starting: Promise<void> | null = null
  /** Le moteur est tombé : il repart seul une fois ; s'il retombe aussitôt, on le dit et on attend. */
  function crash(which: AudioContext) {
    if (context !== which) return
    void which.close().catch(() => {})
    context = node = micro = null
    starting = null
    send({ playing: false, beat: 0, recording: false, count: 0, master: [0, 0], input: [0, 0], pitch: 0, peaks: [], live: 0, midi: 0 })
    finished?.({ take: null, tape: [], rate: 0 })
    finished = null
    const again = performance.now() - crashed < 15_000
    crashed = performance.now()
    problem = 'Le moteur audio s’est arrêté.'
    if (!again) void restart().catch(() => {})
  }
  async function restart() {
    waiting = [...stock.values()].map((s) => ['sound', s.number, s.rate, s.left, s.right])
    for (const [key, data] of parts) waiting.push(['font', numbers.get(key), data])
    if (last.project) waiting.push(['project', encode(last.project, numbers)])
    waiting.push(['target', last.target])
    await start()
    await context!.resume()
  }
  const wake = () => void start().then(() => context?.resume()).catch((e) => console.error(e))
  for (const kind of ['pointerdown', 'keydown'] as const) globalThis.addEventListener?.(kind, wake, { capture: true, once: true })

  /** Branche ou débranche le micro de Windows. */
  async function listen() {
    if (!context || !node || wantsInput === !!micro) return
    if (!wantsInput) {
      micro?.getTracks().forEach((t) => t.stop())
      micro = null
      return
    }
    try {
      // Les corrections pour la voix abîment une guitare.
      micro = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      context.createMediaStreamSource(micro).connect(node)
      problem = null
    } catch {
      problem = 'Le navigateur n’a pas donné accès au micro.'
    }
  }

  /** Une copie du moteur dans son propre fil, pour les extraits et les exports : la page reste vive. */
  let desk: { worker: Worker; ready: Promise<unknown>; ask: (kind: string, args: unknown[], progress?: (part: number) => void) => Promise<unknown>; stop: () => void } | null = null
  const handed = new Set<string>()
  function bureau() {
    if (desk) return desk
    const worker = new Worker(new URL('./web/bureau.ts', import.meta.url), { type: 'module' })
    const pending = new Map<number, { done: (v: unknown) => void; fail: (e: unknown) => void; progress?: (part: number) => void }>()
    let turn = 0
    const drop = (e: unknown) => { worker.terminate(); if (desk === mine) desk = null; handed.clear(); pending.forEach((p) => p.fail(e)); pending.clear() }
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id)
      if (!p) return
      if (data.part !== undefined) return p.progress?.(data.part)
      pending.delete(data.id)
      // Un moteur tombé ne se rattrape pas : le prochain appel en prend un neuf.
      if (data.error) { p.fail(new Error(data.error)); drop(new Error(data.error)) } else p.done(data.value)
    }
    worker.onerror = (e) => drop(new Error(e.message))
    const ask = (kind: string, args: unknown[], progress?: (part: number) => void) => new Promise((done, fail) => { pending.set(++turn, { done, fail, progress }); worker.postMessage([turn, kind, ...args]) })
    const mine = { worker, ask, ready: module().then((m) => ask('start', [m])), stop: () => drop(new Cancelled()) }
    return (desk = mine)
  }
  async function studio() {
    const d = bureau()
    await d.ready
    for (const [id, s] of stock) {
      if (handed.has(id)) continue
      handed.add(id)
      void d.ask('sound', [s.number, s.rate, s.left, s.right])
    }
    for (const [key, data] of parts) {
      if (handed.has(key)) continue
      handed.add(key)
      void d.ask('font', [numbers.get(key), data])
    }
    return d
  }

  /* Les soundfonts : entières dans la copie du moteur, par morceaux dans celui qui joue. */
  const fontFile = async (id: string) => files.get(id) ?? (SHIPPED.includes(id) ? await shippedFont(id) : undefined) ?? (await shelf.get<File>(`fonte:${id}`).catch(() => undefined)) ?? (await shelf.get<File>(`son:${id}`).catch(() => undefined))
  async function font(id: string): Promise<Font> {
    const file = await fontFile(id)
    if (!file) throw new Error('Cette soundfont n’est plus à la portée de la page : importe-la à nouveau.')
    files.set(id, file)
    if (!fontNumbers.has(id)) fontNumbers.set(id, 1_000_000 + fontNumbers.size)
    const d = await studio()
    const told = (await d.ask('font', [fontNumbers.get(id), new Uint8Array(await file.arrayBuffer())])) as string
    if (!told) throw new Error(`« ${file.name} » n’est pas une soundfont que Gwerr sait lire (.sf2).`)
    handed.add(`fonte:${id}`)
    const [name, ...rows] = told.split('\n')
    return { id, shipped: SHIPPED.includes(id), name: name || file.name.replace(/\.\w+$/, ''), presets: rows.filter(Boolean).map((r) => { const [bank, program, ...n] = r.split('\t'); return { bank: Number(bank), program: Number(program), name: n.join(' ') } }) }
  }
  async function extract(id: string, wanted: [number, number][]) {
    const d = await studio()
    if (!handed.has(`fonte:${id}`)) await font(id)
    return new Uint8Array((await d.ask('font_part', [fontNumbers.get(id), wanted])) as ArrayBuffer)
  }
  /** Donne au moteur les instruments que ce projet joue et qu'il n'a pas encore. Un introuvable se tait. */
  async function supply(project: Project) {
    for (const { instrument: i } of project.tracks) {
      if (i.kind !== 'sampler' || i.font === HOUSE || parts.has(partKey(i))) continue
      const data = await extract(i.font, [[i.bank, i.program]]).catch(() => null)
      if (!data?.length) continue
      const key = partKey(i)
      numbers.set(key, parts.size + 1)
      parts.set(key, data)
      post('font', numbers.get(key), data)
    }
  }
  async function keepFont(path: string) {
    const read = await font(path)
    // Gardée pour les prochaines fois ; sans place, elle reste au moins jusqu'à la fermeture.
    await shelf.put(`fonte:${path}`, files.get(path)).catch((e) => console.warn('Soundfont non gardée', e))
    return read
  }
  const excerpt = async (project: Project) => (await (await studio()).ask('excerpt', [encode(project, numbers), 32_000, 20])) as { from: number; wav: ArrayBuffer }

  function keep(id: string, name: string, rate: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>): Sound {
    const step = Math.max(1, Math.floor(rate / 80))
    const peaks = Array.from({ length: Math.ceil(left.length / step) }, (_, i) => {
      let m = 0
      for (let k = i * step; k < Math.min(left.length, (i + 1) * step); k++) m = Math.max(m, Math.abs(left[k]), Math.abs(right[k]))
      return m
    })
    const sound = { id, name, seconds: left.length / rate, peaks, factory: false }
    const number = stock.size + 1
    stock.set(id, { number, rate, left, right, sound })
    numbers.set(id, number)
    post('sound', number, rate, left, right)
    return sound
  }
  async function importAudio(path: string) {
    const known = stock.get(path)
    if (known) return known.sound
    const file = files.get(path) ?? (await shelf.get<File>(`son:${path}`).catch(() => undefined))
    if (!file) throw new Error('Ce fichier n’est plus à la portée de la page : importe-le à nouveau.')
    files.set(path, file)
    // Gardé pour après un rechargement ; sans place, il reste au moins jusqu'à la fermeture.
    void shelf.put(`son:${path}`, file).catch((e) => console.warn('Son non gardé', e))
    const b = await new OfflineAudioContext(2, 1, 48_000).decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error(`« ${file.name} » n’est pas un fichier audio lisible (WAV, MP3, FLAC, OGG, M4A).`) })
    return keep(path, file.name.replace(/\.\w+$/, ''), b.sampleRate, b.getChannelData(0), b.getChannelData(b.numberOfChannels > 1 ? 1 : 0))
  }
  async function library(): Promise<Sound[]> {
    return ((await (await studio()).ask('library', [])) as string).split('\n').map((l) => {
      const [id, name, seconds, peaks] = l.split('\t')
      return { id, name, seconds: Number(seconds), peaks: peaks.split(',').map(Number), factory: true }
    })
  }
  async function finish(): Promise<Take> {
    const { take, tape, rate } = await new Promise<Parameters<NonNullable<typeof finished>>[0]>((done, fail) => {
      finished = done
      post('finish')
      setTimeout(() => fail(new Error('Le moteur audio ne répond plus : la prise n’a pas pu être récupérée.')), 10_000)
    })
    if (!take) throw new Error('Aucune prise en cours.')
    const [from, to, ...rest] = take
    const notes = Array.from({ length: rest.length / 5 }, (_, i) => ({ track: rest[i * 5], start: rest[i * 5 + 1], length: rest[i * 5 + 2], pitch: rest[i * 5 + 3], velocity: rest[i * 5 + 4] }))
    const made: Take['files'] = []
    if (tape.length) {
      const [left, right] = [0, 1].map((ch) => { const out = new Float32Array(tape.length * 128); tape.forEach((b, i) => out.set(b[ch], i * 128)); return out })
      for (const [ch, l, r] of [[0, left, left], [1, right, right], [2, left, right]] as const) {
        const id = hold(new File([floatWav(rate, l, r)], `Prise ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')} ${ch + 1}.wav`))
        void shelf.put(`son:${id}`, files.get(id)).catch((e) => console.warn('Prise non gardée', e))
        keep(id, 'Prise', rate, l, r)
        made.push([ch, id])
      }
    }
    return { from, to, latency: (context?.baseLatency ?? 0) + (context?.outputLatency ?? 0), notes, files: made }
  }
  async function save(path: string, project: Project, content: string, sounds: [string, string][]) {
    const data = await Promise.all(sounds.map(async ([name, id]): Promise<[string, Uint8Array<ArrayBuffer>]> => {
      if (/\.sf2$/i.test(id)) return [name, await extract(id, project.tracks.flatMap(({ instrument: i }) => (i.kind === 'sampler' && i.font === id ? [[i.bank, i.program] as [number, number]] : [])))]
      const file = files.get(id) ?? (await shelf.get<File>(`son:${id}`).catch(() => undefined))
      if (!file) throw new Error('Un son du projet n’est plus à la portée de la page : importe-le à nouveau.')
      return [name, new Uint8Array(await file.arrayBuffer())]
    }))
    await supply(project)
    const preview = project.tracks.some((t) => t.clips.length) ? await excerpt(project) : null
    await write(path, writePackage(content, preview, data))
    if (handles.has(path)) await recall(path, content, preview?.from ?? 0)
  }
  async function open(path: string) {
    const p = await read(path)
    const sounds = p.sounds.map(({ name, data, crc }): [string, string] => {
      // Le chemin vient du contenu : ouvrir deux fois le projet ne garde pas deux fois ses sons.
      const id = `page:/${crc.toString(16)}-${data.length}/${name.slice(5).replace(/^\d+ /, '')}`
      files.set(id, new File([data], id.split('/').at(-1)!))
      if (/\.sf2$/i.test(id)) void shelf.put(`son:${id}`, files.get(id)).catch((e) => console.warn('Soundfont non gardée', e))
      return [name, id]
    })
    if (handles.has(path)) await recall(path, p.content, p.from)
    return { content: p.content, sounds }
  }
  /** Le dernier instrument demandé : un autre a pu l'être pendant que celui-ci se préparait. */
  let asked: Project | null = null
  async function demo(project: Project) {
    asked = project
    await start()
    await context!.resume()
    await supply(project)
    if (project !== asked) return
    const i = project.tracks[0].instrument
    if (i.kind === 'sampler' && i.font !== HOUSE && !parts.has(partKey(i))) throw new Error('Cette soundfont n’est plus à la portée de la page : importe-la à nouveau.')
    post('demo', encode(project, numbers))
  }
  const devices = (): Devices => ({
    drivers: [{ name: 'Navigateur', outputs: ['Sortie de Windows'], inputs: ['Entrée de Windows'] }],
    keyboards: [], rate: context?.sampleRate ?? 48_000, latency: (context?.baseLatency ?? 0) + (context?.outputLatency ?? 0), problem,
  })

  return (command: string, args: Record<string, unknown> = {}): unknown => {
    switch (command) {
      case 'set_project': return (last.project = args.project as Project), supply(last.project).then(() => post('project', encode(args.project as Project, numbers)))
      case 'demo': return demo(args.project as Project)
      case 'demo_stop': return (asked = null), post('demo_stop')
      case 'list_fonts': return shelf.keys('fonte:').catch(() => [] as string[]).then((keys) => Promise.all([...SHIPPED, ...keys.map((k) => k.slice(6))].map((id) => font(id).catch(() => null)))).then((l) => l.filter((f) => f !== null))
      case 'load_font': return font(args.path as string)
      case 'import_font': return keepFont(args.path as string)
      case 'drop_font': return shelf.drop(`fonte:${args.id}`).catch(() => {}).then(() => { files.delete(args.id as string); handed.delete(`fonte:${args.id}`); if (desk) void desk.ask('drop_font', [fontNumbers.get(args.id as string)]) })
      case 'play': return start().then(() => context!.resume()).then(() => post('play'))
      case 'pause': return post('pause')
      case 'seek': return post('seek', args.beat)
      case 'note_on': return post('note_on', args.track, args.pitch, args.velocity)
      case 'note_off': return post('note_off', args.track, args.pitch)
      case 'target': return (last.target = args.track ?? -1), post('target', last.target)
      case 'audition': return post('audition', soundNumber(args.id as string, numbers))
      case 'library': return library()
      case 'devices': return devices()
      case 'set_devices': return (wantsInput = !!(args.settings as { input: string | null }).input), listen()
      case 'set_live': return void (onAir = args.onAir ? (args.gain as number) : 0)
      case 'set_tuner': return post('tuning', args.on)
      case 'record': return start().then(() => context!.resume()).then(listen).then(() => {
        if ((args.channels as number[]).length && !micro) throw new Error(problem ?? 'Aucune entrée n’est ouverte. Choisis ton micro dans Audio et MIDI.')
        post('record')
      })
      case 'finish_take': return finish()
      case 'import_audio': return importAudio(args.path as string)
      case 'read_foreign': return files.get(args.path as string)?.arrayBuffer()
      case 'locate_sounds': {
        const base = (p: string) => p.split(/[\\/]/).at(-1)!.toLowerCase()
        const near = new Map([...files.keys()].map((p) => [base(p), p]))
        return (args.wanted as string[]).map((w) => near.get(base(w)) ?? null)
      }
      case 'export_wav': return supply(args.project as Project).then(studio).then((d) => d.ask('export', [encode(args.project as Project, numbers)], args.progress as (part: number) => void)).then(async (data) => {
        const wav = data as ArrayBuffer
        await write(args.path as string, new Blob([wav], { type: 'audio/wav' }))
        return (wav.byteLength - 44) / 6 / 48_000
      })
      case 'cancel_export': return desk?.stop()
      case 'trouble': return problem
      case 'restart': return restart()
      case 'save_project': return save(args.path as string, args.project as Project, args.content as string, args.sounds as [string, string][])
      case 'open_project': return open(args.path as string)
      case 'forget_project': return void handles.delete(args.path as string), shelf.drop(`projet:${args.path}`)
      case 'list_projects': return shelf.keys('projet:').then((keys) => Promise.all(keys.map(async (k): Promise<Card> => { const p = (await shelf.get<Shelved>(k))!; return { path: k.slice(7), modified: p.modified, content: p.content, from: p.from } }))).then((cards) => cards.sort((a, b) => b.modified - a.modified), () => [])
      case 'project_preview': return read(args.path as string).then((p) => { if (!p.preview) throw new Error('Extrait introuvable.'); return p.preview.buffer })
      case 'project_bytes': return read(args.path as string).then(() => handles.get(args.path as string)!.getFile()).then((f) => f.arrayBuffer())
      case 'launch_file': return null
      case 'watch': return undefined
      default: throw new Error('Disponible seulement dans l’application Gwerr.')
    }
  }
}
