/** L'utilisateur a renoncé : ce n'est pas une erreur, on n'en parle pas. */
export class Cancelled extends Error {
  constructor() { super('annulé') }
}
export const cancelled = (e: unknown) => e instanceof Cancelled || (e instanceof DOMException && e.name === 'AbortError') || message(e) === 'annulé'

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Ce que Windows et le navigateur disent en jargon, et ce qu'on peut y faire. */
const PLAIN: [RegExp, string][] = [
  [/os error (112|39|28)\b|No space left|QuotaExceeded|quota/i, 'Il n’y a plus de place sur le disque. Libère de l’espace, puis recommence.'],
  [/os error (5|19|13|1)\b|NotAllowed|NoModificationAllowed/i, 'Gwerr n’a pas le droit d’écrire ou de lire à cet endroit. Choisis un autre dossier, comme Documents.'],
  [/os error (32|33)\b|NoModification|InvalidState/i, 'Un autre logiciel utilise ce fichier. Ferme-le, puis recommence.'],
  [/os error (2|3)\b|NotFoundError|could not be found/i, 'Le fichier n’est plus là : il a été déplacé, renommé ou supprimé.'],
  [/os error (21|15|53|55|1167)\b/i, 'Le disque ne répond plus. Rebranche-le, puis recommence.'],
  [/os error (206|123)\b/i, 'Ce nom de fichier est trop long ou contient un caractère interdit.'],
  [/Failed to fetch|NetworkError|Load failed|ERR_(INTERNET|NETWORK)|fetch failed/i, 'Pas de connexion. Vérifie Internet, puis recommence.'],
  [/timeout|timed out/i, 'La réponse met trop de temps à arriver. Recommence dans un instant.'],
  [/out of memory|Array buffer allocation|memory access/i, 'Il n’y a plus assez de mémoire. Ferme d’autres logiciels, puis recommence.'],
]
/** Une phrase qu'on comprend, avec une issue. Nos propres messages passent tels quels. */
export function explain(e: unknown): string {
  const raw = e instanceof DOMException ? `${e.name} ${e.message}` : message(e)
  return PLAIN.find(([seen]) => seen.test(raw))?.[1] ?? (/^[A-ZÀ-Ý«].*[.!?)]$/su.test(raw) && !/\b(undefined|null|is not|cannot|unexpected)\b/i.test(raw) ? raw : 'Quelque chose d’inattendu s’est produit. Recommence, et si ça continue, redémarre Gwerr.')
}
