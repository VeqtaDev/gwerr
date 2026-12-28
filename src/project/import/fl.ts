/**
 * Lit un projet FL Studio (`.flp`). Le format n'est pas publié : une suite d'événements numérotés, dont la taille dépend
 * du numéro. Les numéros viennent de la documentation de PyFLP et de DawVert.
 */
import { assemble, drumPad, nearestColor, note, plural, type Draft, type DraftTrack, type Imported, type Stretch } from './common'
import { clamp, type Note, type Pad } from '../types'

const ID = {
  channelOn: 0, channelType: 21, route: 22, channel: 64, pattern: 65, tempoCoarse: 66, tempoFine: 93, arrangement: 99, channelColor: 128, root: 135, tempo: 156, patternLength: 164,
  oldName: 192, patternName: 193, title: 194, sample: 196, version: 199, pluginName: 201, name: 203, params: 215, levels: 219, notes: 224, mixer: 225, playlist: 233, insert: 236, track: 238,
}
const SAMPLER = 0
const LAYER = 3
const AUDIO = 4
const AUTOMATION = 5

type Channel = { id: number; type: number; on: boolean; name: string; plugin: string; sample: string; volume: number; pan: number; route: number; root: number; pitch: number; stretch?: Stretch; color?: ReturnType<typeof nearestColor> }
type Pattern = { name: string; length: number; notes: (Note & { channel: number })[] }
type Item = { at: number; index: number; length: number; row: number; muted: boolean; offset: number }

/** Les objets de la playlist ont grandi avec les versions : la bonne taille est celle où chacun porte la marque 20480. */
function itemSize(v: DataView) {
  for (let size = 32; size <= 160; size += 4) {
    if (v.byteLength % size) continue
    let ok = true
    for (let at = 0; ok && at < v.byteLength; at += size) ok = v.getUint16(at + 4, true) === 20480
    if (ok) return size
  }
  return 0
}

export function readFl(data: ArrayBuffer, fallback: string): Imported {
  const bytes = new Uint8Array(data)
  const view = new DataView(data)
  const ascii = (b: Uint8Array) => new TextDecoder('windows-1252').decode(b)
  if (bytes.length < 22 || ascii(bytes.subarray(0, 4)) !== 'FLhd' || ascii(bytes.subarray(14, 18)) !== 'FLdt') throw new Error('Ce n’est pas un projet FL Studio.')
  if (view.getInt16(8, true) !== 0) throw new Error('Ce fichier FL Studio est un réglage ou une partition, pas un projet.')
  const ppq = view.getUint16(12, true) || 96
  const channels = new Map<number, Channel>()
  const patterns = new Map<number, Pattern>()
  const arrangements: Item[][] = []
  const rows: boolean[][] = []
  const inserts = new Map<number, { volume: number; pan: number }>()
  let version = [0, 0, 0]
  let title = ''
  let bpm = 0
  let coarse = 0
  let fine = 0
  let channel: Channel | null = null
  let pattern: Pattern | null = null
  let unreadable = false
  const string = (b: Uint8Array) => {
    const wide = version[0] > 11 || (version[0] === 11 && version[1] >= 5)
    return (wide ? new TextDecoder('utf-16le') : new TextDecoder('windows-1252')).decode(b).replace(/\0+$/, '')
  }
  const tempoOf = (at: number) => at / ppq

  let at = 22
  while (at < bytes.length) {
    const id = bytes[at++]
    let size = id < 64 ? 1 : id < 128 ? 2 : id < 192 ? 4 : 0
    if (id >= 192) {
      let shift = 0
      let b = 0
      do {
        b = bytes[at++] ?? 0
        size += (b & 127) * 2 ** shift
        shift += 7
      } while (b & 128 && shift < 35)
    }
    if (at + size > bytes.length) break
    const b = bytes.subarray(at, at + size)
    const v = new DataView(data, at, size)
    const value = id < 64 ? b[0] : id < 128 ? v.getUint16(0, true) : id < 192 ? v.getUint32(0, true) : 0
    at += size
    // Les mêmes numéros décrivent un canal, puis un effet du mixeur : on sait lequel par ce qui précède.
    if (id === ID.pattern || id === ID.arrangement || id === ID.insert || id === ID.playlist || id === ID.track) channel = null
    switch (id) {
      case ID.version: version = ascii(b).replace(/\0/g, '').split('.').map(Number); break
      case ID.title: title = string(b); break
      case ID.tempo: bpm = value / 1000; break
      case ID.tempoCoarse: coarse = value; break
      case ID.tempoFine: fine = value / 1000; break
      case ID.channel:
        channel = channels.get(value) ?? { id: value, type: SAMPLER, on: true, name: '', plugin: '', sample: '', volume: 0.78, pan: 0, route: 0, root: 60, pitch: 0 }
        channels.set(value, channel)
        break
      case ID.pattern:
        pattern = patterns.get(value) ?? { name: '', length: 0, notes: [] }
        patterns.set(value, pattern)
        break
      case ID.patternName: if (pattern) pattern.name = string(b); break
      case ID.patternLength: if (pattern) pattern.length = tempoOf(value); break
      case ID.notes:
        for (let i = 0; pattern && i + 24 <= size; i += 24) {
          const length = v.getUint32(i + 8, true)
          // Longueur nulle : un pas du séquenceur, qui laisse le son aller au bout.
          // Bit 3 : une note glissée ne se joue pas, elle tire la note tenue, comme dans Gwerr.
          pattern.notes.push({ ...note(tempoOf(v.getUint32(i, true)), length ? tempoOf(length) : 0.25, v.getUint16(i + 12, true), b[i + 21] / 128), ...(v.getUint16(i + 4, true) & 8 ? { slide: true } : {}), channel: v.getUint16(i + 6, true) })
        }
        break
      case ID.arrangement: arrangements.push([]); rows.push([]); break
      case ID.track:
        if (!rows.length) rows.push([])
        if (size > 12) rows.at(-1)!.push(b[12] !== 0)
        break
      case ID.playlist: {
        if (!size) break
        const step = itemSize(v)
        if (!step) {
          unreadable = true
          break
        }
        if (!arrangements.length) arrangements.push([])
        const top = version[0] > 12 || (version[0] === 12 && (version[1] > 9 || (version[1] === 9 && version[2] >= 1))) ? 499 : 198
        for (let i = 0; i < size; i += step) {
          const index = v.getUint16(i + 6, true)
          const raw = v.getUint32(i + 24, true)
          // −1, entier ou décimal : pas de décalage. Pour un motif, des tics ; pour un son, des millisecondes.
          const unset = raw === 0xffffffff || raw === 0xbf800000
          arrangements.at(-1)!.push({ at: tempoOf(v.getUint32(i, true)), index, length: tempoOf(v.getUint32(i + 8, true)), row: top - v.getUint16(i + 12, true), muted: (v.getUint16(i + 18, true) & 0x1000) !== 0, offset: unset ? 0 : index > 20480 ? (raw < 0x30000000 ? tempoOf(raw) : 0) : Math.max(0, v.getFloat32(i + 24, true) || 0) })
        }
        break
      }
      case ID.mixer:
        for (let i = 0; i + 12 <= size; i += 12) {
          const strip = (v.getUint16(i + 6, true) >> 6) & 127
          const x = inserts.get(strip) ?? { volume: 1, pan: 0 }
          // 12800 : 0 dB ; 16000 : +5,6 dB. Une course de fader, proche d'un cube.
          if (b[i + 4] === 192) x.volume = (Math.max(0, v.getInt32(i + 8, true)) / 12800) ** 2.9
          if (b[i + 4] === 193) x.pan = v.getInt32(i + 8, true) / 6400
          inserts.set(strip, x)
        }
        break
    }
    if (!channel) continue
    switch (id) {
      case ID.channelOn: channel.on = value !== 0; break
      case ID.channelType: channel.type = value; break
      case ID.route: channel.route = value > 127 ? 0 : value; break
      case ID.channelColor: channel.color = nearestColor(b[0], b[1], b[2]); break
      case ID.root: channel.root = value; break
      case ID.oldName: channel.name ||= string(b); break
      case ID.name: channel.name = string(b) || channel.name; break
      case ID.pluginName: channel.plugin = string(b); break
      case ID.sample: channel.sample = string(b); break
      case ID.levels:
        if (size >= 8) {
          channel.pan = clamp(v.getUint32(0, true) / 6400 - 1, -1, 1)
          channel.volume = v.getUint32(4, true) / 12800
          if (size >= 12) channel.pitch = clamp(v.getInt32(8, true) / 100, -24, 24)
        }
        break
      // Durée voulue en 192es de noire (0 : aucune), hauteur en centièmes, puis multiplicateur de durée, en puissances de 2.
      case ID.params:
        if (size >= 108) {
          const [beats, times, tune] = [v.getUint32(96, true) / 192, 2 ** clamp(v.getInt32(104, true) / 10_000, -2, 2), clamp(v.getInt32(100, true) / 100, -24, 24)]
          // Le mode 0 rejoue le fichier plus ou moins vite : la hauteur suit. Les autres la gardent.
          if (beats > 0 || times !== 1 || tune) channel.stretch = { beats, times, tune, resample: size < 112 || v.getInt32(108, true) === 0 }
        }
        break
    }
  }
  bpm ||= coarse + fine || 120
  for (const p of patterns.values()) p.length ||= Math.max(4, Math.ceil(p.notes.reduce((m, n) => Math.max(m, n.start + 0.02), 0) / 4) * 4)

  const which = arrangements.findIndex((a) => a.length)
  let items = arrangements[which] ?? []
  const lost: string[] = []
  if (!items.length) {
    if (unreadable) lost.push('La playlist de cette version de FL Studio n’a pas pu être lue : les motifs sont posés à la suite.')
    else if (patterns.size) lost.push('La playlist est vide : les motifs sont posés à la suite.')
    let next = 0
    items = [...patterns].filter(([, p]) => p.notes.length).sort(([a], [b]) => a - b).map(([id, p]) => ({ at: (next += p.length) - p.length, index: 20480 + id, length: p.length, row: -1, muted: false, offset: 0 }))
  }

  const clips = new Map<number, Draft[]>()
  const put = (id: number, c: Draft) => clips.set(id, [...(clips.get(id) ?? []), c])
  let automation = 0
  for (const i of items) {
    if (i.muted || rows[which]?.[i.row] === false) continue
    if (i.index > 20480) {
      const p = patterns.get(i.index - 20480)
      if (!p) continue
      const parts = new Map<number, Note[]>()
      for (const { channel, ...n } of p.notes) {
        const own = parts.get(channel)
        if (own) own.push(n)
        else parts.set(channel, [n])
      }
      for (const [id, notes] of parts) put(id, { name: p.name || `Motif ${i.index - 20480}`, start: i.at, length: i.length || p.length, offset: i.offset % p.length, loop: p.length, notes })
      continue
    }
    const c = channels.get(i.index)
    if (c?.type === AUTOMATION) automation++
    else if (c?.sample) {
      const tune = c.pitch + 60 - c.root
      put(c.id, { name: c.name, start: i.at, length: i.length, offset: ((i.offset / 1000) * bpm) / 60, sample: c.sample, ...(c.stretch ? { stretch: { ...c.stretch, tune: c.stretch.tune + tune } } : tune ? { tune } : {}) })
    }
  }

  let layers = 0
  const drafts = [...channels.values()].map((c): DraftTrack => {
    const own = clips.get(c.id) ?? []
    const strip = inserts.get(c.route)
    const label = c.name || c.plugin || c.sample.split(/[\\/]/).at(-1)?.replace(/\.\w+$/, '') || `Canal ${c.id + 1}`
    const played = own.flatMap((x) => x.notes ?? []).filter((n) => !n.slide || !c.sample)
    const kit = /fpc|drum|slicex|fruity slicer/i.test(`${c.plugin} ${c.name}`)
    let pads: Pad[] | undefined
    if (c.type === LAYER && played.length) layers++
    // Des percussions ne glissent pas.
    if (kit || (c.type !== AUDIO && c.sample)) for (const x of own) x.notes = x.notes?.filter((n) => !n.slide)
    if (c.type !== AUDIO && c.sample && played.length) {
      // Un sampler joue son vrai fichier : un pad par hauteur jouée.
      const pitches = [...new Set(played.map((n) => n.pitch))].sort((a, b) => a - b).slice(0, 32)
      pads = pitches.map((p) => ({ sound: c.sample, gain: 1, tune: clamp(p - c.root + c.pitch, -24, 24) }))
      for (const x of own) x.notes = x.notes?.flatMap((n) => (pitches.includes(n.pitch) ? [{ ...n, pitch: pitches.indexOf(n.pitch) }] : []))
    } else if (kit) for (const x of own) x.notes = x.notes?.map((n) => ({ ...n, pitch: drumPad(n.pitch) }))
    return { name: label, hints: [label, c.plugin], drums: kit, pads, color: c.color, volume: c.volume * (c.route ? (strip?.volume ?? 1) : 1), pan: c.pan + (c.route ? (strip?.pan ?? 0) : 0), mute: !c.on, clips: own }
  })
  if (automation) lost.push(`${plural(automation, 'automation laissée', 'automations laissées')} de côté.`)
  if (layers) lost.push(`${plural(layers, 'canal « Layer » joue', 'canaux « Layer » jouent')} un seul son.`)
  if (arrangements.filter((a) => a.length).length > 1) lost.push('Seul le premier arrangement est repris.')
  return assemble(title || fallback, bpm, drafts, lost, inserts.get(0)?.volume ?? 0.9)
}
