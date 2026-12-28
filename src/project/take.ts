/** Pose une prise dans l'arrangement : l'audio des pistes armées, les notes du clavier. */
import { BEATS_PER_BAR, uid, type Project, type Sound } from './types'

export type Take = {
  from: number
  to: number
  /** Retard de la carte son, en secondes : le début du fichier à sauter pour retomber sur le temps. */
  latency: number
  notes: { track: number; start: number; length: number; pitch: number; velocity: number }[]
  files: [channel: number, path: string][]
}

/** Modifie `p` et rend les identifiants des clips posés. `sounds` : les fichiers de la prise, déjà lus. */
export function placeTake(p: Project, take: Take, armed: number[], sounds: Record<string, Sound>): string[] {
  const made: string[] = []
  const length = take.to - take.from
  if (length < 0.05) return made
  for (const t of p.tracks) {
    const file = t.instrument.kind === 'audio' && armed.includes(t.id) ? take.files.find(([c]) => c === (t.input?.channel ?? 0))?.[1] : undefined
    const sound = file && sounds[file]
    if (sound) {
      const offset = Math.min((take.latency * p.bpm) / 60, length / 2)
      // La fin de la prise n'est jamais plus longue que le fichier.
      const heard = Math.min(length - offset, (sound.seconds * p.bpm) / 60 - offset)
      const id = uid()
      t.clips.push({ id, name: t.name, start: take.from, length: Math.max(0.05, heard), offset, pattern: 0, notes: [], sample: file })
      made.push(id)
    }
    const played = take.notes.filter((n) => n.track === t.id)
    if (played.length) {
      // Le clip s'arrête sur une mesure entière, prêt à être répété.
      const last = Math.max(...played.map((n) => n.start + n.length)) - take.from
      const bars = Math.max(1, Math.ceil((last - 0.05) / BEATS_PER_BAR)) * BEATS_PER_BAR
      const id = uid()
      t.clips.push({ id, name: t.name, start: take.from, length: bars, offset: 0, pattern: bars, notes: played.map((n) => ({ id: uid(), start: Math.max(0, n.start - take.from), length: Math.max(0.05, n.length), pitch: n.pitch, velocity: n.velocity })) })
      made.push(id)
    }
  }
  return made
}
