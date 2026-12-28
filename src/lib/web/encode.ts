/** Le projet en une suite de nombres, dans l'ordre où engine/web/src/lib.rs la lit. */
import { PARAMS } from '@/project/automation'
import type { Lane, Project, Wave } from '@/project/types'

const WAVES: Wave[] = ['sine', 'triangle', 'saw', 'square']
const FACTORY = ['kick', 'kick-dry', 'snare', 'clap', 'rim', 'hat-closed', 'hat-open', 'shaker', 'tom-low', 'tom-high', 'bell', 'crash']
/** Un son d'usine : son rang en négatif ; un son importé : son numéro ; sinon rien. */
export const soundNumber = (id: string | undefined, numbers: Map<string, number>) => {
  const i = id === undefined ? -1 : FACTORY.indexOf(id)
  return i >= 0 ? -i - 1 : ((id !== undefined && numbers.get(id)) ?? NaN) || NaN
}

export function encode(p: Project, numbers: Map<string, number>): Float64Array<ArrayBuffer> {
  const out: number[] = [p.bpm, +p.looping, p.loopStart, p.loopEnd, +p.metronome, p.master, p.tracks.length]
  const curves = (lanes: Lane[] = []) => {
    out.push(lanes.length)
    for (const l of lanes) {
      out.push(PARAMS.findIndex((p) => p.id === l.param), l.points.length)
      for (const x of l.points) out.push(x.beat, x.value)
    }
  }
  for (const t of p.tracks) {
    out.push(t.id)
    if (t.instrument.kind === 'drums') {
      out.push(0, t.instrument.pads.length)
      for (const x of t.instrument.pads) out.push(soundNumber(x.sound, numbers), x.gain, x.tune)
    } else if (t.instrument.kind === 'synth') {
      const s = t.instrument.params
      out.push(1, WAVES.indexOf(s.waveA), WAVES.indexOf(s.waveB), s.mix, s.detune, s.octave, s.cutoff, s.resonance, s.envAmount, s.attack, s.decay, s.sustain, s.release)
    } else out.push(2)
    out.push(t.volume, t.pan, +t.mute, +t.solo, t.eqLow, t.eqMid, t.eqHigh, t.reverb, t.delay)
    if (t.amp) out.push(1, t.amp.gate, t.amp.drive, t.amp.bass, t.amp.middle, t.amp.treble, +t.amp.cabinet, t.amp.level)
    else out.push(0)
    if (t.input) out.push(1, t.input.channel, +t.input.monitor)
    else out.push(0)
    curves(t.automation)
    out.push(...(t.output === undefined ? [0] : [1, t.output]), t.sends?.length ?? 0)
    for (const s of t.sends ?? []) out.push(s.bus, s.amount)
    const clips = t.clips.filter((c) => !c.muted)
    out.push(clips.length)
    for (const c of clips) {
      out.push(c.start, c.length, c.offset, c.pattern, soundNumber(c.sample, numbers), c.tempo ?? 0, c.tune ?? 0, c.notes.length)
      for (const n of c.notes) out.push(n.start, n.length, n.pitch, n.velocity, +!!n.slide)
    }
  }
  out.push(p.buses?.length ?? 0)
  for (const b of p.buses ?? []) {
    out.push(b.id, b.volume, b.pan, +b.mute, b.eqLow, b.eqMid, b.eqHigh, b.drive, b.squeeze, b.reverb, b.delay)
    curves(b.automation)
  }
  return new Float64Array(out)
}
