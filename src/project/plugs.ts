/** Les emplacements de plugins d'un projet, sans rien savoir de leur ouverture (voir plugins.ts). */
import { uid, type Plug, type Project, type Track } from './types'

export function plugsOf(p: Project): Plug[] {
  const own = p.tracks.flatMap((t) => [...(t.instrument.kind === 'plugin' ? [t.instrument.plugin] : []), ...(t.effects ?? [])])
  return [...own, ...(p.buses ?? []).flatMap((b) => b.effects ?? [])]
}

/** Récrit chaque emplacement ; un projet sans plugin est rendu tel quel. */
function mapPlugs(p: Project, f: (x: Plug) => Plug): Project {
  if (!plugsOf(p).length) return p
  const tracks = p.tracks.map((t) => ({ ...t, ...(t.instrument.kind === 'plugin' ? { instrument: { kind: 'plugin' as const, plugin: f(t.instrument.plugin) } } : {}), ...(t.effects ? { effects: t.effects.map(f) } : {}) }))
  return { ...p, tracks, ...(p.buses ? { buses: p.buses.map((b) => (b.effects ? { ...b, effects: b.effects.map(f) } : b)) } : {}) }
}

/**
 * Les derniers réglages connus de chaque plugin ouvert. Ils vivent hors du projet : un plugin a sa propre idée de ce qui
 * se défait, et l'historique n'a pas à garder des mégaoctets à chaque pas.
 */
export const states = new Map<string, string>()
/** Le projet complet, à écrire dans un fichier ou dans la session. */
export const withStates = (p: Project) => mapPlugs(p, ({ copy: _, ...x }) => ({ ...x, state: states.get(x.id) ?? x.state }))
/** Le projet allégé, pour le moteur : il n'a que faire des réglages. */
export const bare = (p: Project) => mapPlugs(p, ({ id, on, class: kind, name, vendor }) => ({ id, on, class: kind, name, vendor }))

const twin = (x: Plug): Plug => ({ ...x, id: uid() + uid(), copy: x.id, state: states.get(x.id) ?? x.state })
/** Une piste copiée a ses propres plugins, réglés comme ceux d'origine. */
export const freshPlugs = (t: Track): Partial<Track> => ({
  ...(t.instrument.kind === 'plugin' ? { instrument: { kind: 'plugin', plugin: twin(t.instrument.plugin) } } : {}),
  ...(t.effects ? { effects: t.effects.map(twin) } : {}),
})
