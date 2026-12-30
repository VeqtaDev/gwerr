/** Une copie du moteur dans son propre fil : extraits et exports ne figent jamais la page. L'arrêter, c'est fermer ce fil. */
type X = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory }
let x: X
const answer = (id: number, value: unknown, moved: Transferable[] = []) => self.postMessage({ id, value }, { transfer: moved })
/** La place d'abord : la mémoire peut grandir, et une vue prise avant ne vaudrait plus rien. */
const project = (list: Float64Array) => { const at = x.inbox(list.length); new Float64Array(x.memory.buffer, at, list.length).set(list) }
const bytes = (size: number) => x.memory.buffer.slice(x.bytes(), x.bytes() + size) as ArrayBuffer

self.onmessage = async ({ data: [id, kind, ...a] }) => {
  try {
    if (kind === 'start') {
      x = (await WebAssembly.instantiate(a[0] as WebAssembly.Module, {})).exports as X
      x.init(48_000)
      answer(id, null)
    } else if (kind === 'sound') {
      const [number, rate, left, right] = a
      const at = x.audio(left.length * 2)
      const to = new Float32Array(x.memory.buffer, at, left.length * 2)
      to.set(left)
      to.set(right, left.length)
      x.add_sound(number, rate)
      answer(id, null)
    } else if (kind === 'font') {
      const at = x.file(a[1].length)
      new Uint8Array(x.memory.buffer, at, a[1].length).set(a[1])
      answer(id, new TextDecoder().decode(bytes(x.add_font(a[0]))))
    } else if (kind === 'drop_font') answer(id, x.drop_font(a[0]) ?? null)
    else if (kind === 'font_part') {
      project(new Float64Array(a[1].flat()))
      const part = bytes(x.font_part(a[0]))
      answer(id, part, [part])
    } else if (kind === 'library') answer(id, new TextDecoder().decode(bytes(x.library())))
    else if (kind === 'excerpt') {
      project(a[0])
      const from = x.excerpt_from(a[2])
      const wav = bytes(x.excerpt_wav(a[1], a[2]))
      answer(id, { from, wav }, [wav])
    } else if (kind === 'export') {
      project(a[0])
      x.export_start(48_000)
      for (let part = 0; part < 1; ) self.postMessage({ id, part: (part = x.export_step()) })
      const wav = bytes(x.export_wav())
      answer(id, wav, [wav])
    }
  } catch (e) {
    self.postMessage({ id, error: String(e) })
  }
}
