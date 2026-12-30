/** Ce que les trois lecteurs (FL Studio, Reaper, Ableton) ont en commun. */
import { blankTrack, presetById, trackFrom } from '../presets'
import { BEATS_PER_BAR, COLORS, MAX_TRACKS, clamp, uid, type Clip, type ColorName, type Note, type Pad, type Project, type Track } from '../types'

/** Un clip lu ailleurs. Les temps sont en noires. `loop` : longueur du motif répété, 0 sans répétition. */
export type Draft = { name: string; start: number; length: number; offset?: number; loop?: number; notes?: Note[]; sample?: string; /** Tempo du son étiré ; `offset` suit alors les noires du morceau. */ tempo?: number; /** Demi-tons. */ tune?: number; stretch?: Stretch }
/** Un étirement qui dépend de la durée du fichier. `beats` : ce qu'il doit durer en noires, 0 s'il garde sa durée ; `times` la multiplie ; `resample` : la hauteur suit la vitesse. */
export type Stretch = { beats: number; times: number; tune: number; resample: boolean }
export type DraftTrack = {
  name: string; color?: ColorName; volume?: number; pan?: number; mute?: boolean; solo?: boolean
  /** Indices pour choisir l'instrument de remplacement : nom du plugin, du son, de la piste. */
  hints: string[]
  drums?: boolean
  /** Un échantillonneur : ses vrais sons, un par pad. */
  pads?: Pad[]
  clips: Draft[]
}
export type Imported = {
  project: Project
  /** Fichiers audio cherchés, tels qu'ils sont écrits dans le projet d'origine. */
  samples: string[]
  /** Clips audio qui se répètent jusqu'au bout : à dérouler une fois la durée du fichier connue. */
  looped: string[]
  /** Clips étirés : leur tempo se calcule une fois la durée du fichier connue. */
  stretched: Record<string, Stretch>
  /** Ce qui n'a pas pu suivre, en phrases prêtes à lire. */
  lost: string[]
}

export const note = (start: number, length: number, pitch: number, velocity: number): Note => ({ id: uid(), start, length: Math.max(0.02, length), pitch: clamp(Math.round(pitch), 0, 127), velocity: clamp(velocity, 0, 1) })
/** Même table que engine/src/midi.rs, qui suit la norme General MIDI. */
export const DRUM_PADS: Record<number, number> = { 36: 0, 35: 1, 38: 2, 40: 2, 39: 3, 37: 4, 42: 5, 44: 5, 46: 6, 69: 7, 70: 7, 41: 8, 43: 8, 45: 8, 47: 9, 48: 9, 50: 9, 53: 10, 56: 10, 49: 11, 51: 11, 57: 11 }
const DRUM_WORDS: [RegExp, number][] = [
  [/open.?h|\bo\.?hh?\b|ohat/i, 6], [/hi.?hat|\bhats?\b|\bc?hh\b/i, 5], [/kick|\bbd\b|bass.?drum|\b808\b/i, 0], [/clap/i, 3], [/snare|\bsd\b|\bsnr\b/i, 2], [/rim|stick/i, 4],
  [/shak|maraca|tamb/i, 7], [/(hi|high).?tom/i, 9], [/\btoms?\b/i, 8], [/crash|cymbal|\bride\b/i, 11], [/cowbell|\bbell\b|triangle/i, 10], [/perc|conga|bongo/i, 9],
]
/** Le pad pour une note de batterie : d'après le nom du son, puis la norme, puis l'ordre des touches. */
export const drumPad = (pitch: number, name = '') => padFor(name) ?? DRUM_PADS[pitch] ?? (((pitch - 36) % 12) + 12) % 12
/** Le pad de Gwerr qui ressemble à ce nom, s'il évoque une percussion. */
export const padFor = (name: string) => DRUM_WORDS.find(([r]) => r.test(name))?.[1]

/** Du plus précis au plus vague. */
const WORDS: [RegExp, string][] = [
  [/\b808\b/i, 'bass-808'], [/\bsub\b/i, 'bass-sub'], [/reese/i, 'bass-reese'], [/acid|\b303\b/i, 'bass-acid'], [/upright|contreb|double.?bass/i, 'bass-upright'], [/bass/i, 'bass'],
  [/pizz/i, 'pizzicato'], [/harpsi|clavecin/i, 'harpsichord'], [/music.?box/i, 'music-box'], [/marimba|xylo/i, 'marimba'], [/vibraph/i, 'vibraphone'], [/kalimba/i, 'kalimba'], [/bell|chime/i, 'bells'], [/\bharpe?\b/i, 'harp'],
  [/e\.?.?piano|rhodes|wurli|electric.?piano/i, 'keys'], [/organ|orgue|hammond/i, 'organ'], [/accord[eé]on/i, 'accordion'], [/choir|ch[oœ]|vox/i, 'choir'], [/string|violin|viola|cello|violon/i, 'strings'],
  [/brass|trumpet|trombone|horn|cuivre/i, 'brass'], [/fl[uû]te/i, 'flute'], [/guitar|guitare/i, 'guitar-steel'], [/pad|ambient|atmo|nappe/i, 'pad'], [/pluck/i, 'pluck'], [/super.?saw/i, 'lead-super'], [/lead|synth|saw|arp/i, 'lead'], [/piano/i, 'piano'],
]
function presetFor(t: DraftTrack) {
  const text = t.hints.join(' ')
  return presetById(t.drums ? 'drums' : (WORDS.find(([r]) => r.test(text))?.[1] ?? 'keys'))
}

/** La couleur de Gwerr la plus proche, par teinte ; rien pour un gris. */
export function nearestColor(r: number, g: number, b: number): ColorName | undefined {
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d < 24) return undefined
  const h = ((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360
  const HUES: [number, ColorName][] = [[0, 'red'], [30, 'orange'], [52, 'yellow'], [130, 'green'], [170, 'mint'], [192, 'cyan'], [215, 'blue'], [242, 'indigo'], [280, 'purple'], [330, 'pink'], [360, 'red']]
  return HUES.reduce((a, x) => (Math.abs(x[0] - h) < Math.abs(a[0] - h) ? x : a))[1]
}

export const plural = (n: number, one: string, many: string) => (n > 1 ? `${n} ${many}` : `1 ${one}`)

/** Monte le projet Gwerr. Une piste d'origine qui mêle notes et audio en donne deux. */
export function assemble(name: string, bpm: number, drafts: DraftTrack[], lost: string[], master = 0.9): Imported {
  const tracks: Track[] = []
  const samples = new Set<string>()
  const looped: string[] = []
  const stretched: Record<string, Stretch> = {}
  let replaced = 0
  let extra = 0
  for (const d of drafts) {
    const notes = d.clips.filter((c) => c.notes?.length)
    const audio = d.clips.filter((c) => c.sample)
    for (const [clips, isAudio] of [[notes, false], [audio, true]] as const) {
      if (!clips.length) continue
      if (tracks.length >= MAX_TRACKS) {
        extra++
        continue
      }
      const slot = tracks.length
      const preset = presetFor(d)
      const kit = !isAudio && !!d.pads?.length
      // Un nom sans point ni barre est un son d'usine de Gwerr.
      if (kit) d.pads!.forEach((p) => /^[a-z-]+$/.test(p.sound) || samples.add(p.sound))
      else if (!isAudio) replaced++
      const base: Track = isAudio ? blankTrack(slot) : kit ? { ...blankTrack(slot), color: COLORS[slot % COLORS.length], instrument: { kind: 'drums', pads: d.pads!.slice(0, 32) } } : trackFrom(preset, slot)
      tracks.push({
        ...base,
        name: (d.name || base.name).slice(0, 40), color: d.color ?? (isAudio ? COLORS[slot % COLORS.length] : base.color),
        volume: clamp(d.volume ?? 0.8, 0, 2), pan: clamp(d.pan ?? 0, -1, 1), mute: !!d.mute, solo: !!d.solo,
        clips: clips.filter((c) => c.length > 0.001 && c.start + c.length > 0).map((c): Clip => {
          // Ce qui dépasse avant le début du morceau est coupé.
          const cut = Math.max(0, -c.start)
          const offset = Math.max(0, (c.offset ?? 0) + cut)
          const clip: Clip = { id: uid(), name: (c.name || d.name || 'Clip').slice(0, 60), start: c.start + cut, length: Math.max(0.01, c.length - cut), offset, pattern: 0, notes: [] }
          if (isAudio) {
            samples.add(c.sample!)
            if (c.loop) looped.push(clip.id)
            if (c.stretch) stretched[clip.id] = c.stretch
            return { ...clip, sample: c.sample, ...(c.tempo ? { tempo: clamp(c.tempo, 5, 2_000) } : {}), ...(c.tune ? { tune: clamp(c.tune, -24, 24) } : {}) }
          }
          // Les identifiants doivent être uniques : un même motif posé deux fois donne deux clips.
          return { ...clip, notes: c.notes!.map((n) => ({ ...n, id: uid() })), pattern: c.loop || Math.ceil(Math.max(offset + clip.length, ...c.notes!.map((n) => n.start + n.length))) }
        }),
      })
    }
  }
  if (!tracks.length) throw new Error('Ce projet ne contient ni notes ni clips audio que Gwerr sache lire.')
  const notes = [...lost]
  if (replaced) notes.unshift(`${plural(replaced, 'piste d’instrument joue', 'pistes d’instrument jouent')} avec un son de Gwerr : les plugins ne suivent pas.`)
  if (extra) notes.push(`${plural(extra, 'piste laissée', 'pistes laissées')} de côté : Gwerr en accepte ${MAX_TRACKS}.`)
  const end = tracks.reduce((m, t) => t.clips.reduce((m, c) => Math.max(m, c.start + c.length), m), BEATS_PER_BAR)
  return {
    project: { version: 1, name: name.slice(0, 80) || 'Sans titre', bpm: clamp(Math.round(bpm * 1000) / 1000, 20, 400), looping: false, loopStart: 0, loopEnd: Math.ceil(end / BEATS_PER_BAR) * BEATS_PER_BAR, metronome: false, master: clamp(master, 0, 2), tracks },
    samples: [...samples], looped, stretched, lost: notes,
  }
}
