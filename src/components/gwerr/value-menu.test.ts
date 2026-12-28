import { expect, test } from 'vitest'
import { formatDb, formatHz, formatPan, formatPercent, formatTime, travelToGain } from '@/project/types'
import { readValue, valueFor } from './value-menu'

test('lit les valeurs comme elles sont écrites', () => {
  expect([formatHz(1200), '−6,0 dB', formatPan(-0.3), formatPan(0.3), formatPan(0), formatTime(0.25), '−∞ dB', '40 %'].map(readValue)).toEqual([1200, -6, -30, 30, 0, 0.25, -Infinity, 40])
  expect(readValue('bof')).toBeNaN()
})
test('retrouve le réglage derrière une valeur tapée', () => {
  expect(valueFor('50', formatPercent, { min: 0, max: 1 })).toBeCloseTo(0.5, 2)
  expect(valueFor('2 kHz', formatHz, { min: 40, max: 18_000, curve: 'log' })).toBeCloseTo(2000, -2)
  expect(valueFor('800', formatHz, { min: 40, max: 18_000, curve: 'log' })).toBeCloseTo(800, -1)
  expect(valueFor('25 G', formatPan, { min: -1, max: 1 })).toBeCloseTo(-0.25, 2)
  expect(formatDb(travelToGain(valueFor('-6', (t) => formatDb(travelToGain(t)), { min: 0, max: 1 })!))).toBe('−6,0 dB')
  expect(valueFor('abc', formatPercent, { min: 0, max: 1 })).toBeNull()
})
