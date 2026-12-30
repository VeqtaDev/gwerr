/** Les plugins VST3 : la liste de ceux du PC, et ceux du projet, ouverts et refermés au fil de ce qu'il contient. */
import { create } from 'zustand'
import { engine, native, type Listed, type PluginNews, type Shelf } from '@/lib/engine'
import { explain } from '@/lib/explain'
import { done, fail, tell, warn, whisper } from '@/lib/say'
import { togglePlay, tooMany } from './actions'
import { isBus, type Channel } from './automation'
import { plugsOf, states } from './plugs'
import { blankTrack } from './presets'
import { addTrack, edit, editBus, editTrack, get, keepSoon, resend, set, useStore } from './store'
import { task, useTask } from './tasks'
import { uid, type Plug, type Project } from './types'
import { mac } from '@/lib/mac'

/** `absent` : rien de tel sur ce PC. Une phrase : pourquoi il ne s'ouvre pas. */
export type Condition = 'opening' | 'open' | 'absent' | { problem: string }
type Rack = {
  shelf: Shelf | null
  slots: Record<string, Condition>
  /** Ceux dont la fenêtre est ouverte. */
  shown: string[]
  /** Celui dont Gwerr dessine les réglages, faute de fenêtre à lui. */
  panel: Plug | null
  /** Ce qu'on est en train de choisir : un effet pour cette tranche, ou un instrument. */
  picking: { effect: { bus: boolean; id: number } } | { instrument: number | null } | null
}
export const useRack = create<Rack>(() => ({ shelf: null, slots: {}, shown: [], panel: null, picking: null }))
const rack = useRack.getState
const mark = (id: string, now: Condition) => useRack.setState((s) => ({ slots: { ...s.slots, [id]: now } }))

/* ---------- La liste ---------- */

export async function readShelf() {
  if (!native || mac || rack().shelf) return
  await engine.plugins.list().then((shelf) => useRack.setState({ shelf })).catch((e) => fail('La liste des plugins ne s’ouvre pas', e))
}
export async function scan(again = false) {
  const before = rack().shelf?.plugins.length ?? 0
  try {
    const shelf = await task('Recherche des plugins', (progress) => engine.plugins.scan(again, progress))
    if (!shelf) return
    useRack.setState({ shelf })
    const n = shelf.plugins.length
    if (!n) tell('Aucun plugin VST3 trouvé', 'Gwerr a cherché dans les dossiers habituels de Windows. S’ils sont ailleurs, ajoute leur dossier.', { label: 'Ajouter…', run: addFolder })
    else done(n === before ? 'Aucun nouveau plugin' : n > 1 ? `${n} plugins prêts` : 'Un plugin prêt', shelf.broken.length ? { description: shelf.broken.length > 1 ? `${shelf.broken.length} fichiers n’ont pas pu être lus.` : 'Un fichier n’a pas pu être lu.' } : {})
    retry()
  } catch (e) {
    fail('La recherche a échoué', e, { label: 'Réessayer', run: () => scan(again) })
  }
}
export async function addFolder() {
  const path = await engine.plugins.pickFolder().catch(() => null)
  if (!path) return
  try {
    useRack.setState({ shelf: await engine.plugins.folder(path, true) })
    await scan()
  } catch (e) {
    fail('Ce dossier n’a pas pu être ajouté', e)
  }
}
export const dropFolder = (path: string) =>
  engine.plugins.folder(path, false).then((shelf) => { useRack.setState({ shelf }); return scan() }).catch((e) => fail('Ce dossier n’a pas pu être retiré', e))

/* ---------- Ceux du projet ---------- */

/** Un seul à la fois, dans l'ordre : deux ouvertures mêlées se gêneraient. */
let line: Promise<unknown> = Promise.resolve()
const next = (f: () => Promise<unknown>) => void (line = line.then(f).catch((e) => console.error('Plugin', e)))
/** Quand chacun s'est ouvert : en s'ouvrant, beaucoup annoncent des changements que personne n'a faits. */
const since = new Map<string, number>()
let lost: string[] = []

function open(p: Plug) {
  mark(p.id, 'opening')
  next(async () => {
    // Retiré pendant qu'il attendait son tour : il s'ouvrira si on annule.
    if (!plugsOf(get().project).some((x) => x.id === p.id)) return useRack.setState((s) => ({ slots: Object.fromEntries(Object.entries(s.slots).filter(([k]) => k !== p.id)) }))
    try {
      await engine.plugins.load(p.id, p.class, states.get(p.id) ?? p.state, p.copy)
      since.set(p.id, performance.now())
      mark(p.id, 'open')
      resend()
    } catch (e) {
      const why = explain(e)
      const absent = e === 'absent'
      mark(p.id, absent ? 'absent' : { problem: why })
      if (absent) lost.push(p.name)
      else fail(`« ${p.name} » ne s’ouvre pas`, e, { label: 'Réessayer', run: () => reopen(p) }, `plugin ${p.id}`)
    }
  })
}
const idle = () => new Promise<void>((done) => {
  if (!useTask.getState().task) return done()
  const stop = useTask.subscribe((s) => { if (!s.task) { stop(); done() } })
})
/** Une fois la file vide : ce qui manque se dit en une fois. */
function tellLost() {
  next(async () => {
    const names = [...new Set(lost)]
    lost = []
    if (!names.length) return
    // Jamais cherché : c'est le moment, une fois le projet affiché.
    if (!rack().shelf?.scanned) return void idle().then(() => scan())
    warn(names.length > 1 ? `${names.length} plugins manquent sur ce PC` : `« ${names[0]} » n’est pas sur ce PC`, `${names.length > 1 ? `${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}. ` : ''}${names.length > 1 ? 'Leur' : 'Sa'} place et ${names.length > 1 ? 'leurs' : 'ses'} réglages sont gardés, sans le son.`, { label: 'Chercher', run: () => scan() })
  })
}
/** Redonne sa chance à un plugin qui ne s'est pas ouvert. */
export function reopen(p: Plug) {
  next(() => engine.plugins.forgive(p.class))
  open(p)
}
function retry() {
  const { slots } = rack()
  for (const p of plugsOf(get().project)) if (slots[p.id] === 'absent') open(p)
  if (Object.values(rack().slots).includes('opening')) tellLost()
}

function follow(project: Project, fresh: boolean) {
  const all = plugsOf(project)
  if (fresh) {
    // Un autre projet, sans rien à défaire : ses plugins remplacent ceux d'avant.
    const ids = all.map((p) => p.id)
    if (Object.keys(rack().slots).some((id) => !ids.includes(id))) {
      next(() => engine.plugins.keep(ids))
      useRack.setState((s) => ({ slots: Object.fromEntries(Object.entries(s.slots).filter(([id]) => ids.includes(id))), shown: s.shown.filter((id) => ids.includes(id)), panel: null }))
      for (const id of states.keys()) if (!ids.includes(id)) states.delete(id)
    }
  }
  const asked = all.filter((p) => !rack().slots[p.id])
  if (!asked.length) return
  asked.forEach(open)
  tellLost()
}

/** Relit les réglages de tous les plugins ouverts. */
export async function readStates() {
  const ids = Object.entries(rack().slots).filter(([, c]) => c === 'open').map(([id]) => id)
  if (ids.length) for (const [id, state] of await engine.plugins.states(ids)) states.set(id, state)
}
let reading = 0
/** Un réglage a bougé dans une fenêtre de plugin : le projet n'est plus celui du fichier. */
export function touched() {
  if (!get().dirty || get().saved) set({ dirty: true, saved: null })
  clearTimeout(reading)
  reading = window.setTimeout(() => void readStates().then(keepSoon).catch((e) => console.warn(e)), 800)
}

function hear({ id, what }: PluginNews) {
  if (what === 'changed') resend()
  else if (what === 'space') togglePlay()
  else if (what === 'closed') useRack.setState((s) => ({ shown: s.shown.filter((x) => x !== id) }))
  // En s'ouvrant, un plugin règle ses propres boutons ; ensuite, sa fenêtre est là ou ce n'est pas nous.
  else if (rack().shown.includes(id) || performance.now() - (since.get(id) ?? Infinity) > 1_500) touched()
}
let started = false
/** Au démarrage, une fois le moteur prêt. */
export function startPlugins() {
  if (!native || started) return
  started = true
  engine.plugins.onNews(hear)
  // La page a pu être rechargée : ce qui était ouvert avant elle n'a plus de maître.
  next(() => engine.plugins.keep([]))
  void readShelf().then(() => {
    follow(get().project, true)
    useStore.subscribe((s, before) => { if (s.project !== before.project) follow(s.project, !s.past.length && !s.future.length) })
  })
}

/* ---------- Les gestes ---------- */

const plugOf = (x: Listed): Plug => ({ id: uid() + uid(), on: true, class: x.class, name: x.name, vendor: x.vendor })
const editChannel = (c: { bus: boolean; id: number }, recipe: (c: { effects?: Plug[] }) => void) => (c.bus ? editBus(c.id, recipe) : editTrack(c.id, recipe))
export const refOf = (c: Channel) => ({ bus: isBus(c), id: c.id })

export function addInstrument(x: Listed) {
  const plugin = plugOf(x)
  if (!addTrack((slot) => ({ ...blankTrack(slot), name: x.name.slice(0, 40), color: 'mint', instrument: { kind: 'plugin', plugin } }))) return tooMany()
  whisper(`${x.name} : piste ajoutée`)
  whenOpen(plugin)
}
/** Remplace l'instrument d'une piste ; ses clips restent. */
export function setInstrument(track: number, x: Listed) {
  const plugin = plugOf(x)
  editTrack(track, (t) => void (t.instrument = { kind: 'plugin', plugin }))
  whenOpen(plugin)
}
export const MOST_EFFECTS = 16
export function addEffect(c: { bus: boolean; id: number }, x: Listed) {
  const p = plugOf(x)
  let full = false
  editChannel(c, (c) => { if ((c.effects ??= []).length >= MOST_EFFECTS) full = true; else c.effects.push(p) })
  if (full) return tell(`${MOST_EFFECTS} effets au plus`, 'Au-delà, passe par un bus : il a les siens.')
  whenOpen(p)
}
export const removeEffect = (c: { bus: boolean; id: number }, id: string) => editChannel(c, (c) => void (c.effects = c.effects?.filter((x) => x.id !== id)))
export const moveEffect = (c: { bus: boolean; id: number }, id: string, by: number) => editChannel(c, (c) => {
  const at = c.effects?.findIndex((x) => x.id === id) ?? -1
  if (at >= 0 && at + by >= 0 && at + by < c.effects!.length) c.effects!.splice(at + by, 0, ...c.effects!.splice(at, 1))
})
/** Débranché, un plugin reste ouvert et garde ses réglages. */
export const switchPlug = (id: string) => edit((p) => { const x = plugsOf(p).find((x) => x.id === id); if (x) x.on = !x.on })

/** Ce qu'on vient d'ajouter se règle aussitôt. */
function whenOpen(p: Plug) {
  next(async () => { if (rack().slots[p.id] === 'open') await showPlug(p) })
}
let showing = ''
export async function showPlug(p: Plug) {
  // Un double-clic n'ouvre qu'une fenêtre.
  if (showing === p.id) return
  showing = p.id
  try {
    if (await engine.plugins.show(p.id, p.name)) useRack.setState((s) => ({ shown: [...new Set([...s.shown, p.id])] }))
    else useRack.setState({ panel: p })
  } catch (e) {
    fail(`« ${p.name} » ne montre pas sa fenêtre`, e)
  } finally {
    showing = ''
  }
}
