/** Dit en deux mots ce qui a changé entre deux états du projet : « Annulé : clip déplacé ». */
import type { Clip, Project, Track } from './types'

const s = (n: number) => (n > 1 ? 's' : '')
const count = (n: number, one: string, feminine = false) => {
  const many = Math.abs(n)
  return `${many > 1 ? `${many} ` : ''}${one}${s(many)} ${n > 0 ? 'ajouté' : 'supprimé'}${feminine ? 'e' : ''}${s(many)}`
}
const TRACK: Partial<Record<keyof Track, string>> = {
  name: 'nom de la piste', color: 'couleur de la piste', instrument: 'réglage du son', volume: 'volume', pan: 'balance', mute: 'piste muette', solo: 'solo',
  eqLow: 'égaliseur', eqMid: 'égaliseur', eqHigh: 'égaliseur', reverb: 'réverb', delay: 'écho', amp: 'ampli', input: 'entrée', automation: 'courbe', output: 'sortie de la piste', sends: 'envoi vers un bus', effects: 'effet',
}
const PROJECT: Partial<Record<keyof Project, string>> = { name: 'nom du projet', bpm: 'tempo', looping: 'boucle', loopStart: 'boucle', loopEnd: 'boucle', metronome: 'métronome', master: 'volume général', markers: 'repère', buses: 'réglage d’un bus' }

function clip(a: Clip, b: Clip): string {
  if (a.notes !== b.notes) return b.notes.length !== a.notes.length ? count(b.notes.length - a.notes.length, 'note', true) : 'notes modifiées'
  if (a.tempo !== b.tempo) return 'étirement du clip'
  if (a.tune !== b.tune) return 'hauteur du clip'
  if (a.length !== b.length || a.offset !== b.offset) return 'longueur du clip'
  if (a.start !== b.start) return 'clip déplacé'
  if (a.muted !== b.muted) return 'clip muet'
  if (a.pattern !== b.pattern) return 'longueur du motif'
  return a.name !== b.name ? 'nom du clip' : 'clip modifié'
}

export function describe(a: Project, b: Project): string {
  if (a.tracks.length !== b.tracks.length) return count(b.tracks.length - a.tracks.length, 'piste', true)
  if (a.tracks.some((t, i) => t.id !== b.tracks[i].id)) return 'ordre des pistes'
  const wires = (b.buses?.length ?? 0) - (a.buses?.length ?? 0)
  if (wires) return wires > 0 ? 'bus ajouté' : 'bus supprimé'
  const clips = (p: Project) => p.tracks.flatMap((t) => t.clips)
  const [ca, cb] = [clips(a), clips(b)]
  if (ca.length !== cb.length) return count(cb.length - ca.length, 'clip')
  for (const [i, t] of a.tracks.entries()) {
    const u = b.tracks[i]
    if (t === u) continue
    for (const key of Object.keys(TRACK) as (keyof Track)[]) if (t[key] !== u[key]) return TRACK[key]!
  }
  const before = new Map(ca.map((c) => [c.id, c]))
  const changed = cb.filter((c) => before.get(c.id) !== c)
  if (changed.length > 1) return 'clips modifiés'
  if (changed.length) return before.has(changed[0].id) ? clip(before.get(changed[0].id)!, changed[0]) : 'clip modifié'
  for (const key of Object.keys(PROJECT) as (keyof Project)[]) if (a[key] !== b[key]) return PROJECT[key]!
  return 'dernier changement'
}
