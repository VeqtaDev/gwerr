/** Projets d'autres logiciels : FL Studio, Reaper, Ableton Live. */
import type { Project, Sound } from '../types'
import { clamp, readTempo, uid } from '../types'
import { readAbleton } from './ableton'
import type { Imported } from './common'
import { readFl } from './fl'
import { readReaper } from './reaper'

export const FOREIGN = ['flp', 'rpp', 'als']
export const isForeign = (path: string) => FOREIGN.includes(path.split('.').at(-1)!.toLowerCase())
/** Un `.als` légitime dépasse rarement 100 Mo une fois ouvert ; une archive piégée peut en faire des milliers. */
const MAX_TEXT = 512 << 20

async function unzip(data: ArrayBuffer): Promise<string> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length
    if (size > MAX_TEXT) throw new Error('Ce projet Ableton est trop gros pour être lu.')
    parts.push(r.value as Uint8Array<ArrayBuffer>)
  }
  return new Blob(parts).text()
}

export async function readForeign(path: string, data: ArrayBuffer): Promise<Imported> {
  const file = path.split(/[\\/]/).at(-1)!
  const name = file.replace(/\.\w+$/, '')
  const ext = file.split('.').at(-1)!.toLowerCase()
  if (ext === 'flp') return readFl(data, name)
  if (ext === 'rpp') return readReaper(new TextDecoder().decode(data), name)
  const packed = new Uint8Array(data)[0] === 0x1f
  return readAbleton(packed ? await unzip(data) : new TextDecoder().decode(data), name)
}

/** Remplace les chemins d'origine par les sons trouvés, puis déroule les clips qui se répètent. */
export function settle({ project, looped, stretched }: Imported, found: Map<string, Sound>): Project {
  const place = (x: string) => found.get(x)?.id ?? x
  const repeats = new Set(looped)
  return {
    ...project,
    tracks: project.tracks.map((t) => ({
      ...t,
      instrument: t.instrument.kind === 'drums' ? { ...t.instrument, pads: t.instrument.pads.map((p) => ({ ...p, sound: place(p.sound) })) } : t.instrument,
      clips: t.clips.flatMap((c) => {
        if (!c.sample) return [c]
        const sound = found.get(c.sample)
        const clip = { ...c, sample: place(c.sample) }
        const s = stretched[c.id]
        // Sans le fichier, sa durée manque : seul un étirement en pourcentage peut encore suivre.
        if (s && (sound || !s.beats)) {
          const tempo = clamp(s.beats && sound ? (s.beats * s.times * 60) / sound.seconds : project.bpm * s.times, 5, 2_000)
          const tune = clamp(Math.round((s.tune + (s.resample ? 12 * Math.log2(project.bpm / tempo) : 0)) * 100) / 100, -24, 24)
          // Le décalage est une place dans le fichier, comptée jusqu'ici au tempo du morceau.
          Object.assign(clip, { tempo, offset: (clip.offset * tempo) / project.bpm }, tune ? { tune } : {})
        }
        const whole = sound ? (sound.seconds * readTempo(clip, project.bpm)) / 60 : 0
        if (!repeats.has(c.id) || whole < 0.05 || clip.offset + clip.length <= whole + 0.01) return [clip]
        const out = []
        for (let done = 0, offset = clip.offset % whole; done < clip.length - 0.01 && out.length < 1_000; offset = 0) {
          const length = Math.min(whole - offset, clip.length - done)
          out.push({ ...clip, id: uid(), start: clip.start + done, length, offset })
          done += length
        }
        return out
      }),
    })),
  }
}
