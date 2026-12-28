/** Lit un projet Ableton Live (`.als`, versions 9 à 12) : du XML compressé. */
import { assemble, drumPad, note, plural, type Draft, type DraftTrack, type Imported } from './common'
import { BEATS_PER_BAR, clamp, type Note, type Pad } from '../types'

type Node = { tag: string; at: Record<string, string>; kids: Node[] }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (s: string) => (s.includes('&') ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITIES[name] ?? all))) : s)
/** Live n'écrit que des balises et des attributs : ce lecteur suffit, et marche aussi hors d'une page. */
export function parseXml(text: string): Node {
  const root: Node = { tag: '', at: {}, kids: [] }
  const open = [root]
  for (const m of text.matchAll(/<(\/?)([\w.:-]+)((?:\s+[\w.:-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) {
      if (open.length > 1) open.pop()
      continue
    }
    const node: Node = { tag: m[2], at: {}, kids: [] }
    for (const a of m[3].matchAll(/([\w.:-]+)="([^"]*)"/g)) node.at[a[1]] = plain(a[2])
    open.at(-1)!.kids.push(node)
    if (!m[4]) open.push(node)
  }
  return root
}
const go = (n: Node | undefined, path: string) => path.split('/').reduce<Node | undefined>((x, tag) => x?.kids.find((k) => k.tag === tag), n)
const val = (n: Node | undefined, path: string) => go(n, path)?.at.Value
const num = (n: Node | undefined, path: string, or: number) => {
  const v = Number(val(n, path) ?? NaN)
  return Number.isFinite(v) ? v : or
}
const yes = (n: Node | undefined, path: string, or: boolean) => ({ true: true, false: false })[val(n, path) ?? ''] ?? or
const every = (n: Node, tag: string, out: Node[] = []): Node[] => {
  for (const k of n.kids) {
    if (k.tag === tag) out.push(k)
    else every(k, tag, out)
  }
  return out
}

/** Live 11 et 12 donnent le chemin ; avant, il faut recoller les dossiers. */
function sampleOf(clip: Node | undefined): string | undefined {
  const file = go(clip, 'SampleRef/FileRef')
  if (!file) return undefined
  const whole = val(file, 'Path')
  if (whole) return whole
  const relative = val(file, 'RelativePath')
  if (relative) return relative
  const name = val(file, 'Name')
  const dirs = (go(file, 'RelativePath') ?? go(file, 'SearchHint/PathHint'))?.kids.map((k) => k.at.Dir || '..') ?? []
  return name ? [...dirs, name].join('/') : undefined
}

function notesOf(clip: Node): Note[] {
  return (go(clip, 'Notes/KeyTracks')?.kids ?? []).flatMap((track) => {
    const pitch = num(track, 'MidiKey', 60)
    return (go(track, 'Notes')?.kids ?? []).filter((n) => n.at.IsEnabled !== 'false').map((n) => note(Number(n.at.Time) || 0, Number(n.at.Duration) || 0.25, pitch, (Number(n.at.Velocity) || 0) / 127))
  })
}

export function readAbleton(text: string, name: string): Imported {
  const set = go(parseXml(text), 'Ableton/LiveSet')
  if (!set) throw new Error('Ce n’est pas un projet Ableton Live.')
  // « Master » est devenu « Main » dans Live 12.
  const main = go(set, 'MainTrack') ?? go(set, 'MasterTrack')
  const bpm = num(main, 'DeviceChain/Mixer/Tempo/Manual', 120)
  let uneven = 0

  /** Un clip posé à `start` pendant `length` noires. */
  const convert = (clip: Node, start: number, length: number, title: string): Draft[] => {
    if (yes(clip, 'Disabled', false) || length <= 0) return []
    const loopStart = num(clip, 'Loop/LoopStart', 0)
    const span = num(clip, 'Loop/LoopEnd', 4) - loopStart
    const lead = num(clip, 'Loop/StartRelative', 0)
    const label = val(clip, 'Name') || title
    if (clip.tag === 'MidiClip') {
      const notes = notesOf(clip)
      const from = (origin: number) => notes.filter((n) => n.start + n.length > origin).map((n) => ({ ...n, start: n.start - origin })).filter((n) => n.start >= 0)
      if (!yes(clip, 'Loop/LoopOn', false) || span <= 0) return [{ name: label, start, length, notes: from(loopStart + Math.max(0, lead)) }]
      // Une amorce avant la boucle se joue une fois.
      const intro = Math.min(length, Math.max(0, -lead))
      const body: Draft = { name: label, start: start + intro, length: length - intro, offset: Math.max(0, lead) % span, loop: span, notes: from(loopStart).filter((n) => n.start < span) }
      return [...(intro ? [{ name: label, start, length: intro, notes: from(loopStart + lead) }] : []), ...(length > intro ? [body] : [])]
    }
    const sample = sampleOf(clip)
    if (!sample) return []
    const marks = (go(clip, 'WarpMarkers')?.kids ?? []).map((k) => ({ s: Number(k.at.SecTime), b: Number(k.at.BeatTime) })).filter((m) => Number.isFinite(m.s) && Number.isFinite(m.b)).sort((a, b) => a.b - b.b)
    const warped = yes(clip, 'IsWarped', true) && marks.length > 1
    // Sans « Warp », les bornes du clip sont en secondes ; avec, en noires qu'un tableau relie aux secondes.
    const seconds = (beat: number) => {
      const i = clamp(marks.findIndex((m) => m.b > beat), 1, marks.length - 1)
      const j = beat >= marks.at(-1)!.b ? marks.length - 1 : i
      const [a, b] = [marks[j - 1], marks[j]]
      return a.s + ((beat - a.b) * (b.s - a.s)) / (b.b - a.b || 1)
    }
    const tune = warped ? num(clip, 'PitchCoarse', 0) + num(clip, 'PitchFine', 0) / 100 : 0
    const toBeats = (x: number) => ((warped ? seconds(x) : x) * (tempo ?? bpm)) / 60
    // Un seul tempo par clip dans Gwerr : celui qui couvre toute la partie jouée.
    const own = warped ? (span * 60) / (seconds(loopStart + span) - seconds(loopStart) || 1) : bpm
    const tempo = Math.abs(own / bpm - 1) > 0.005 && own > 0 ? own : undefined
    if (tempo && marks.slice(1).some((m, i) => m.b > loopStart && marks[i].b < loopStart + span && Math.abs(((m.b - marks[i].b) * 60) / (m.s - marks[i].s || 1) / own - 1) > 0.02)) uneven++
    const unit = warped ? 1 : bpm / 60
    const looping = yes(clip, 'Loop/LoopOn', false) && span > 0
    const out: Draft[] = []
    let at = loopStart + lead
    for (let done = 0; done < length - 0.001 && out.length < 2_000; ) {
      const piece = looping ? Math.min(length - done, (loopStart + span - at) * unit) : length - done
      if (piece <= 0) break
      out.push({ name: label, start: start + done, length: piece, offset: Math.max(0, toBeats(at)), sample, tempo, tune })
      done += piece
      at = loopStart
    }
    return out
  }

  const tracks = (go(set, 'Tracks')?.kids ?? []).filter((t) => t.tag === 'MidiTrack' || t.tag === 'AudioTrack' || t.tag === 'GroupTrack')
  const events = (t: Node) => (go(t, 'DeviceChain/MainSequencer/ClipTimeable/ArrangerAutomation/Events') ?? go(t, 'DeviceChain/MainSequencer/Sample/ArrangerAutomation/Events'))?.kids.filter((c) => c.tag === 'MidiClip' || c.tag === 'AudioClip') ?? []
  const slots = (t: Node) => (go(t, 'DeviceChain/MainSequencer/ClipSlotList')?.kids ?? []).map((s) => go(s, 'ClipSlot/Value')?.kids.find((c) => c.tag === 'MidiClip' || c.tag === 'AudioClip'))
  const lengthOf = (c: Node) => {
    const span = num(c, 'Loop/LoopEnd', 4) - num(c, 'Loop/LoopStart', 0)
    return c.tag === 'AudioClip' && !yes(c, 'IsWarped', true) ? (span * bpm) / 60 : span
  }
  const session = tracks.every((t) => !events(t).length)
  // Vue Session seule : les scènes se suivent, chacune aussi longue que son plus long clip.
  const scenes: number[] = [0]
  if (session) {
    const count = Math.max(0, ...tracks.map((t) => slots(t).length))
    for (let i = 0; i < count; i++) scenes.push(scenes[i] + Math.ceil(Math.max(0, ...tracks.map((t) => (slots(t)[i] ? lengthOf(slots(t)[i]!) : 0))) / BEATS_PER_BAR) * BEATS_PER_BAR)
  }

  const groups = new Map(tracks.filter((t) => t.tag === 'GroupTrack').map((t) => [t.at.Id, t]))
  const drafts = tracks.filter((t) => t.tag !== 'GroupTrack').map((t): DraftTrack => {
    const title = val(t, 'Name/EffectiveName') || val(t, 'Name/UserName') || ''
    const clips = session ? slots(t).flatMap((c, i) => (c ? convert(c, scenes[i], scenes[i + 1] - scenes[i], title) : [])) : events(t).flatMap((c) => { const start = num(c, 'CurrentStart', Number(c.at.Time) || 0); return convert(c, start, num(c, 'CurrentEnd', start) - start, title) })
    let volume = num(t, 'DeviceChain/Mixer/Volume/Manual', 1)
    let mute = !yes(t, 'DeviceChain/Mixer/Speaker/Manual', true)
    // Une piste obéit aussi à ses groupes.
    const seen = new Set<Node>()
    for (let g = groups.get(val(t, 'TrackGroupId') ?? ''); g && !seen.has(g); g = groups.get(val(g, 'TrackGroupId') ?? '')) {
      seen.add(g)
      volume *= num(g, 'DeviceChain/Mixer/Volume/Manual', 1)
      mute ||= !yes(g, 'DeviceChain/Mixer/Speaker/Manual', true)
    }
    const devices = go(t, 'DeviceChain/DeviceChain/Devices') ?? go(t, 'DeviceChain/Devices')
    const rack = devices && every(devices, 'DrumGroupDevice')[0]
    const played = clips.some((c) => c.notes?.length)
    let pads: Pad[] | undefined
    if (rack && played) {
      const used = [...new Set(clips.flatMap((c) => c.notes?.map((n) => n.pitch) ?? []))].sort((a, b) => a - b).slice(0, 32)
      // Dans un rack, la note est rangée à l'envers : 128 − note.
      const branches = new Map(every(rack, 'DrumBranch').map((b) => [128 - num(b, 'BranchInfo/ReceivingNote', 0), { name: val(b, 'Name/EffectiveName') || val(b, 'Name/UserName') || '', sample: every(b, 'MultiSamplePart').map(sampleOf).find(Boolean) }]))
      if (used.some((p) => branches.get(p)?.sample)) {
        const FACTORY = ['kick', 'kick-dry', 'snare', 'clap', 'rim', 'hat-closed', 'hat-open', 'shaker', 'tom-low', 'tom-high', 'bell', 'crash']
        pads = used.map((p) => ({ sound: branches.get(p)?.sample ?? FACTORY[drumPad(p, branches.get(p)?.name)], gain: 1, tune: 0 }))
        for (const c of clips) c.notes = c.notes?.flatMap((n) => (used.includes(n.pitch) ? [{ ...n, pitch: used.indexOf(n.pitch) }] : []))
      } else for (const c of clips) c.notes = c.notes?.map((n) => ({ ...n, pitch: drumPad(n.pitch, branches.get(n.pitch)?.name) }))
    }
    return { name: title, hints: [title, ...(devices?.kids.flatMap((d) => [d.tag, val(d, 'UserName') ?? '']) ?? [])], drums: !!rack, pads, volume, pan: num(t, 'DeviceChain/Mixer/Pan/Manual', 0), mute, solo: yes(t, 'DeviceChain/Mixer/SoloSink', false), clips }
  })
  const lost: string[] = []
  if (session) lost.push('L’arrangement est vide : les scènes de la vue Session sont posées à la suite.')
  if (uneven) lost.push(`${plural(uneven, 'clip audio étiré de façon irrégulière suit', 'clips audio étirés de façon irrégulière suivent')} un tempo moyen.`)
  return assemble(name, bpm, drafts, lost, num(main, 'DeviceChain/Mixer/Volume/Manual', 0.9))
}
