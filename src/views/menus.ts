/** Ce que propose le clic droit, endroit par endroit. */
import { openMenu, write, type Entry } from '@/components/gwerr/ContextMenu'
import { beatNow, choose, engine, native } from '@/lib/engine'
import { togglePreview } from '@/lib/player'
import { fail, tell } from '@/lib/say'
import { ask, deleteBus, deleteTrack, forget, importAudio, newBus, openProject, reveal, setInput, tooMany, toStart } from '@/project/actions'
import { canAutomate, laneOf, PARAMS } from '@/project/automation'
import * as ed from '@/project/editing'
import { arpeggiate, chop, glue, humanize, legato, quantize, rotate, strum, transpose } from '@/project/notes'
import { dropFont, fontPresets, fonts, originOf, usersOf, type Font } from '@/project/fonts'
import { fits, giveTo, listen } from '@/project/listen'
import { GROUPS, PRESETS, type Preset } from '@/project/presets'
import { addClip, addPreset, addSound, edit, editBus, editClip, editTrack, findClip, get, openClip, route, selectTrack, set, soundClip, splitAt } from '@/project/store'
import { COLOR_LABELS, COLORS, playedAs, readTempo, type Bus, type ColorName, type Param, type Sound, type Track } from '@/project/types'
import { COMMANDS, showCurve } from './Toolbar'

type At = Parameters<typeof openMenu>[0]
const grids = [[1, 'Noires'], [0.5, 'Croches'], [0.25, 'Doubles croches'], [0.125, 'Triples croches']] as const
const colors = (now: ColorName, pick: (c: ColorName) => void): Entry => ({ label: 'Couleur', items: COLORS.map((c) => ({ label: COLOR_LABELS[c], color: c, on: c === now, run: () => pick(c) })) })
const rename = async (what: string, value: string, save: (name: string) => void) => {
  const name = await write({ title: `Renommer ${what}`, value, label: 'Nom', ok: 'Renommer' })
  if (name) save(name)
}
const added = (ok: unknown) => { if (!ok) tooMany() }

/* ---------- Arrangement ---------- */

export function clipMenu(e: At, id: string, beat: number) {
  const found = findClip(get().project, id)
  if (!found) return
  const { track, clip } = found
  // Le clic droit agit sur ce qui est choisi ; sur un autre clip, il le choisit d'abord.
  if (!get().clips.includes(id)) set({ clips: [id], open: id, track: track.id })
  const { project, clips } = get()
  const some = project.tracks.flatMap((t) => t.clips.filter((c) => clips.includes(c.id)))
  const many = some.length > 1
  const from = Math.min(...some.map((c) => c.start))
  const to = Math.max(...some.map((c) => c.start + c.length))
  const stretched = clip.tempo !== undefined
  openMenu(e, [
    !many && { label: 'Ouvrir dans l’éditeur', run: () => openClip(id) },
    !many && { label: 'Renommer…', run: () => rename('le clip', clip.name, (name) => editClip(id, (c) => void (c.name = name))) },
    '-',
    { label: 'Copier', keys: 'Ctrl C', run: () => ed.copyAloud(false) },
    { label: 'Couper', keys: 'Ctrl X', run: () => ed.cut(false) },
    { label: 'Dupliquer', keys: 'Ctrl B', run: () => ed.duplicate(false) },
    '-',
    { label: 'Trancher ici', off: !some.some((c) => beat > c.start + 0.02 && beat < c.start + c.length - 0.02), run: () => splitAt(beat) },
    { label: 'Muet', keys: 'Alt M', on: some.every((c) => !!c.muted), run: ed.muteClips },
    { label: many ? 'Mettre en boucle ces clips' : 'Mettre en boucle ce clip', run: () => edit((p) => { p.looping = true; p.loopStart = from; p.loopEnd = to }) },
    !many && { label: 'N’écouter que lui', keys: 'L', on: get().only, run: () => { set({ open: id }); ed.toggleOnly() } },
    !!clip.sample && !many && { label: 'Suivre le tempo', on: stretched, run: () => editClip(id, (c) => (stretched ? ed.unstretchClip(c, project.bpm) : ed.stretchClip(c, { ...c }, readTempo(c, project.bpm), project.bpm))) },
    '-',
    { label: many ? `Supprimer ces ${some.length} clips` : 'Supprimer', keys: 'Suppr', danger: true, run: ed.removeClips },
  ])
}

export function laneMenu(e: At, track: Track | undefined, beat: number) {
  if (track) selectTrack(track.id)
  const bar = Math.floor(beat / 4) * 4
  const audio = track?.instrument.kind === 'audio'
  openMenu(e, [
    !!track && !audio && { label: 'Créer un clip ici', run: () => addClip(track, bar) },
    audio && { label: 'Importer de l’audio…', keys: 'Ctrl I', run: importAudio },
    { label: 'Coller ici', off: !ed.canPaste('clips'), run: () => ed.paste(beat) },
    '-',
    { label: 'Lire à partir d’ici', run: () => { engine.seek(beat); void engine.play().catch((x) => fail('Lecture impossible', x)) } },
    { label: 'Poser un repère…', run: () => ed.addMarker(Math.round(beat)) },
    { label: 'Tout choisir', keys: 'Ctrl A', run: () => ed.selectAll(false) },
    { label: 'Voir tout le morceau', keys: 'Z', run: COMMANDS.fit },
    '-',
    { label: 'Ajouter une piste', items: newTracks() },
    !!track && { label: `Piste « ${track.name} »`, items: trackItems(track) },
  ])
}
const newTracks = (): Entry[] => GROUPS.map((g) => ({ label: g.name, items: PRESETS.filter((p) => p.group === g.id).map((p) => ({ label: p.name, run: () => added(addPreset(p)) })) }))

function trackItems(track: Track): Entry[] {
  const { project } = get()
  const at = project.tracks.findIndex((t) => t.id === track.id)
  const change = (recipe: (t: Track) => void) => () => editTrack(track.id, recipe)
  const buses = project.buses ?? []
  const list: (Entry | false)[] = [
    { label: 'Renommer…', run: () => rename('la piste', track.name, (name) => editTrack(track.id, (t) => void (t.name = name))) },
    colors(track.color, (c) => editTrack(track.id, (t) => void (t.color = c))),
    '-',
    { label: 'Muet', keys: 'M', on: track.mute, run: change((t) => void (t.mute = !t.mute)) },
    { label: 'Solo', keys: 'S', on: track.solo, run: change((t) => void (t.solo = !t.solo)) },
    project.tracks.some((t) => t.solo || t.mute) && { label: 'Tout remettre à l’écoute', on: false, run: () => edit((p) => p.tracks.forEach((t) => { t.solo = t.mute = false })) },
    track.instrument.kind === 'audio' && { label: 'Entrée', on: false, items: ([[null, 'Aucune'], [0, 'Entrée 1'], [1, 'Entrée 2'], [2, 'Entrées 1 et 2']] as const).map(([v, label]) => ({ label, on: (track.input?.channel ?? null) === v, run: () => setInput(track.id, v) })) },
    { label: 'Sortie', on: false, items: [{ label: 'Sortie générale', on: track.output === undefined, run: change((t) => route(t, undefined)) }, ...buses.map((b): Entry => ({ label: b.name, on: track.output === b.id, run: change((t) => route(t, b.id)) })), '-', { label: 'Nouveau bus', run: () => newBus(track.id) }] },
    { label: 'Montrer une courbe', on: false, items: PARAMS.filter((p) => canAutomate(track, p.id)).map((p) => ({ label: p.label, on: !!laneOf(track, p.id), run: () => { selectTrack(track.id); showCurve(p.id) } })) },
    '-',
    { label: 'Dupliquer', keys: 'Alt C', run: () => { selectTrack(track.id); COMMANDS.duplicateTrack() } },
    { label: 'Monter', keys: 'Alt ↑', off: at === 0, run: () => { selectTrack(track.id); ed.moveTrack(-1) } },
    { label: 'Descendre', keys: 'Alt ↓', off: at === project.tracks.length - 1, run: () => { selectTrack(track.id); ed.moveTrack(1) } },
    '-',
    { label: 'Supprimer', danger: true, run: () => deleteTrack(track.id) },
  ]
  return list.filter((x): x is Entry => !!x)
}
export const trackMenu = (e: At, track: Track) => { selectTrack(track.id); openMenu(e, trackItems(track)) }
/** Sous la dernière piste. */
export const tracksMenu = (e: At) => openMenu(e, [{ label: 'Ajouter une piste', items: newTracks() }, { label: 'Importer de l’audio…', keys: 'Ctrl I', run: importAudio }, { label: 'Importer un fichier MIDI…', run: COMMANDS.midi }])

export function rulerMenu(e: At, beat: number) {
  const { looping, loopStart, loopEnd } = get().project
  const bar = Math.floor(beat / 4) * 4
  openMenu(e, [
    { label: 'Lire à partir d’ici', run: () => { engine.seek(beat); void engine.play().catch((x) => fail('Lecture impossible', x)) } },
    { label: 'Poser un repère ici…', run: () => ed.addMarker(Math.round(beat)) },
    '-',
    { label: 'Boucle', keys: 'C', on: looping, run: COMMANDS.loop },
    { label: 'Commencer la boucle ici', off: looping && bar >= loopEnd, run: () => edit((p) => { p.loopEnd = Math.max(loopEnd, bar + 4); p.loopStart = bar; p.looping = true }) },
    { label: 'Finir la boucle ici', off: bar <= loopStart, run: () => edit((p) => { p.loopEnd = bar; p.looping = true }) },
    '-',
    { label: 'Métronome', keys: 'K', on: get().project.metronome, run: COMMANDS.metronome },
    { label: 'Voir tout le morceau', keys: 'Z', on: false, run: COMMANDS.fit },
  ])
}
export function markerMenu(e: At, id: string) {
  const list = get().project.markers ?? []
  const at = list.findIndex((m) => m.id === id)
  if (at < 0) return
  const next = list[at + 1]
  openMenu(e, [
    { label: 'Y aller', run: () => engine.seek(list[at].beat) },
    { label: 'Renommer…', run: () => set({ renaming: id }) },
    { label: 'Mettre en boucle jusqu’au suivant', off: !next, run: () => edit((p) => { p.looping = true; p.loopStart = list[at].beat; p.loopEnd = next.beat }) },
    '-',
    { label: 'Supprimer', danger: true, run: () => ed.removeMarker(id) },
  ])
}

/** Dans une courbe, à côté d'un point. */
export function curveMenu(e: At, param: Param, params: { id: Param; label: string; used: boolean }[], clear: (() => void) | null) {
  openMenu(e, [
    ...params.map((p): Entry => ({ label: p.used ? `${p.label} · en service` : p.label, on: p.id === param, run: () => showCurve(p.id) })),
    '-',
    { label: 'Revenir aux clips', keys: 'A', on: false, run: COMMANDS.curves },
    { label: 'Effacer cette courbe', on: false, off: !clear, danger: true, run: () => clear?.() },
  ])
}

/* ---------- Éditeur ---------- */

export function rollMenu(e: At, beat: number, pattern: number) {
  const n = get().notes.length
  const { snap, ghosts } = get()
  const tool = (label: string, keys: string, what: Parameters<typeof ed.applyTool>[0]): Entry => ({ label, keys, run: () => ed.applyTool(what) })
  openMenu(e, [
    { label: 'Copier', keys: 'Ctrl C', off: !n, run: () => ed.copyAloud(true) },
    { label: 'Couper', keys: 'Ctrl X', off: !n, run: () => ed.cut(true) },
    { label: 'Coller ici', off: !ed.canPaste('notes'), run: () => ed.paste(Math.min(Math.floor(beat / snap) * snap, pattern - snap)) },
    { label: 'Dupliquer', keys: 'Ctrl B', run: () => ed.duplicate(true) },
    { label: 'Tout choisir', keys: 'Ctrl A', run: () => ed.selectAll(true) },
    '-',
    { label: 'Caler sur la grille', keys: 'Ctrl Q', run: () => ed.applyTool(quantize) },
    { label: 'Transformer', items: [
      tool('Lier les notes', 'Ctrl L', legato), tool('Réunir les notes', 'Ctrl G', glue), tool('Trancher à la grille', 'Ctrl U', chop), tool('Varier la force', 'Alt R', humanize),
      tool('Gratter les accords', 'Alt S', strum), tool('Arpéger vers l’aigu', 'Alt A', arpeggiate('up')), tool('Arpéger vers le grave', '', arpeggiate('down')), '-',
      tool('Une octave plus haut', 'Ctrl ↑', transpose(12)), tool('Une octave plus bas', 'Ctrl ↓', transpose(-12)), { label: 'Glisser vers ces notes', keys: 'Alt G', run: ed.toggleSlide },
    ] },
    { label: 'Grille', items: grids.map(([v, label]) => ({ label, on: v === snap, run: () => set({ snap: v }) })) },
    { label: ghosts ? 'Masquer les notes des autres pistes' : 'Montrer les notes des autres pistes', keys: 'Alt V', run: COMMANDS.ghosts },
    '-',
    { label: n > 1 ? `Supprimer ces ${n} notes` : 'Supprimer', keys: 'Suppr', off: !n, danger: true, run: ed.removeNotes },
  ])
}

/** Les percussions d'usine, par familles : leur identifiant dit laquelle. */
export const SOUND_GROUPS = [
  { name: 'Grosses caisses', has: /^kick/ }, { name: 'Caisses claires et claps', has: /^(snare|clap|snap|rim)/ }, { name: 'Charleys et cymbales', has: /^(hat|ride|crash$)/ },
  { name: 'Percussions', has: /^(shaker|tambourine|tom|conga|bell|triangle)/ }, { name: 'Effets', has: /^(riser|crash-reverse|impact|vinyl)/ },
]

/** Une ligne du séquenceur : son nom, ou une case vide. */
export function padMenu(e: At, track: Track, row: number) {
  set({ pad: row })
  if (track.instrument.kind !== 'drums') return
  const pad = track.instrument.pads[row]
  const { sounds } = get()
  const swap = (id: string) => editTrack(track.id, (t) => { if (t.instrument.kind === 'drums') t.instrument.pads[row].sound = id })
  openMenu(e, [
    { label: 'Écouter', run: () => engine.noteOn(track.id, row, 0.9) },
    '-',
    { label: 'Un coup tous les 2 pas', run: () => ed.fillRow(2) },
    { label: 'Un coup tous les 4 pas', run: () => ed.fillRow(4) },
    { label: 'Un coup tous les 8 pas', run: () => ed.fillRow(8) },
    { label: 'Au hasard', run: () => ed.fillRow(1, 0.4) },
    { label: 'Décaler toutes les lignes', items: [{ label: 'À gauche', keys: 'Ctrl Maj ←', run: () => ed.applyTool(rotate(-1)) }, { label: 'À droite', keys: 'Ctrl Maj →', run: () => ed.applyTool(rotate(1)) }] },
    '-',
    { label: 'Changer le son', items: SOUND_GROUPS.map((g) => ({ label: g.name, items: Object.values(sounds).filter((s) => s.factory && g.has.test(s.id)).map((s) => ({ label: s.name, on: s.id === pad?.sound, run: () => { swap(s.id); engine.audition(s.id) } })) })) },
    { label: 'Prendre un de mes fichiers…', run: () => pickSound(swap) },
    '-',
    { label: 'Vider la ligne', danger: true, run: () => ed.fillRow(0) },
  ])
}
async function pickSound(use: (id: string) => void) {
  try {
    const [path] = await choose([{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac'] }], undefined, false)
    if (!path) return
    const sound = await engine.importAudio(path)
    set((s) => ({ sounds: { ...s.sounds, [sound.id]: sound } }))
    use(sound.id)
  } catch (x) {
    fail('Ce son n’a pas pu être chargé', x)
  }
}

/* ---------- Mixage ---------- */

export function busMenu(e: At, bus: Bus) {
  set({ bus: bus.id })
  openMenu(e, [
    { label: 'Régler', run: () => set({ bus: bus.id, inspector: true }) },
    { label: 'Renommer…', run: () => rename('le bus', bus.name, (name) => editBus(bus.id, (b) => void (b.name = name))) },
    colors(bus.color, (c) => editBus(bus.id, (b) => void (b.color = c))),
    { label: 'Montrer une courbe', on: false, items: PARAMS.filter((p) => canAutomate(bus, p.id)).map((p) => ({ label: p.label, on: !!laneOf(bus, p.id), run: () => { set({ bus: bus.id }); showCurve(p.id) } })) },
    { label: 'Muet', on: bus.mute, run: () => editBus(bus.id, (b) => void (b.mute = !b.mute)) },
    '-',
    { label: 'Supprimer', danger: true, run: () => deleteBus(bus.id) },
  ])
}
export const mixerMenu = (e: At) => openMenu(e, [{ label: 'Nouveau bus', run: () => newBus() }, { label: 'Ajouter une piste', items: newTracks() }, '-', { label: 'Tout remettre à l’écoute', run: () => edit((p) => { p.tracks.forEach((t) => { t.solo = t.mute = false }); p.buses?.forEach((b) => void (b.mute = false)) }) }])

/* ---------- Bibliothèque ---------- */

export function soundMenu(e: At, sound: Sound) {
  const { project, track, playing } = get()
  const drums = project.tracks.find((t) => t.id === track && t.instrument.kind === 'drums')
  const lane = project.tracks.find((t) => t.id === track && t.instrument.kind === 'audio')
  const beat = Math.round(beatNow())
  openMenu(e, [
    { label: 'Écouter', off: playing, run: () => engine.audition(sound.id) },
    '-',
    { label: 'Ajouter sur une nouvelle piste', run: () => added(addSound(sound, beat)) },
    !!lane && { label: `Poser sur « ${lane.name} »`, run: () => editTrack(lane.id, (t) => void t.clips.push(soundClip(sound, beat, project.bpm))) },
    !!drums && drums.instrument.kind === 'drums' && { label: `Mettre sur un pad de « ${drums.name} »`, items: drums.instrument.pads.map((p, i) => ({ label: get().sounds[p.sound]?.name ?? p.sound, on: p.sound === sound.id, run: () => editTrack(drums.id, (t) => { if (t.instrument.kind === 'drums') t.instrument.pads[i].sound = sound.id }) })) },
  ])
}
export function presetMenu(e: At, preset: Preset) {
  const track = get().project.tracks.find((t) => t.id === get().track)
  openMenu(e, [
    preset.group !== 'input' && { label: 'Écouter', run: () => listen(preset) },
    '-',
    { label: 'Ajouter une piste', run: () => added(addPreset(preset)) },
    fits(track, preset) && { label: `Mettre sur « ${track!.name} »`, run: () => giveTo(track!, preset) },
  ])
}
export function fontMenu(e: At, font: Font) {
  const n = usersOf(font.id).length
  openMenu(e, [
    native && { label: 'Voir le fichier', run: () => reveal(font.id) },
    '-',
    font.shipped ? { label: 'Livrée avec Gwerr', off: true } : { label: 'Retirer de la bibliothèque', danger: true, run: async () => {
      const ok = await ask({ title: `Retirer « ${font.name} » ?`, text: `${n ? `${n > 1 ? `${n} pistes de ce projet la jouent : elles seront muettes. ` : 'Une piste de ce projet la joue : elle sera muette. '}` : ''}Ton fichier d’origine reste où il est, et les projets déjà enregistrés gardent leurs instruments.`, main: 'Retirer' })
      if (ok === 'main') await dropFont(font.id)
    } },
  ])
}

/** L'instrument d'une piste, choisi dans toute la bibliothèque ; chacun s'entend dès qu'on le prend. */
export function instrumentMenu(e: At, track: Track) {
  const now = originOf(track.instrument)?.id
  const row = (p: Preset): Entry => ({ label: p.name, on: p.id === now, run: () => { giveTo(track, p); if (!get().playing) void listen(p) } })
  const families = GROUPS.map((g) => ({ label: g.name, items: PRESETS.filter((p) => p.group === g.id && fits(track, p)).map(row) }))
  openMenu(e, [
    ...families.filter((f) => f.items.length),
    ...(playedAs(track) === 'synth' ? Object.values(fonts()).filter((f) => f.mine).map((f) => ({ label: f.name, items: fontPresets(f).map(row) })) : []),
  ])
}

/* ---------- Accueil, communauté, live, barre d'outils ---------- */

export const homeMenu = (e: At) => openMenu(e, [
  { label: 'Nouveau projet', keys: 'Ctrl N', run: COMMANDS.new },
  { label: 'Ouvrir un fichier…', keys: 'Ctrl O', run: COMMANDS.open },
  { label: 'Importer de FL Studio, Reaper, Ableton…', run: COMMANDS.foreign },
  '-',
  { label: 'Audio et MIDI…', run: COMMANDS.settings },
])
/** Un projet de l'accueil. Le retirer de la page ne touche jamais au fichier. */
export const cardMenu = (e: At, path: string, name: string, playable: boolean, publish: () => void) => openMenu(e, [
  { label: 'Ouvrir', run: () => openProject(path) },
  { label: 'Écouter un extrait', off: !playable, run: () => togglePreview(path, () => engine.preview(path)).catch((x) => fail('Pas d’extrait à écouter', x)) },
  '-',
  { label: 'Publier…', run: publish },
  native ? { label: 'Voir le fichier', run: () => reveal(path) } : { label: 'Retirer de l’accueil', run: () => forget(path) },
  '-',
  { label: `Copier le nom`, run: () => navigator.clipboard.writeText(name).catch((x) => fail('Le nom n’a pas été copié', x)) },
])
export const currentMenu = (e: At) => openMenu(e, [
  { label: 'Reprendre', run: () => set({ screen: 'studio' }) },
  { label: 'Enregistrer', keys: 'Ctrl S', run: COMMANDS.save },
  { label: 'Enregistrer sous…', keys: 'Ctrl Maj S', run: COMMANDS.saveAs },
])
export const sourceMenu = (e: At, track: Track) => openMenu(e, [
  { label: 'Diffuser', on: !track.mute, run: () => editTrack(track.id, (t) => { t.mute = !t.mute; if (t.input) t.input.monitor = !t.mute }) },
  !!track.input && { label: 'Entendre l’entrée', on: track.input.monitor, run: () => editTrack(track.id, (t) => void (t.input && (t.input.monitor = !t.input.monitor))) },
  { label: 'Remettre à 0 dB', off: track.volume === 1, run: () => editTrack(track.id, (t) => void (t.volume = 1)) },
  '-',
  { label: 'Régler dans le studio', run: () => { selectTrack(track.id); set({ screen: 'studio', inspector: true }) } },
])
/** Entre les boutons de la barre, ou sur l'un d'eux : ce qu'elle montre et ce qu'elle commande. */
export function toolbarMenu(e: At) {
  const { library, inspector, editor, tab, project, curve } = get()
  openMenu(e, [
    { label: 'Bibliothèque', keys: 'Y', on: library, run: COMMANDS.library },
    { label: 'Inspecteur', keys: 'I', on: inspector, run: COMMANDS.inspector },
    { label: 'Éditeur', keys: 'E', on: editor && tab === 'edit', run: COMMANDS.editor },
    { label: 'Mixage', keys: 'X', on: editor && tab === 'mixer', run: COMMANDS.mixer },
    { label: 'Courbes', keys: 'A', on: curve !== null, run: COMMANDS.curves },
    '-',
    { label: 'Lecture en boucle', keys: 'C', on: project.looping, run: COMMANDS.loop },
    { label: 'Métronome', keys: 'K', on: project.metronome, run: COMMANDS.metronome },
    '-',
    { label: 'Renommer le projet…', keys: 'F2', run: COMMANDS.rename },
    { label: 'Raccourcis clavier', keys: 'F1', run: COMMANDS.help },
    { label: 'Audio et MIDI…', run: COMMANDS.settings },
  ])
}
/** Une mesure précise, sans la chercher à la souris. */
export async function goToBar() {
  const typed = await write({ title: 'Aller à la mesure', value: String(Math.floor(beatNow() / 4) + 1), label: 'Mesure', ok: 'Y aller' })
  const bar = Number.parseInt(typed ?? '', 10)
  if (typed !== null) Number.isFinite(bar) && bar > 0 ? engine.seek((bar - 1) * 4) : tell('Il faut un numéro de mesure', 'Par exemple : 17')
}
export const positionMenu = (e: At) => openMenu(e, [
  { label: 'Aller à la mesure…', run: goToBar },
  { label: 'Revenir au début', keys: 'Début', run: toStart },
  { label: 'Poser un repère ici…', keys: 'Alt T', run: () => ed.addMarker() },
])
