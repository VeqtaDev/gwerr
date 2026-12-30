import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { readStates } from './plugins'
import { create } from 'zustand'
import { choose, clock, engine, fileName, native, place } from '@/lib/engine'
import { Cancelled, cancelled } from '@/lib/explain'
import { stopPreview } from '@/lib/player'
import { dropInPage } from '@/lib/preview'
import { done, fail, tell, undoable, warn } from '@/lib/say'
import { emptyProject } from './demo'
import { FOREIGN, isForeign, readForeign, settle } from './import'
import { pack, unpack } from './file'
import { EXTENSIONS, fonts, fontsOf, hold, isFont, keepFonts } from './fonts'
import { midiTrack, readMidi } from './midi-file'
import { addBus, addSound, addTrack, edit, editTrack, findClip, get, load, missingSounds, removeBus, removeTrack, resend, set } from './store'
import { placeTake } from './take'
import { TASK, task, useTask } from './tasks'
import { MAX_BUSES, MAX_TRACKS, projectEnd, playedAs, type Project, type Sound } from './types'

const FILE = [{ name: 'Projet Gwerr', extensions: ['gwerr'] }]
const FOREIGN_FILES = { name: 'FL Studio, Reaper, Ableton', extensions: FOREIGN }
const OPENABLE = [{ name: 'Projets', extensions: ['gwerr', ...FOREIGN] }, ...FILE, FOREIGN_FILES]
const SOUNDS = ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac']
const AUDIO = [{ name: 'Audio', extensions: SOUNDS }]
const many = (n: number, one: string) => `${n} ${one}${n > 1 ? 's' : ''}`
const FULL = [`Un projet a ${MAX_TRACKS} pistes au plus`, 'Supprime une piste pour en ajouter une autre.'] as const
export const tooMany = () => warn(...FULL)

/* ---------- Questions ---------- */

export type Question = { title: string; text: string; main: string; /** Une troisième voie, comme « Ne pas enregistrer ». */ other?: string }
export const useQuestion = create<{ question: Question | null; answer: ((a: 'main' | 'other' | null) => void) | null }>(() => ({ question: null, answer: null }))
/** `null` : l'utilisateur a renoncé. Une question déjà posée n'est jamais recouverte par une autre. */
export const ask = (question: Question) =>
  new Promise<'main' | 'other' | null>((done) => {
    if (useQuestion.getState().answer) return done(null)
    useQuestion.setState({ question, answer: (a) => { useQuestion.setState({ answer: null }); done(a) } })
  })

let leaving = false
/** Avant de quitter ou de remplacer le projet : rien de ce qui est en cours n'est perdu sans l'avoir dit. */
export async function mayLeave(how: 'quit' | 'replace'): Promise<boolean> {
  if (leaving) return false
  leaving = true
  try {
    if (get().live.onAir !== null) {
      if ((await ask({ title: 'Tu es à l’antenne', text: `${how === 'quit' ? 'Quitter' : 'Changer de projet'} coupe le son de ton live.`, main: how === 'quit' ? 'Couper et quitter' : 'Couper et changer' })) !== 'main') return false
      set((s) => ({ live: { ...s.live, onAir: null, muted: false } }))
    }
    const busy = useTask.getState().task
    if (busy && how === 'quit') {
      if ((await ask({ title: `${busy.name} : ce n’est pas fini`, text: 'Quitter maintenant l’interrompt. Aucun fichier à moitié écrit ne restera.', main: 'Quitter quand même' })) !== 'main') return false
      engine.cancelExport()
    }
    // La prise en cours se pose dans le projet : elle compte parmi ce qu'on peut enregistrer.
    if (get().recording) await stopRecording()
    if (saving) await saving
    if (!get().dirty) return true
    const { name } = get().project
    const answer = await ask({
      title: `Enregistrer « ${name} » ?`,
      text: how === 'quit' ? 'Tu as des changements qui ne sont pas dans son fichier. Sans enregistrer, ils seront perdus.' : 'Tu as des changements qui ne sont pas dans son fichier. Un autre projet va prendre sa place.',
      main: 'Enregistrer', other: 'Ne pas enregistrer',
    })
    return answer === 'main' ? await saveProject() : answer === 'other'
  } finally {
    leaving = false
  }
}
/** Remplace le projet ouvert, si l'utilisateur le veut bien. */
export async function replacing(next: () => unknown) {
  if (await mayLeave('replace')) await next()
}

/* ---------- Lecture et prises ---------- */

export const togglePlay = () => {
  if (get().recording) return void stopRecording()
  stopPreview()
  void (clock.playing ? engine.pause() : engine.play()).catch((e) => fail('Lecture impossible', e, { label: 'Audio et MIDI', run: () => set({ settings: true }) }))
}
export const toStart = () => {
  const { project, only, open, recording } = get()
  if (recording) return
  engine.seek((only && findClip(project, open)?.clip.start) || (project.looping ? project.loopStart : 0))
}
/** Tout taire d'un coup, y compris une note restée coincée. */
export const panic = () => {
  if (get().recording) return void stopRecording()
  stopPreview()
  void engine.pause().catch(() => {})
  for (const t of get().project.tracks) if (playedAs(t) === 'synth') for (let p = 0; p < 128; p++) engine.noteOff(t.id, p)
}

let takes: number[] = []
let starting = false
let stopping: Promise<void> | null = null
/** Enregistre les pistes armées, ou à défaut la piste choisie : l'entrée de la carte son, ou les notes du clavier. */
export async function toggleRecording() {
  // Entre l'appui et la première image enregistrée, un deuxième appui ne lance pas une deuxième prise.
  if (starting) return
  if (get().recording || stopping) return stopRecording()
  const { project, armed, track, audio } = get()
  const wanted = armed.length ? armed : track === null ? [] : [track]
  const tracks = project.tracks.filter((t) => wanted.includes(t.id))
  if (!tracks.length) return void tell('Choisis d’abord une piste', 'Une piste audio pour ta guitare ou ta voix, un instrument pour ton clavier.')
  const heard = tracks.filter((t) => t.instrument.kind === 'audio')
  if (heard.length && !audio.input) {
    set({ settings: true })
    return void tell('Choisis ton entrée', 'Gwerr doit savoir où ta guitare ou ton micro est branché.')
  }
  starting = true
  takes = wanted
  set({ only: false })
  stopPreview()
  try {
    await engine.record(`${project.name} - ${tracks[0].name} ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`, [...new Set(heard.map((t) => t.input?.channel ?? 0))])
  } catch (e) {
    fail('L’enregistrement n’a pas démarré', e, { label: 'Audio et MIDI', run: () => set({ settings: true }) })
  } finally {
    // Le moteur annonce la prise un instant plus tard.
    setTimeout(() => (starting = false), 250)
  }
}
/** Tout le monde attend la même fin : R, Espace et « quitter » ne se disputent pas la prise. */
export const stopRecording = () => (stopping ??= endTake().finally(() => (stopping = null)))
async function endTake() {
  try {
    const take = await engine.finishTake()
    const sounds = await Promise.all(take.files.map(([, path]) => engine.importAudio(path)))
    set((s) => ({ sounds: { ...s.sounds, ...Object.fromEntries(sounds.map((x) => [x.id, x])) } }))
    let made: string[] = []
    edit((p) => void (made = placeTake(p, take, takes, get().sounds)))
    if (!made.length) return void tell('Rien à garder', take.notes.length || take.files.length ? 'La prise était trop courte.' : 'Gwerr n’a reçu aucune note pendant la prise.')
    set({ clips: made, open: made[0] })
    undoable('Prise gardée')
  } catch (e) {
    fail('La prise n’a pas pu être récupérée', e)
  }
}
/** Pendant une prise, on ne change pas ce qui l'enregistre. */
export const notWhileRecording = (what: string) => {
  if (!get().recording) return true
  tell('Une prise est en cours', `Arrête-la d’abord pour ${what}.`, { label: 'Arrêter', run: stopRecording })
  return false
}

/* ---------- Fichiers ---------- */

const remember = (path: string) => set((s) => ({ recent: [path, ...s.recent.filter((p) => p !== path)].slice(0, 40) }))
export const reveal = (path: string) => void revealItemInDir(path).catch((e) => fail('Dossier introuvable', e))
const shown = (path: string) => (native ? { label: 'Voir le fichier', run: () => reveal(path) } : undefined)

let saving: Promise<boolean> | null = null
export const useSaving = create<{ saving: boolean }>(() => ({ saving: false }))
/** Rend `false` si rien n'est enregistré : l'utilisateur renonce, ou c'est raté. `full` : l'extrait attend les plugins longs à ouvrir. */
export async function saveProject(as = false, full = false): Promise<boolean> {
  if (saving) {
    // Deux demandes rapprochées : la deuxième attend, puis n'écrit que s'il reste quelque chose à écrire.
    const ok = await saving
    return ok && (as || full || get().dirty) ? saveProject(as, full) : ok
  }
  if (!as && !full && !get().dirty && get().path) {
    done('Tout est déjà enregistré', { id: 'enregistrer' })
    return true
  }
  saving = write(as, full)
  useSaving.setState({ saving: true })
  try {
    return await saving
  } finally {
    saving = null
    useSaving.setState({ saving: false })
  }
}
async function write(as: boolean, full: boolean): Promise<boolean> {
  let target: string | null = null
  try {
    const before = get()
    target = (!as && before.path) || (await place(before.project.name, FILE[0].name, 'gwerr', native ? await engine.projectFolder() : undefined))
    if (!target) return false
    // Le projet porte le nom qu'on vient de donner à son fichier.
    const { project: open, sounds } = get()
    const project = target === before.path ? open : { ...open, name: fileName(target) }
    // Au pire, on écrit leurs derniers réglages connus : un plugin muet n'empêche pas d'enregistrer.
    await readStates().catch((e) => console.warn(e))
    const { content, sounds: files } = pack(project, sounds, fonts())
    await engine.save(target, project, content, files, full)
    // Des changements ont pu arriver pendant l'écriture : ils restent à enregistrer.
    set((s) => ({ path: target, saved: project, project: s.project === open ? project : { ...s.project, name: project.name }, dirty: s.project !== open }))
    remember(target)
    const lost = lostOf(project).length
    if (lost) warn(`« ${project.name} » enregistré, mais il manque ${many(lost, 'son')}`, 'Le fichier garde les clips, sans ce qu’ils jouaient.', { label: 'Retrouver…', run: relink })
    else done(`« ${project.name} » enregistré`, { id: 'enregistrer', action: before.path === target ? undefined : shown(target) })
    return true
  } catch (e) {
    fail('Rien n’a été enregistré', e, as || !target ? { label: 'Réessayer', run: () => saveProject(as) } : { label: 'Enregistrer sous…', run: () => saveProject(true) }, 'enregistrer')
    return false
  }
}
/** Renomme le projet, ou l'un de ses repères. */
export const rename = (what: string, name: string) => edit((p) => {
  const at = what === 'project' ? p : p.markers?.find((m) => m.id === what)
  if (at) at.name = name.trim().slice(0, what === 'project' ? 80 : 40) || at.name
})

/** Tout ce que le projet joue et qu'on ne trouve pas : des sons, et des soundfonts. */
export const lostOf = (project: Project, sounds = get().sounds, known: Record<string, unknown> = fonts()) => [...missingSounds(project, sounds), ...fontsOf(project).filter((f) => !known[f])]

/** Recharge les fichiers qu'un projet utilise ; ceux qui manquent restent silencieux. */
export async function loadSounds() {
  const wanted = lostOf(get().project)
  if (!wanted.length) return
  const results = await Promise.allSettled(wanted.map(async (path) => {
    if (!isFont(path)) return engine.importAudio(path)
    hold(await engine.fonts.load(path), false)
    return null
  }))
  const read = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const found = read.filter((x) => x !== null)
  set((s) => ({ sounds: { ...s.sounds, ...Object.fromEntries(found.map((x) => [x.id, x])) } }))
  resend()
  const lost = wanted.length - read.length
  if (lost) warn(lost > 1 ? `${lost} sons introuvables` : 'Un son est introuvable', 'Leurs clips restent en place, muets, en attendant.', { label: 'Retrouver…', run: relink })
}
/** Redonne leur fichier aux clips qui l'ont perdu, par le nom ; un seul son perdu accepte n'importe quel fichier. */
export async function relink() {
  try {
    const lost = lostOf(get().project)
    if (!lost.length) return done('Tous les sons sont là')
    const paths = await choose([{ name: 'Sons et soundfonts', extensions: [...SOUNDS, ...EXTENSIONS] }])
    if (!paths.length) return
    const pairs = lost.flatMap((id) => {
      const path = paths.find((p) => fileName(p).toLowerCase() === fileName(id).toLowerCase()) ?? (lost.length === 1 && paths.length === 1 ? paths[0] : undefined)
      return path ? [[id, path] as const] : []
    })
    const now = new Map<string, { id: string }>()
    for (const [id, path] of pairs) {
      if (isFont(id) !== isFont(path)) continue
      if (isFont(path)) {
        const font = await engine.fonts.import(path)
        hold(font, true)
        now.set(id, font)
      } else {
        const sound = await engine.importAudio(path)
        set((s) => ({ sounds: { ...s.sounds, [sound.id]: sound } }))
        now.set(id, sound)
      }
    }
    edit((p) => p.tracks.forEach((t) => {
      for (const c of t.clips) if (c.sample) c.sample = now.get(c.sample)?.id ?? c.sample
      if (t.instrument.kind === 'drums') for (const x of t.instrument.pads) x.sound = now.get(x.sound)?.id ?? x.sound
      if (t.instrument.kind === 'sampler') t.instrument.font = now.get(t.instrument.font)?.id ?? t.instrument.font
    }))
    if (now.size === lost.length) done(now.size > 1 ? `${now.size} sons retrouvés` : 'Son retrouvé')
    else warn(now.size ? `${now.size} sur ${lost.length} retrouvés` : 'Aucun de ces fichiers ne correspond', `Il manque encore : ${lost.filter((id) => !now.has(id)).slice(0, 3).map(fileName).join(', ')}${lost.length - now.size > 3 ? '…' : '.'}`, { label: 'Retrouver…', run: relink })
  } catch (e) {
    fail('Sons non retrouvés', e)
  }
}

/** Met un projet sur la table de travail. */
async function show(project: Project, path: string | null) {
  if (get().recording) await stopRecording()
  stopPreview()
  await engine.pause().catch(() => {})
  load(project, path)
  engine.seek(0)
  set({ screen: 'studio' })
  await loadSounds()
}

/** Sans chemin, demande lequel. */
export async function openProject(from?: string) {
  let path: string | undefined
  try {
    path = from ?? (native ? (await choose(OPENABLE, await engine.projectFolder(), false))[0] : await pickInPage(OPENABLE))
    if (!path) return
    // Déjà ouvert et rien à perdre : on y revient, tout simplement.
    if (path === get().path && !get().dirty) return void set({ screen: 'studio' })
    if (isForeign(path)) return await importProject(path)
    if (!(await mayLeave('replace'))) return
    await task('Ouverture du projet', async () => {
      const { content, sounds } = await engine.open(path!)
      const project = unpack(content, sounds)
      if (!project) throw new Error('Ce fichier ne contient pas un projet Gwerr.')
      await show(project, path!)
      remember(path!)
    }, { blocking: true })
  } catch (e) {
    const gone = path
    fail('Ce projet ne s’ouvre pas', e, from && gone ? { label: 'Retirer de l’accueil', run: () => forget(gone) } : { label: 'Choisir un autre', run: () => openProject() }, TASK)
  }
}
/** Dans la page, on confie le projet et ses sons d'un coup : le projet s'ouvre, les sons l'attendent. */
async function pickInPage(filters: typeof OPENABLE) {
  const picked = await choose([...filters, ...AUDIO])
  const path = picked.find((p) => /\.gwerr$/i.test(p) || isForeign(p))
  if (picked.length && !path) tell('Ce ne sont pas des projets', 'Choisis un fichier .gwerr, .flp, .rpp ou .als. Pour un son : Importer de l’audio.')
  return path
}
export async function forget(path: string) {
  set((s) => ({ recent: s.recent.filter((p) => p !== path) }))
  if (!native) await engine.forget(path).catch(() => {})
  window.dispatchEvent(new Event('focus'))
}

/** Convertit un projet d'un autre logiciel. Le fichier d'origine n'est jamais modifié. */
export async function importProject(from?: string) {
  try {
    const path = from ?? (native ? (await choose([FOREIGN_FILES], undefined, false))[0] : await pickInPage([FOREIGN_FILES]))
    if (!path || !(await mayLeave('replace'))) return
    await task('Conversion du projet', async () => {
      const read = await readForeign(path, await engine.readForeign(path))
      const places = await engine.locate(path, read.samples)
      const loaded = await Promise.allSettled(places.map((p) => (p ? engine.importAudio(p) : Promise.reject(new Error('introuvable')))))
      const found = new Map(loaded.flatMap((r, i) => (r.status === 'fulfilled' ? [[read.samples[i], r.value] as const] : [])))
      set((s) => ({ sounds: { ...s.sounds, ...Object.fromEntries([...found.values()].map((x) => [x.id, x])) } }))
      await show(settle(read, found), null)
      // Aucun fichier Gwerr ne le contient encore.
      set({ dirty: true, saved: null })
      const missing = read.samples.length - found.size
      if (missing) read.lost.push(missing > 1 ? `${missing} fichiers audio sont introuvables.` : 'Un fichier audio est introuvable.')
      if (read.lost.length) warn(`« ${read.project.name} » importé, à un détail près`, read.lost.join(' '))
      else done(`« ${read.project.name} » importé`, { description: 'Tout a suivi. L’original n’a pas été touché.' })
    }, { blocking: true })
  } catch (e) {
    fail('Ce projet ne se convertit pas', e, undefined, TASK)
  }
}

export const newProject = (project = emptyProject()) => void show(project, null).catch((e) => fail('Nouveau projet impossible', e))

/** Ajoute des fichiers audio au projet, chacun sur sa piste. Les ratés sont annoncés ensemble. */
export async function addSounds(paths: string[], at = Math.floor(clock.beat)) {
  if (!paths.length) return
  await task(paths.length > 1 ? `Import de ${paths.length} sons` : 'Import du son', async (progress) => {
    const bad: string[] = []
    let reason: unknown
    let added = 0
    let full = false
    for (const [i, path] of paths.entries()) {
      progress(i / paths.length)
      try {
        const sound = await engine.importAudio(path)
        set((s) => ({ sounds: { ...s.sounds, [sound.id]: sound } }))
        if (addSound(sound, at)) added++
        else { full = true; break }
      } catch (e) {
        bad.push(fileName(path))
        reason = e
      }
    }
    if (bad.length === 1) fail('Un son n’a pas pu être importé', reason, undefined, TASK)
    else if (bad.length) warn(`${bad.length} sons n’ont pas pu être importés`, `${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''} : ce ne sont pas des fichiers audio lisibles.`)
    if (full) tooMany()
    if (added) done(added > 1 ? `${added} sons ajoutés, une piste chacun` : 'Son ajouté sur une nouvelle piste')
  })
}
export async function importAudio() {
  try {
    await addSounds(await choose(AUDIO))
  } catch (e) {
    fail('Import impossible', e)
  }
}

let stopped = false
/** Rejette quand rien n'est écrit : le bouton Exporter revient alors à son état de départ. */
export async function exportWav() {
  const { project } = get()
  if (!projectEnd(project)) {
    tell('Rien à exporter', 'Pose d’abord un clip dans l’arrangement.')
    throw new Cancelled()
  }
  stopped = false
  try {
    const path = await place(project.name, 'WAV 24 bits, 48 kHz', 'wav')
    if (!path) throw new Cancelled()
    const ok = await task('Export', async (progress) => {
      const seconds = await engine.exportWav(path, project, progress)
      if (stopped) throw new Cancelled()
      const heard = project.tracks.filter((t) => t.clips.length)
      const solo = heard.filter((t) => t.solo)
      // Ce qui surprend après coup se dit tout de suite.
      const less = solo.length ? ` Seulement ${many(solo.length, 'piste')} en solo sur ${heard.length}.` : heard.some((t) => t.mute) ? ` Sans ${many(heard.filter((t) => t.mute).length, 'piste')} muette${heard.filter((t) => t.mute).length > 1 ? 's' : ''}.` : ''
      done(`« ${fileName(path)} » exporté`, { id: TASK, description: `${Math.floor(seconds / 60)} min ${String(Math.round(seconds % 60)).padStart(2, '0')} s, WAV 24 bits.${less}`, action: shown(path) })
      return true
    }, { stop: () => { stopped = true; engine.cancelExport() } })
    if (!ok) throw new Cancelled()
  } catch (e) {
    if (stopped) tell('Export arrêté', 'Aucun fichier n’a été écrit.')
    else if (!cancelled(e)) fail('Export impossible', e, { label: 'Réessayer', run: exportQuietly }, TASK)
    throw e
  }
}
/** Pour le clavier et les menus : tout est déjà dit à l'écran. */
export const exportQuietly = () => void exportWav().catch(() => {})

/** Choisit un fichier `.mid` et en fait des pistes. Passe par la page : rien à demander à Rust. */
export function importMidi() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.mid,.midi'
  input.onchange = () => input.files?.[0] && void readMidiFile(input.files[0])
  input.click()
}
async function readMidiFile(file: File) {
  try {
    const { bpm, parts } = readMidi(await file.arrayBuffer())
    // Un projet encore vide prend le tempo du morceau ; un projet commencé garde le sien.
    if (bpm && !projectEnd(get().project)) edit((p) => void (p.bpm = bpm))
    const added = parts.filter((part) => addTrack(midiTrack(part), midiTrack(part)(0).clips[0])).length
    if (added < parts.length) warn(FULL[0], `${many(added, 'piste')} ajoutée${added > 1 ? 's' : ''} sur ${parts.length}.`)
    else done(added > 1 ? `${added} pistes ajoutées` : 'Piste ajoutée')
  } catch (e) {
    fail('Ce fichier MIDI ne se lit pas', e)
  }
}

/** Des fichiers lâchés sur la fenêtre : chacun va où il doit aller. */
export async function dropFiles(list: File[], at?: number) {
  const kind = (f: File) => f.name.split('.').at(-1)!.toLowerCase()
  const project = list.find((f) => kind(f) === 'gwerr' || FOREIGN.includes(kind(f)))
  const sounds = list.filter((f) => SOUNDS.includes(kind(f)))
  const midi = list.filter((f) => /^midi?$/.test(kind(f)))
  const soundfonts = list.filter((f) => isFont(f.name))
  try {
    if (project && native && kind(project) !== 'gwerr') return void tell('Choisis-le plutôt dans la liste', 'Gwerr a besoin de savoir où est ce projet pour retrouver ses sons.', { label: 'Choisir…', run: () => importProject() })
    if (project) {
      const paths = native ? [await engine.keep(fileName(project.name), new Uint8Array(await project.arrayBuffer()))] : dropInPage(list)
      return void (await openProject(paths[native ? 0 : list.indexOf(project)]))
    }
    if (sounds.length) await addSounds(native ? await Promise.all(sounds.map(async (f) => engine.keepSound(f.name, new Uint8Array(await f.arrayBuffer())))) : dropInPage(sounds), at)
    for (const f of midi) await readMidiFile(f)
    if (soundfonts.length) await keepFonts(soundfonts, dropInPage)
    if (!sounds.length && !midi.length && !soundfonts.length) tell('Gwerr ne lit pas ce fichier', 'Dépose un projet (.gwerr, .flp, .rpp, .als), un son (WAV, MP3, FLAC, OGG, M4A), une soundfont (.sf2) ou un fichier MIDI.')
  } catch (e) {
    fail('Ce fichier n’a pas pu être ajouté', e)
  }
}

/* ---------- Pistes ---------- */

export function deleteTrack(id: number) {
  const track = get().project.tracks.find((t) => t.id === id)
  if (!track || !notWhileRecording('supprimer une piste')) return
  removeTrack(id)
  undoable(`Piste « ${track.name} » supprimée`)
}
export function deleteBus(id: number) {
  const { project } = get()
  const bus = project.buses?.find((b) => b.id === id)
  if (!bus || !notWhileRecording('supprimer un bus')) return
  removeBus(id)
  const n = project.tracks.filter((t) => t.output === id).length
  undoable(`« ${bus.name} » supprimé${n ? `, ${n > 1 ? `${n} pistes repassent` : 'sa piste repasse'} par la sortie` : ''}`)
}
/** `track` : la piste qui doit y sortir. */
export const newBus = (track?: number) => void (addBus(track) || tell('Plus de place pour un bus', `Gwerr en accepte ${MAX_BUSES}.`))
/** Donne une entrée à une piste audio, et ouvre les réglages si aucune carte n'est choisie. */
export function setInput(id: number, channel: 0 | 1 | 2 | null) {
  if (!notWhileRecording('changer d’entrée')) return
  editTrack(id, (t) => void (t.input = channel === null ? undefined : { channel, monitor: t.input?.monitor ?? false }))
  if (channel !== null && !get().audio.input) set({ settings: true })
}
