/** Le projet en une suite de nombres, dans l'ordre où engine/web/src/lib.rs la lit. */
import { PARAMS } from '@/project/automation'
import { HOUSE, type Lane, type Project, type Wave } from '@/project/types'

const WAVES: Wave[] = ['sine', 'triangle', 'saw', 'square']
/** Même ordre que engine/src/sounds.rs ; un test le vérifie. */
export const FACTORY = ['kick', 'kick-dry', 'kick-boom', 'kick-house', 'kick-live', 'kick-dusty', 'snare', 'snare-trap', 'snare-live', 'snare-dusty', 'clap', 'clap-wide', 'snap', 'rim', 'hat-closed', 'hat-open', 'hat-trap', 'hat-live', 'hat-live-open', 'ride', 'crash', 'shaker', 'tambourine', 'tom-low', 'tom-high', 'conga-low', 'conga-high', 'bell', 'triangle', 'riser', 'crash-reverse', 'impact', 'vinyl']
/** Dans la page, chaque instrument d'une soundfont voyage seul : son morceau de fichier a son propre numéro. */
export const partKey = (i: { font: string; bank: number; program: number }) => `${i.font}#${i.bank}/${i.program}`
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
      out.push(1, WAVES.indexOf(s.waveA), WAVES.indexOf(s.waveB), s.mix, s.detune, s.octave, s.cutoff, s.resonance, s.envAmount, s.attack, s.decay, s.sustain, s.release, s.voices ?? 1, s.spread ?? 0, s.width ?? 0, s.sub ?? 0, s.noise ?? 0, s.filterDecay ?? 0, +!!s.steep, s.pwm ?? 0, s.vibrato ?? 0, s.drive ?? 0)
    } else if (t.instrument.kind === 'fm') {
      const s = t.instrument.params
      out.push(3, s.algorithm, s.feedback, s.vibrato)
      for (const o of s.ops) out.push(o.ratio, o.detune, o.level, o.attack, o.decay, o.sustain, o.release, o.touch)
    } else if (t.instrument.kind === 'sampler' && (t.instrument.font === HOUSE || numbers.has(partKey(t.instrument)))) {
      const { font, bank, program, params: s } = t.instrument
      out.push(4, font === HOUSE ? -1 : numbers.get(partKey(t.instrument))!, bank, program, s.attack, s.release, s.cutoff, s.tune)
    } else out.push(2)
    out.push(t.volume, t.pan, +t.mute, +t.solo, t.eqLow, t.eqMid, t.eqHigh, t.reverb, t.delay, t.chorus ?? 0)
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
