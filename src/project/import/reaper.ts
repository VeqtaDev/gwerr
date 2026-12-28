/** Lit un projet Reaper (`.rpp`) : du texte, en blocs `<NOM …` fermés par `>`. */
import { assemble, drumPad, nearestColor, note, padFor, plural, type Draft, type DraftTrack, type Imported } from './common'
import type { Note } from '../types'

type Block = { head: string[]; lines: string[][]; blocks: Block[] }

/** Un mot peut être entouré de ", ' ou ` selon ce qu'il contient. */
const words = (line: string) => [...line.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4])

function parse(text: string): Block {
  const root: Block = { head: [], lines: [], blocks: [] }
  const open = [root]
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line === '>') {
      if (open.length > 1) open.pop()
    } else if (line[0] === '<') {
      const block: Block = { head: words(line.slice(1)), lines: [], blocks: [] }
      open.at(-1)!.blocks.push(block)
      open.push(block)
    } else open.at(-1)!.lines.push(words(line))
  }
  return root
}
const field = (lines: string[][], key: string) => lines.find((l) => l[0] === key)?.slice(1)
const num = (v: string | undefined, or: number) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : or)

/** Secondes → noires, en suivant les changements de tempo. */
function tempoMap(project: Block, bpm: number) {
  const points = (project.blocks.find((b) => b.head[0] === 'TEMPOENVEX')?.lines ?? [])
    .filter((l) => l[0] === 'PT').map((l) => ({ at: num(l[1], 0), bpm: num(l[2], bpm), steady: num(l[3], 1) === 1 }))
    .filter((p) => p.bpm > 0).sort((a, b) => a.at - b.at)
  if (!points.length || points[0].at > 0) points.unshift({ at: 0, bpm, steady: true })
  let beats = 0
  const marks = points.map((p, i) => {
    const mark = { ...p, beats, next: points[i + 1] }
    if (mark.next) beats += ((mark.next.at - p.at) * (p.steady ? p.bpm : (p.bpm + mark.next.bpm) / 2)) / 60
    return mark
  })
  const toBeats = (s: number) => {
    const m = marks.findLast((x) => x.at <= s) ?? marks[0]
    const t = s - m.at
    const slope = m.steady || !m.next ? 0 : (m.next.bpm - m.bpm) / (m.next.at - m.at || 1)
    return m.beats + (t * (m.bpm + (slope * t) / 2)) / 60
  }
  return { first: points[0].bpm, varies: points.some((p) => Math.abs(p.bpm - points[0].bpm) > 0.01), toBeats }
}

/** Les notes d'une source MIDI, et sa longueur en noires. */
function midi(source: Block): { notes: (Note & { channel: number })[]; length: number } {
  const ppq = num(field(source.lines, 'HASDATA')?.[1], 960) || 960
  const held = new Map<number, { at: number; velocity: number; muted: boolean }[]>()
  const notes: (Note & { channel: number })[] = []
  let tick = 0
  for (const l of source.lines) {
    // E, e : événement (choisi ou non) ; Em, em : muet.
    if (!/^[Ee]m?$/.test(l[0])) continue
    tick += num(l[1], 0)
    const [status, a, b] = l.slice(2, 5).map((x) => parseInt(x, 16))
    const kind = status & 0xf0
    if (kind !== 0x90 && kind !== 0x80) continue
    const key = (status & 15) * 128 + a
    if (kind === 0x90 && b > 0) {
      held.set(key, [...(held.get(key) ?? []), { at: tick, velocity: b / 127, muted: l[0].length > 1 }])
      continue
    }
    const on = held.get(key)?.shift()
    if (on && !on.muted) notes.push({ ...note(on.at / ppq, (tick - on.at) / ppq, a, on.velocity), channel: status & 15 })
  }
  return { notes, length: tick / ppq }
}

export function readReaper(text: string, name: string): Imported {
  if (!/^\s*<REAPER_PROJECT\b/.test(text)) throw new Error('Ce n’est pas un projet Reaper.')
  const project = parse(text).blocks[0]
  const tempo = tempoMap(project, num(field(project.lines, 'TEMPO')?.[0], 120))
  const { toBeats } = tempo
  let unread = 0
  const drafts = project.blocks.filter((b) => b.head[0] === 'TRACK').map((t): DraftTrack => {
    const title = field(t.lines, 'NAME')?.[0] ?? ''
    const [volume, pan] = field(t.lines, 'VOLPAN') ?? []
    const [mute, solo] = field(t.lines, 'MUTESOLO') ?? []
    const colour = num(field(t.lines, 'PEAKCOL')?.[0], 0)
    const plugins = t.blocks.filter((b) => b.head[0] === 'FXCHAIN').flatMap((b) => b.blocks.map((x) => x.head[1] ?? ''))
    const clips: Draft[] = []
    let percussion = 0
    let melodic = 0
    for (const item of t.blocks.filter((b) => b.head[0] === 'ITEM')) {
      if (num(field(item.lines, 'MUTE')?.[0], 0)) continue
      // Les prises se suivent dans le même bloc, séparées par une ligne TAKE ; les réglages de la première sont ceux de l'objet.
      const cuts = item.lines.flatMap((l, i) => (l[0] === 'TAKE' ? [i] : []))
      const chosen = item.lines.filter((l) => l[0] === 'TAKE').findIndex((l) => l.includes('SEL'))
      const lines = chosen < 0 ? item.lines.slice(0, cuts[0]) : item.lines.slice(cuts[chosen] + 1, cuts[chosen + 1])
      let source = item.blocks.filter((b) => b.head[0] === 'SOURCE')[chosen + 1]
      const at = num(field(item.lines, 'POSITION')?.[0], 0)
      const seconds = num(field(item.lines, 'LENGTH')?.[0], 0)
      const play = field(lines, 'PLAYRATE')
      const rate = num(play?.[0], 1) || 1
      // Sans « garder la hauteur », un son accéléré monte aussi.
      const tune = num(play?.[2], 0) + (num(play?.[1], 1) ? 0 : 12 * Math.log2(rate))
      let skip = num(field(lines, 'SOFFS')?.[0], 0)
      const start = toBeats(at)
      const length = toBeats(at + seconds) - start
      if (!source || length <= 0) continue
      const loops = num(field(item.lines, 'LOOP')?.[0], 0) === 1
      // Une section ne joue qu'un morceau du fichier.
      let section = false
      while (source.head[1] === 'SECTION') {
        skip += num(field(source.lines, 'STARTPOS')?.[0], 0)
        section = true
        const inner: Block | undefined = source.blocks.find((b) => b.head[0] === 'SOURCE')
        if (!inner) break
        source = inner
      }
      const label = field(lines, 'NAME')?.[0] ?? title
      // Décalage en noires, au tempo où l'objet commence : c'est ainsi que le moteur le relit.
      const perSecond = (toBeats(at + 0.01) - start) / 0.01
      if (source.head[1].startsWith('MIDI')) {
        const { notes, length: whole } = midi(source)
        if (!notes.length) continue
        notes.forEach((n) => (n.channel === 9 ? percussion++ : melodic++))
        clips.push({ name: label, start, length, offset: (skip * perSecond) / rate, loop: loops && whole > 0 ? whole / rate : 0, notes: notes.map(({ channel: _, ...n }) => ({ ...n, start: n.start / rate, length: n.length / rate })) })
        continue
      }
      const file = field(source.lines, 'FILE')?.[0]
      if (!file) {
        unread++
        continue
      }
      clips.push({ name: label, start, length, offset: (skip * (tempo.first / 60)) / rate, loop: loops && !section ? 1 : 0, sample: file, ...(Math.abs(rate - 1) > 0.002 ? { tempo: tempo.first / rate } : {}), tune })
    }
    const drums = percussion > melodic || (melodic > 0 && padFor(title) !== undefined && !/bass|808/i.test(title))
    if (drums) for (const c of clips) c.notes = c.notes?.map((n) => ({ ...n, pitch: drumPad(n.pitch) }))
    return {
      name: title, hints: [title, ...plugins], drums,
      // 0x1BBGGRR ; sans le bit du haut, la piste a la couleur par défaut.
      color: colour & 0x1000000 ? nearestColor(colour & 255, (colour >> 8) & 255, (colour >> 16) & 255) : undefined,
      volume: num(volume, 1), pan: num(pan, 0), mute: num(mute, 0) !== 0, solo: num(solo, 0) !== 0, clips,
    }
  })
  const lost: string[] = []
  if (tempo.varies) lost.push('Le tempo change en cours de morceau : Gwerr garde le premier, l’audio enregistré peut se décaler.')
  if (unread) lost.push(`${plural(unread, 'clip illisible', 'clips illisibles')} (vidéo, sous-projet ou source vide).`)
  return assemble(name, tempo.first, drafts, lost, num(field(project.lines, 'MASTER_VOLUME')?.[0], 0.9))
}
