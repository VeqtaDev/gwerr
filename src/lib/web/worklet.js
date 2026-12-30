/** Le fil audio de la page : il fait tourner le moteur Rust, 128 images à la fois. */
/** 9 valeurs générales, 64 pistes, 8 bus : STATUS dans engine/web/src/lib.rs. */
const STATUS = 81
class Gwerr extends AudioWorkletProcessor {
  constructor({ processorOptions: { module } }) {
    super()
    this.x = new WebAssembly.Instance(module, {}).exports
    this.x.init(sampleRate)
    this.turn = 0
    this.tuning = false
    this.rolling = false
    this.seen = new Float64Array(STATUS)
    /** Ce que le micro a donné pendant la prise. */
    this.tape = null
    this.port.onmessage = ({ data }) => { try { this.receive(data) } catch { this.port.postMessage('crash') } }
  }
  /** La place d'abord : la mémoire peut grandir, et une vue prise avant ne vaudrait plus rien. */
  numbers(list) { const at = this.x.inbox(list.length); new Float64Array(this.x.memory.buffer, at, list.length).set(list) }
  receive([kind, ...a]) {
    const x = this.x
    if (kind === 'project') { this.numbers(a[0]); x.set_project() }
    else if (kind === 'sound') {
      const [number, rate, left, right] = a
      const at = x.audio(left.length * 2)
      const to = new Float32Array(x.memory.buffer, at, left.length * 2)
      to.set(left); to.set(right, left.length)
      x.add_sound(number, rate)
    } else if (kind === 'demo') { this.numbers(a[0]); x.demo() }
    else if (kind === 'font') {
      const at = x.file(a[1].length)
      new Uint8Array(x.memory.buffer, at, a[1].length).set(a[1])
      x.add_font(a[0])
    } else if (kind === 'tuning') this.tuning = a[0]
    else if (kind === 'record') { this.tape = []; x.record() }
    else if (kind === 'finish') {
      const n = x.pause()
      const take = n ? Array.from(new Float64Array(x.memory.buffer, x.take(), n)) : null
      this.port.postMessage({ take, tape: this.tape ?? [], rate: sampleRate })
      this.tape = null
    } else x[kind](...a)
  }
  process([input], [output]) {
    const x = this.x
    const n = output[0].length
    for (const ch of [0, 1]) {
      const to = new Float32Array(x.memory.buffer, x.input(ch), n)
      const from = input[ch]
      if (from) to.set(from)
      else to.fill(0)
    }
    x.render(n)
    output.forEach((o, ch) => o.set(new Float32Array(x.memory.buffer, x.output(ch % 2), n)))
    if (this.tape && this.rolling && input[0]) this.tape.push([input[0].slice(), (input[1] ?? input[0]).slice()])
    const at = x.report(this.tuning && this.turn % 24 === 0)
    const r = new Float64Array(x.memory.buffer, at, STATUS)
    // La prise commence après le décompte.
    this.rolling = r[2] === 1 && r[3] === 0
    // Les niveaux gardent leur maximum jusqu'au prochain envoi, environ soixante fois par seconde.
    for (let i = 0; i < STATUS; i++) this.seen[i] = i < 4 ? r[i] : i !== 8 ? Math.max(this.seen[i], r[i]) : !this.tuning ? 0 : this.turn % 24 === 0 ? r[i] : this.seen[i]
    if (++this.turn % 6 === 0) {
      this.port.postMessage(this.seen)
      this.seen.fill(0, 4, 8).fill(0, 9)
    }
    return true
  }
}
registerProcessor('gwerr', Gwerr)
