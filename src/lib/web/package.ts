/** Lit et écrit un `.gwerr` dans la page : la même archive ZIP sans compression que engine/src/package.rs, avec les mêmes refus. */
export const AUDIO = ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac', 'mp4']
const PROJECT = 'projet.json'
const PREVIEW = 'apercu.wav'
const PREVIEW_FROM = 'apercu.txt'

const TABLE = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
export function crc32(data: Uint8Array) {
  let c = ~0
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 255] ^ (c >>> 8)
  return ~c >>> 0
}
const sound = (name: string) => name.startsWith('sons/') && [...AUDIO, 'sf2'].includes(name.split('.').at(-1)!.toLowerCase())

type Bytes = Uint8Array<ArrayBuffer>
export function writePackage(project: string, preview: { wav: ArrayBuffer; from: number } | null, sounds: [name: string, data: Bytes][]): Blob {
  const text = new TextEncoder()
  const parts: Bytes[] = []
  const directory: Bytes[] = []
  let at = 0
  const add = (name: string, data: Bytes) => {
    if (at + data.length > 0xffff_ffff) throw new Error('Le projet dépasse 4 Go : retire des fichiers audio.')
    const title = text.encode(name)
    const fields = new DataView(new ArrayBuffer(26))
    ;[20, 1 << 11, 0, 0, 0x21].forEach((v, i) => fields.setUint16(i * 2, v, true))
    ;[crc32(data), data.length, data.length].forEach((v, i) => fields.setUint32(10 + i * 4, v, true))
    fields.setUint16(22, title.length, true)
    const head = new Uint8Array(fields.buffer)
    const tail = new DataView(new ArrayBuffer(14))
    tail.setUint32(10, at, true)
    directory.push(text.encode('PK\x01\x02\x14\x00'), head, new Uint8Array(tail.buffer), title)
    parts.push(text.encode('PK\x03\x04'), head, title, data)
    at += 30 + title.length + data.length
  }
  add(PROJECT, text.encode(project))
  if (preview) {
    add(PREVIEW, new Uint8Array(preview.wav))
    add(PREVIEW_FROM, text.encode(String(preview.from)))
  }
  for (const [name, data] of sounds) {
    if (!sound(name)) throw new Error(`Son inattendu dans le projet : ${name}.`)
    add(name, data)
  }
  const size = directory.reduce((n, d) => n + d.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x0605_4b50, true)
  const count = (preview ? 3 : 1) + sounds.length
  end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, at, true)
  return new Blob([...parts, ...directory, new Uint8Array(end.buffer)])
}

export type Opened = { content: string; preview: Bytes | null; from: number; sounds: { name: string; data: Bytes; crc: number }[] }
export function readPackage(buffer: ArrayBuffer): Opened {
  const bad = () => new Error('Ce fichier n’est pas un projet Gwerr, ou il est abîmé.')
  const bytes = new Uint8Array(buffer)
  const v = new DataView(buffer)
  const text = new TextDecoder()
  let end = buffer.byteLength - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x0605_4b50) end--
  if (end < 0) throw bad()
  try {
    const entries = new Map<string, { data: Bytes; crc: number }>()
    let i = v.getUint32(end + 16, true)
    for (let k = v.getUint16(end + 10, true); k > 0; k--) {
      const [crc, size, real] = [16, 20, 24].map((o) => v.getUint32(i + o, true))
      const [n, extra, note] = [28, 30, 32].map((o) => v.getUint16(i + o, true))
      const at = v.getUint32(i + 42, true)
      if (v.getUint32(i, true) !== 0x0201_4b50 || v.getUint16(i + 10, true) !== 0 || size !== real || v.getUint32(at, true) !== 0x0403_4b50) throw bad()
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true)
      const data = bytes.slice(from, from + size)
      if (data.length !== size || crc32(data) !== crc) throw bad()
      entries.set(text.decode(bytes.subarray(i + 46, i + 46 + n)), { data, crc })
      i += 46 + n + extra + note
    }
    const project = entries.get(PROJECT)
    if (!project) throw bad()
    const sounds = [...entries].filter(([name]) => name.startsWith('sons/')).map(([name, e]) => ({ name, ...e }))
    if (sounds.some((s) => !sound(s.name))) throw bad()
    const from = Number(text.decode(entries.get(PREVIEW_FROM)?.data ?? new Uint8Array()))
    return { content: text.decode(project.data), preview: entries.get(PREVIEW)?.data ?? null, from: Number.isFinite(from) ? from : 0, sounds }
  } catch {
    throw bad()
  }
}
/** Une prise du micro, en WAV 32 bits flottants : gardée comme n'importe quel fichier. */
export function floatWav(rate: number, left: Float32Array, right: Float32Array): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(44 + left.length * 8))
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF'); word(8, 'WAVEfmt '); word(36, 'data')
  v.setUint32(4, v.byteLength - 8, true); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 2, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 8, true); v.setUint16(32, 8, true); v.setUint16(34, 32, true); v.setUint32(40, left.length * 8, true)
  for (let i = 0; i < left.length; i++) { v.setFloat32(44 + i * 8, left[i], true); v.setFloat32(48 + i * 8, right[i], true) }
  return v.buffer
}
