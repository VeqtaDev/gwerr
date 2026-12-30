/** Les soundfonts : celle que Gwerr apporte, celles que l'utilisateur y a rangées, et celles qu'un projet apporte. */
import { create } from 'zustand'
import { choose, engine, fileName, native } from '@/lib/engine'
import { done, fail } from '@/lib/say'
import { OPEN, presetById, PRESETS, type Preset } from './presets'
import { get, resend } from './store'
import { task } from './tasks'
import { HOUSE, type Instrument, type Project } from './types'

export type Font = { /** Son fichier. */ id: string; name: string; presets: { bank: number; program: number; name: string }[]; /** Livrée avec Gwerr : elle ne se retire pas. */ shipped?: boolean }
/** `mine` : elle est dans la bibliothèque, pas seulement dans le projet ouvert. */
export const useFonts = create<{ fonts: Record<string, Font & { mine: boolean }> }>(() => ({ fonts: {} }))
export const fonts = () => useFonts.getState().fonts
export const hold = (font: Font, mine: boolean) => useFonts.setState((s) => ({ fonts: { ...s.fonts, [font.id]: { ...font, mine: mine || !!s.fonts[font.id]?.mine } } }))

export const EXTENSIONS = ['sf2']
export const isFont = (path: string) => /\.sf2$/i.test(path)

export async function listFonts() {
  const list = await engine.fonts.list().catch((e) => { fail('Tes soundfonts ne se lisent pas', e); return [] })
  for (const f of list) hold(f, true)
}
/** Les soundfonts que les pistes jouent. */
export const fontsOf = (p: Project) => [...new Set(p.tracks.flatMap((t) => (t.instrument.kind === 'sampler' && t.instrument.font !== HOUSE ? [t.instrument.font] : [])))]

/** `read` : une par soundfont, chacune rend sa fiche. */
export async function addFonts(read: (() => Promise<Font>)[]) {
  const made: Font[] = []
  try {
    await task(read.length > 1 ? 'Ajout des soundfonts' : 'Ajout de la soundfont', async () => {
      for (const r of read) {
        const f = await r()
        hold(f, true)
        made.push(f)
      }
    })
  } catch (e) {
    fail('Cette soundfont n’a pas pu être ajoutée', e, { label: 'En choisir une autre', run: importFont })
  }
  if (!made.length) return
  const n = made.reduce((n, f) => n + f.presets.length, 0)
  done(made.length > 1 ? `${made.length} soundfonts ajoutées` : `« ${made[0].name} » ajoutée`, { description: `${n} instrument${n > 1 ? 's' : ''} dans la bibliothèque. Clique dessus pour les écouter.` })
  resend()
  shown.forEach((f) => f(made[0].id))
}
/** Prévient la bibliothèque : elle ouvre celle qui arrive. */
const shown = new Set<(id: string) => void>()
export const onFontAdded = (f: (id: string) => void) => { shown.add(f); return () => void shown.delete(f) }

export async function importFont() {
  try {
    const paths = await choose([{ name: 'Soundfont', extensions: EXTENSIONS }])
    if (paths.length) await addFonts(paths.map((p) => () => engine.fonts.import(p)))
  } catch (e) {
    fail('Cette soundfont n’a pas pu être ajoutée', e)
  }
}
export const keepFonts = (files: File[], inPage: (f: File[]) => string[]) =>
  addFonts(native ? files.map((f) => async () => engine.fonts.keep(f.name, new Uint8Array(await f.arrayBuffer()))) : inPage(files).map((p) => () => engine.fonts.import(p)))

/** Combien de pistes la jouent. */
export const usersOf = (id: string) => get().project.tracks.filter((t) => t.instrument.kind === 'sampler' && t.instrument.font === id)
export async function dropFont(id: string) {
  const name = fonts()[id]?.name ?? fileName(id)
  try {
    await engine.fonts.drop(id)
    useFonts.setState((s) => ({ fonts: Object.fromEntries(Object.entries(s.fonts).filter(([k]) => k !== id)) }))
    resend()
    done(`« ${name} » retirée de la bibliothèque`)
  } catch (e) {
    fail('Cette soundfont n’a pas pu être retirée', e)
  }
}

/* ---------- Un nom et une place pour chaque instrument ---------- */

export const fontKey = (font: string, bank: number, program: number) => `${font}#${bank}/${program}`
export const fontPresets = (f: Font): Preset[] =>
  f.presets.map((x) => ({ id: fontKey(f.id, x.bank, x.program), name: x.name || `Instrument ${x.program + 1}`, color: x.bank === 128 ? 'orange' : 'blue', group: 'font', instrument: { kind: 'sampler', font: f.id, bank: x.bank, program: x.program, params: { ...OPEN } }, mix: { reverb: 0.1 } }))

/** L'instrument de la bibliothèque dont celui-ci vient ; rien pour un son d'avant, ou une soundfont perdue. */
export function originOf(i: Instrument): Preset | undefined {
  if (i.kind === 'sampler' && i.font !== HOUSE) {
    const f = fonts()[i.font]
    return f && fontPresets(f).find((p) => p.id === fontKey(i.font, i.bank, i.program))
  }
  return 'preset' in i && i.preset ? presetById(i.preset) : undefined
}
export const nameOf = (i: Instrument) =>
  originOf(i)?.name ?? (i.kind === 'sampler' ? (i.font === HOUSE ? 'Instrument de Gwerr' : 'Instrument introuvable') : i.kind === 'fm' ? 'Synthé FM' : i.kind === 'drums' ? 'Batterie' : 'Synthé')
/** Ceux parmi lesquels on passe d'un cran : sa famille, ou sa soundfont entière si un projet n'en a apporté qu'un morceau. */
export function neighbours(i: Instrument): Preset[] {
  if (i.kind === 'sampler' && i.font !== HOUSE) {
    const f = fonts()[i.font]
    if (!f) return []
    return fontPresets(f.mine ? f : (Object.values(fonts()).find((x) => x.mine && x.name === f.name) ?? f))
  }
  const from = originOf(i)
  return PRESETS.filter((p) => p.group === (from?.group ?? (i.kind === 'drums' ? 'drums' : 'keys')))
}
export const presetOf = (key: string): Preset | undefined => presetById(key) ?? (key.includes('#') ? Object.values(fonts()).filter((f) => key.startsWith(`${f.id}#`)).flatMap(fontPresets).find((p) => p.id === key) : undefined)
