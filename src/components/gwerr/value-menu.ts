/** Le clic droit sur un bouton ou un fader : la valeur de départ, une valeur précise, ou sa courbe. */
import { tell } from '@/lib/say'
import { openMenu, write } from './ContextMenu'
import { fromTravel, type Range } from './scrub'

/** Le nombre qu'on lit dans une valeur affichée : « 1,2 kHz » vaut 1200, « 30 G » vaut −30, « Centre » vaut 0. */
export function readValue(text: string): number {
  const s = text.replace(/[\s\u202f\u00a0]/g, '').replace(',', '.').replace('−', '-')
  if (/^centre$/i.test(s)) return 0
  if (/^-?∞/.test(s)) return -Infinity
  const n = Number.parseFloat(s.replace(/^\D*?(?=[-+]?\d)/, ''))
  return n * (/\dk/i.test(s) ? 1000 : /\dms/i.test(s) ? 0.001 : 1) * (/\dg$|^g/i.test(s) ? -1 : 1)
}
/** La valeur dont l'affichage tombe au plus près de ce qu'on a tapé. `null` : ce n'est pas un nombre. */
export function valueFor(typed: string, format: (v: number) => string, range: Range): number | null {
  const goal = readValue(typed)
  if (Number.isNaN(goal)) return null
  if (goal === -Infinity) return range.min
  // Un affichage arrondi couvre toute une plage de valeurs : on prend son milieu.
  let best = { from: 0, to: 0, off: Infinity }
  for (let i = 0; i <= 4000; i++) {
    const off = Math.abs(readValue(format(fromTravel(i / 4000, range))) - goal)
    if (off < best.off) best = { from: i, to: i, off }
    else if (off === best.off && best.to === i - 1) best.to = i
  }
  return fromTravel((best.from + best.to) / 8000, range)
}

type Value = { label: string; value: number; format: (v: number) => string; range: Range; reset?: number; onChange: (v: number) => void; /** Montre la courbe de ce réglage. */ onCurve?: () => void }
export const valueMenu = (e: Parameters<typeof openMenu>[0], { label, value, format, range, reset, onChange, onCurve }: Value) =>
  openMenu(e, [
    { label: 'Saisir une valeur…', run: async () => {
      const typed = await write({ title: label, value: format(value), label, ok: 'OK' })
      if (typed === null) return
      const v = valueFor(typed, format, range)
      if (v === null) tell('Il faut un nombre', `Par exemple : ${format(value)}`)
      else onChange(v)
    } },
    reset !== undefined && { label: `Remettre à ${format(reset)}`, off: Math.abs(value - reset) < 1e-6, run: () => onChange(reset) },
    !!onCurve && '-',
    !!onCurve && { label: 'Dessiner sa courbe', run: onCurve },
  ])
