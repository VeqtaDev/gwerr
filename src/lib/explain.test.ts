import { expect, it } from 'vitest'
import { cancelled, Cancelled, explain } from './explain'

it('traduit le jargon et laisse passer nos phrases', () => {
  expect(explain('Impossible d’écrire : Accès refusé. (os error 5)')).toMatch(/droit d’écrire/)
  expect(explain('x (os error 32)')).toMatch(/autre logiciel/)
  expect(explain('x (os error 2)')).toMatch(/n’est plus là/)
  expect(explain(new TypeError('Failed to fetch'))).toMatch(/connexion/)
  expect(explain(new DOMException('', 'QuotaExceededError'))).toMatch(/place/)
  expect(explain(new TypeError("Cannot read properties of undefined (reading 'x')."))).toMatch(/inattendu/)
  expect(explain('« Voix » n’est pas branché.')).toBe('« Voix » n’est pas branché.')
})
it('un renoncement n’est pas une erreur', () => expect([cancelled(new Cancelled()), cancelled('annulé'), cancelled(new Error('zut'))]).toEqual([true, true, false]))
