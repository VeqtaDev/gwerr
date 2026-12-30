import { expect, test, vi } from 'vitest'

const on = async (platform: string, language = 'fr-FR') => {
  vi.resetModules()
  vi.stubGlobal('navigator', { platform, language })
  return import('./mac')
}
const key = (k: string, x: Partial<KeyboardEvent> = {}) => ({ key: k, code: '', ctrlKey: false, metaKey: false, altKey: false, ...x }) as KeyboardEvent

test('sous Windows, rien ne change', async () => {
  const m = await on('Win32')
  expect(m.combo('Ctrl Maj S')).toBe('Ctrl Maj S')
  expect(m.ctrl(key('s', { metaKey: true }))).toBe(false)
  expect(m.system(key('q', { metaKey: true }))).toBe(false)
})
test('sur un Mac, Commande sert de Ctrl et le système garde les siennes', async () => {
  const m = await on('MacIntel')
  expect(['Ctrl Maj S', 'Ctrl C, X, V', 'Annuler (Ctrl Z)', 'Ctrl Q', 'Ctrl + molette', 'Alt C'].map(m.combo)).toEqual(['⇧⌘S', '⌘C, X, V', 'Annuler (⌘Z)', '⌃Q', '⌘ + molette', '⌥C'])
  expect(m.ctrl(key('s', { metaKey: true }))).toBe(true)
  expect(m.system(key('q', { metaKey: true }))).toBe(true)
  expect(m.system(key('q', { ctrlKey: true }))).toBe(false)
})
test('Option écrit un autre signe : la lettre se lit à sa place', async () => {
  const alt = (code: string, k: string) => key(k, { altKey: true, code })
  const fr = await on('MacIntel')
  expect([alt('KeyC', '©'), alt('KeyQ', 'æ'), alt('Semicolon', 'µ')].map(fr.letter)).toEqual(['c', 'a', 'm'])
  const us = await on('MacIntel', 'en-US')
  expect(us.letter(alt('KeyA', 'å'))).toBe('a')
})
