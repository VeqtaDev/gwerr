import { expect, it } from 'vitest'
import { crc32, floatWav, readPackage, writePackage } from './package'

const bytes = (...n: number[]) => new Uint8Array(n)

it('rend ce qu’on y a mis, sons et extrait compris', async () => {
  const blob = writePackage('{"a":"é"}', { wav: bytes(1, 2, 3).buffer, from: 12.5 }, [['sons/01 Kick été.wav', bytes(9, 8, 7)]])
  const p = readPackage(await blob.arrayBuffer())
  expect(p.content).toBe('{"a":"é"}')
  expect([...p.preview!]).toEqual([1, 2, 3])
  expect(p.from).toBe(12.5)
  expect(p.sounds.map((s) => [s.name, ...s.data])).toEqual([['sons/01 Kick été.wav', 9, 8, 7]])
})
it('refuse un fichier abîmé, tronqué ou étranger', async () => {
  const whole = new Uint8Array(await writePackage('{"nom":"x"}', null, [['sons/a.wav', bytes(1, 2, 3, 4)]]).arrayBuffer())
  const hurt = whole.slice()
  hurt[45] ^= 1
  for (const b of [hurt, whole.slice(0, 60), bytes(1, 2, 3), new Uint8Array(500)]) expect(() => readPackage(b.slice().buffer)).toThrow(/abîmé/)
})
it('n’écrit pas un son qui sortirait de son dossier', () => {
  expect(() => writePackage('{}', null, [['../x.wav', bytes(1)]])).toThrow()
})
it('calcule le contrôle standard', () => expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926))
it('garde une prise en WAV flottant', () => {
  const v = new DataView(floatWav(48_000, Float32Array.of(0.5), Float32Array.of(-1.5)))
  expect([v.byteLength, v.getUint16(20, true), v.getFloat32(44, true), v.getFloat32(48, true)]).toEqual([52, 3, 0.5, -1.5])
})
