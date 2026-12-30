/** Le contenu d'un `.gwerr` (voir engine/src/package.rs) : le projet, où chaque son est désigné par son nom dans l'archive. */
import { PARAMS } from './automation'
import { withStates } from './plugs'
import { OPEN } from './presets'
import { COLORS, HOUSE, MAX_BUSES, MAX_TRACKS, clamp, uid, type Amp, type Bus, type Clip, type FmOp, type FmParams, type Instrument, type Note, type Plug, type Project, type Sound, type SynthParams, type Track, type Wave } from './types'

export type Packed = { content: string; sounds: [entry: string, file: string][] }

const FACTORY = /^[a-z-]+$/
const absent = (id: string) => `absent:/${id.split(/[\\/]/).at(-1)!.slice(0, 200)}`

/** Les sons d'usine gardent leur identifiant : ils sont dans l'application. */
export function pack(project: Project, sounds: Record<string, Sound>, fonts: Record<string, { name: string }> = {}): Packed {
  const entries = new Map<string, string>()
  const place = (id: string) => {
    const sound = sounds[id] ?? fonts[id]
    if (sounds[id]?.factory || (!sound && FACTORY.test(id))) return id
    // Un son perdu ne laisse que son nom : le dossier de l'auteur ne part pas avec le projet.
    if (!sound) return absent(id)
    if (!entries.has(id)) {
      const ext = /\.([a-z0-9]+)$/i.exec(id)?.[1].toLowerCase() ?? 'wav'
      entries.set(id, `sons/${entries.size + 1} ${sound.name.replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 50).trim()}.${ext}`)
    }
    return entries.get(id)!
  }
  const tracks = project.tracks.map((t) => ({ ...t, instrument: t.instrument.kind === 'drums' ? { ...t.instrument, pads: t.instrument.pads.map((p) => ({ ...p, sound: place(p.sound) })) } : t.instrument.kind === 'sampler' ? { ...t.instrument, font: place(t.instrument.font) } : t.instrument, clips: t.clips.map((c) => (c.sample ? { ...c, sample: place(c.sample) } : c)) }))
  const content = JSON.stringify({ format: 'gwerr', ...withStates({ ...project, tracks }) })
  return { content, sounds: [...entries].map(([file, entry]) => [entry, file]) }
}

const record = (x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {})
const num = (x: unknown, lo: number, hi: number, or: number) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : or)
const str = (x: unknown, or: string, max = 80) => (typeof x === 'string' ? x.slice(0, max) : or)
const list = (x: unknown, max: number) => (Array.isArray(x) ? x.slice(0, max) : [])
const WAVES: Wave[] = ['sine', 'triangle', 'saw', 'square']
const wave = (x: unknown): Wave => (WAVES.includes(x as Wave) ? (x as Wave) : 'saw')
/** Plus de dix heures à 120 : au-delà, un fichier cherche à bloquer l'application. */
const LAST = 100_000

const EXTRA = { voices: 7, spread: 100, width: 1, sub: 1, noise: 1, filterDecay: 20, pwm: 1, vibrato: 12, drive: 1 }
const FACTORY_PRESET = /^[a-z0-9-]{1,40}$/

function instrument(x: unknown, place: (id: string) => string): Instrument {
  const i = record(x)
  const preset = typeof i.preset === 'string' && FACTORY_PRESET.test(i.preset) ? { preset: i.preset } : {}
  if (i.kind === 'drums')
    return { kind: 'drums', ...preset, pads: list(i.pads, 32).map(record).map((p) => ({ sound: place(str(p.sound, 'kick', 1_000)), gain: num(p.gain, 0, 2, 1), tune: num(p.tune, -24, 24, 0) })) }
  if (i.kind === 'plugin') {
    const p = plug(i.plugin)
    return p ? { kind: 'plugin', plugin: p } : { kind: 'audio' }
  }
  const p = record(i.params)
  if (i.kind === 'fm') {
    const ops = list(p.ops, 4).map(record)
    const op = (o: Record<string, unknown> = {}): FmOp => ({
      ratio: num(o.ratio, 0, 32, 1), detune: num(o.detune, -1_200, 1_200, 0), level: num(o.level, 0, 1, 0), touch: num(o.touch, 0, 1, 0.4),
      attack: num(o.attack, 0, 20, 0.005), decay: num(o.decay, 0, 20, 0.5), sustain: num(o.sustain, 0, 1, 0.7), release: num(o.release, 0, 20, 0.2),
    })
    const params: FmParams = { algorithm: Math.round(num(p.algorithm, 0, 7, 0)), feedback: num(p.feedback, 0, 1, 0), vibrato: num(p.vibrato, 0, 12, 0), ops: [op(ops[0]), op(ops[1]), op(ops[2]), op(ops[3])] }
    return { kind: 'fm', ...preset, params }
  }
  if (i.kind === 'sampler')
    return {
      kind: 'sampler', ...preset, font: place(str(i.font, HOUSE, 1_000)), bank: Math.round(num(i.bank, 0, 16_383, 0)), program: Math.round(num(i.program, 0, 127, 0)),
      params: { attack: num(p.attack, 0, 20, OPEN.attack), release: num(p.release, 0, 20, OPEN.release), cutoff: num(p.cutoff, 20, 20_000, OPEN.cutoff), tune: num(p.tune, -48, 48, OPEN.tune) },
    }
  if (i.kind !== 'synth') return { kind: 'audio' }
  // Seulement s'ils y sont : un ancien projet relu puis réécrit reste le même.
  const extra = Object.fromEntries((Object.entries(EXTRA) as [keyof typeof EXTRA, number][]).flatMap(([k, hi]) => (typeof p[k] === 'number' ? [[k, num(p[k], 0, hi, 0)]] : [])))
  const params: SynthParams = {
    waveA: wave(p.waveA), waveB: wave(p.waveB), mix: num(p.mix, 0, 1, 0.5), detune: num(p.detune, 0, 100, 0), octave: num(p.octave, -4, 4, 0),
    cutoff: num(p.cutoff, 20, 20_000, 2_000), resonance: num(p.resonance, 0, 1, 0), envAmount: num(p.envAmount, -8, 8, 0),
    attack: num(p.attack, 0, 20, 0.005), decay: num(p.decay, 0, 20, 0.2), sustain: num(p.sustain, 0, 1, 0.7), release: num(p.release, 0, 20, 0.2),
    ...extra, ...(p.steep === true ? { steep: true } : {}),
  }
  return { kind: 'synth', ...preset, params }
}

/** Seul l'identifiant désigne le plugin : jamais un fichier. Le numéro d'emplacement est neuf à chaque ouverture. */
function plug(x: unknown): Plug | null {
  const p = record(x)
  if (typeof p.class !== 'string' || !/^[0-9a-f]{32}$/i.test(p.class)) return null
  const state = typeof p.state === 'string' && p.state.length < 64_000_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(p.state) ? p.state : undefined
  return { id: uid() + uid(), on: p.on !== false, class: p.class, name: str(p.name, 'Plugin'), vendor: str(p.vendor, ''), ...(state ? { state } : {}) }
}
const effects = (x: unknown) => (Array.isArray(x) && x.length ? { effects: list(x, 16).map(plug).filter((p) => p !== null) } : {})

function amp(x: unknown): Amp | undefined {
  if (!x || typeof x !== 'object') return undefined
  const a = record(x)
  const v = (k: string, or: number) => num(a[k], 0, 1, or)
  return { gate: v('gate', 0.3), drive: v('drive', 0.4), bass: v('bass', 0.5), middle: v('middle', 0.5), treble: v('treble', 0.5), cabinet: a.cabinet !== false, level: v('level', 0.7) }
}

/**
 * Relit un projet qui peut venir d'un inconnu : seuls les champs connus passent, chaque nombre dans ses bornes.
 * `files` donne le fichier de chaque son rangé dans l'archive : un chemin qui n'y est pas est ignoré, un projet ne
 * désigne jamais un fichier de l'ordinateur. Sans `files` (la session gardée), les chemins sont les nôtres.
 * Rend `null` si ce n'est pas un projet.
 */
export function unpack(content: string, files?: [entry: string, file: string][]): Project | null {
  let raw: Record<string, unknown>
  try {
    raw = record(JSON.parse(content))
  } catch {
    return null
  }
  if (raw.version !== 1 || typeof raw.bpm !== 'number' || !Array.isArray(raw.tracks)) return null
  const place = new Map(files ?? [])
  // Sans `files`, les chemins sont les nôtres ; sinon, seuls un son de l'archive ou un son d'usine passent.
  const sound = (x: string) => place.get(x) ?? (!files || FACTORY.test(x) ? x : absent(x))
  const used = new Set<string>()
  // Deux objets au même identifiant se confondraient dans l'éditeur.
  const id = (x: unknown) => {
    const wanted = str(x, '', 40)
    const free = wanted && !used.has(wanted) ? wanted : uid()
    used.add(free)
    return free
  }
  const sample = (x: unknown) => (typeof x === 'string' ? { sample: sound(x) } : {})
  const curves = (from: unknown, bus: boolean) => (Array.isArray(from) ? {
    automation: PARAMS.filter((p) => p.on.includes(bus ? 'bus' : 'track')).flatMap(({ id: param }) => {
      const points = list(record(list(from, 20).map(record).find((l) => l.param === param)).points, 5_000).map(record).map((p) => ({ id: id(p.id), beat: num(p.beat, 0, LAST, 0), value: num(p.value, 0, 1, 0.5) }))
      return points.length ? [{ param, points: points.sort((a, b) => a.beat - b.beat) }] : []
    }),
  } : {})
  const buses = list(raw.buses, MAX_BUSES).map(record).map((b, slot): Bus => ({
    id: slot, name: str(b.name, 'Bus', 40), color: COLORS.find((c) => c === b.color) ?? 'indigo',
    volume: num(b.volume, 0, 2, 1), pan: num(b.pan, -1, 1, 0), mute: b.mute === true,
    eqLow: num(b.eqLow, -24, 24, 0), eqMid: num(b.eqMid, -24, 24, 0), eqHigh: num(b.eqHigh, -24, 24, 0),
    drive: num(b.drive, 0, 1, 0), squeeze: num(b.squeeze, 0, 1, 0), reverb: num(b.reverb, 0, 1, 0), delay: num(b.delay, 0, 1, 0),
    ...curves(b.automation, true),
    ...effects(b.effects),
  }))
  // Les bus sont renumérotés dans l'ordre, comme les pistes : on suit leur ancien numéro.
  const wires = new Map(list(raw.buses, MAX_BUSES).map((b, slot) => [record(b).id, slot]))
  const tracks = list(raw.tracks, MAX_TRACKS).map(record).map((t, slot): Track => ({
    id: slot,
    name: str(t.name, 'Piste', 40), color: COLORS.find((c) => c === t.color) ?? 'blue', instrument: instrument(t.instrument, sound),
    volume: num(t.volume, 0, 2, 0.8), pan: num(t.pan, -1, 1, 0), mute: t.mute === true, solo: t.solo === true,
    eqLow: num(t.eqLow, -24, 24, 0), eqMid: num(t.eqMid, -24, 24, 0), eqHigh: num(t.eqHigh, -24, 24, 0), reverb: num(t.reverb, 0, 1, 0), delay: num(t.delay, 0, 1, 0), ...(typeof t.chorus === 'number' && t.chorus ? { chorus: num(t.chorus, 0, 1, 0) } : {}),
    amp: amp(t.amp),
    // Ouvrir un projet n'ouvre jamais le micro.
    input: t.input ? { channel: Math.round(num(record(t.input).channel, 0, 2, 0)) as 0 | 1 | 2, monitor: false } : undefined,
    ...curves(t.automation, false),
    ...effects(t.effects),
    ...(wires.has(t.output) ? { output: wires.get(t.output) } : {}),
    ...(Array.isArray(t.sends) ? { sends: [...new Map(list(t.sends, 64).map(record).filter((s) => wires.has(s.bus)).map((s) => [wires.get(s.bus)!, num(s.amount, 0, 1, 0)]))].map(([bus, amount]) => ({ bus, amount })) } : {}),
    clips: list(t.clips, 5_000).map(record).map((c): Clip => ({
      id: id(c.id), name: str(c.name, 'Clip', 60), start: num(c.start, 0, LAST, 0), length: num(c.length, 0.01, LAST, 4), offset: num(c.offset, 0, LAST, 0),
      // Un motif minuscule sur un clip immense se répéterait des millions de fois.
      pattern: c.pattern ? num(c.pattern, Math.max(0.0625, num(c.length, 0.01, LAST, 4) / 10_000), LAST, 4) : 0,
      notes: list(c.notes, 20_000).map(record).map((n): Note => ({ id: id(n.id), start: num(n.start, 0, LAST, 0), length: num(n.length, 0.01, LAST, 0.25), pitch: Math.round(num(n.pitch, 0, 127, 60)), velocity: num(n.velocity, 0, 1, 0.8), ...(n.slide === true ? { slide: true } : {}) })),
      ...sample(c.sample),
      ...(typeof c.tempo === 'number' && c.tempo > 0 ? { tempo: num(c.tempo, 5, 2_000, 120) } : {}),
      ...(typeof c.tune === 'number' && c.tune ? { tune: num(c.tune, -24, 24, 0) } : {}),
      ...(c.muted === true ? { muted: true } : {}),
    })),
  }))
  return {
    version: 1, name: str(raw.name, 'Sans titre', 80), bpm: num(raw.bpm, 20, 400, 120),
    looping: raw.looping === true, loopStart: num(raw.loopStart, 0, LAST, 0), loopEnd: num(raw.loopEnd, 0, LAST, 16),
    metronome: raw.metronome === true, master: num(raw.master, 0, 2, 0.9), tracks,
    ...(Array.isArray(raw.buses) ? { buses } : {}),
    ...(Array.isArray(raw.markers) ? { markers: list(raw.markers, 200).map(record).map((m) => ({ id: id(m.id), beat: num(m.beat, 0, LAST, 0), name: str(m.name, 'Repère', 40) })).sort((a, b) => a.beat - b.beat) } : {}),
  }
}
