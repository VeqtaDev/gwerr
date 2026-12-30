import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { set, useStore } from '@/project/store'
import { combo } from '@/lib/mac'

const GROUPS: [string, [string, string][]][] = [
  ['Lecture', [
    ['Espace', 'Lire, mettre en pause'], ['Début', 'Revenir au début'], ['← →', 'Reculer, avancer d’une mesure'], ['L', 'N’écouter que le clip ouvert'], ['R', 'Enregistrer une prise'],
    ['Alt T', 'Poser ou renommer un repère'], ['Alt ← →', 'Repère précédent, suivant'], ['C', 'Boucle'], ['K', 'Métronome'], ['T', 'Taper le tempo (3 coups ou plus)'], ['Ctrl H', 'Tout taire'],
  ]],
  ['Clavier-piano', [
    ['Ctrl T', 'Jouer avec le clavier de l’ordinateur'], ['W à M, A à P', 'Deux octaves, les noires au-dessus'], ['Ctrl Page ↑ ↓', 'Changer d’octave'], ['Maj', 'Jouer plus fort'],
  ]],
  ['Clips', [
    ['Ctrl C, X, V', 'Copier, couper, coller à la tête de lecture'], ['Ctrl B ou Ctrl D', 'Dupliquer à la suite'], ['Ctrl A', 'Tout choisir'], ['Ctrl E', 'Couper à la tête de lecture'], ['Alt M', 'Rendre muet'],
    ['Maj + glisser', 'Glisser une copie'], ['Glisser dans le vide', 'Choisir au rectangle'], ['Clic droit', 'Ouvrir son menu'], ['Clic droit + glisser', 'Gommer'], ['Alt + glisser', 'Ignorer la grille'], ['Ctrl + bord droit', 'Étirer un son'],
  ]],
  ['Notes', [
    ['Ctrl Q', 'Caler sur la grille'], ['Ctrl L', 'Lier jusqu’à la note suivante'], ['Ctrl G', 'Réunir'], ['Ctrl U', 'Trancher à la grille'], ['Alt R', 'Varier la force'], ['Alt A', 'Arpéger les accords'], ['Alt S', 'Gratter les accords'], ['Alt G', 'Faire glisser la note tenue'], ['Ctrl ↑ ↓', 'Monter, descendre d’une octave'],
    ['Ctrl Maj ← →', 'Décaler en tournant'], ['Maj + glisser', 'Glisser une copie'], ['Ctrl + glisser', 'Choisir au rectangle'], ['Alt + glisser', 'Régler la force'], ['Clic droit', 'Effacer ; à côté, ouvrir le menu'], ['Alt V', 'Notes des autres pistes'],
  ]],
  ['Courbes', [
    ['A', 'Afficher les courbes, revenir aux clips'], ['Clic', 'Poser un point'], ['Glisser', 'Déplacer un point'], ['Maj + glisser', 'Garder sa position'], ['Alt + glisser', 'Ignorer la grille'], ['Clic droit', 'Enlever un point ; à côté, ouvrir le menu'],
  ]],
  ['Pistes', [
    ['↑ ↓', 'Changer de piste'], ['Alt ↑ ↓', 'Déplacer la piste'], ['Alt C', 'Dupliquer la piste'], ['M, S', 'Muet, solo'], ['1 à 9', 'Muet sur les pistes 1 à 9'], ['Ctrl 1 à 9', 'Solo sur les pistes 1 à 9'],
  ]],
  ['Affichage', [
    ['Z', 'Voir tout le morceau'], ['Page ↑ ↓', 'Grossir, réduire'], ['Ctrl + molette', 'Grossir sous le pointeur'], ['Clic molette', 'Glisser la vue'], ['Y ou F8', 'Bibliothèque'], ['I', 'Inspecteur'], ['E ou F7', 'Éditeur'], ['X ou F9', 'Mixage'],
  ]],
  ['Projet', [
    ['Ctrl S', 'Enregistrer'], ['Ctrl Maj S', 'Enregistrer sous'], ['Ctrl O, Ctrl N', 'Ouvrir, nouveau'], ['Ctrl I', 'Importer de l’audio'], ['Ctrl R', 'Exporter en WAV'], ['F2', 'Renommer le projet'], ['Ctrl Z, Ctrl Y', 'Annuler, rétablir'], ['F1', 'Cette aide'],
  ]],
]

export function Shortcuts() {
  const open = useStore((s) => s.help)
  return (
    <GlassDialog open={open} onOpenChange={(help: boolean) => set({ help })}>
      <GlassDialogContent className="!w-[min(880px,calc(100vw-48px))] !max-w-none">
        <GlassDialogTitle>Raccourcis clavier</GlassDialogTitle>
        <GlassDialogDescription>Les gestes courants de FL Studio y sont.</GlassDialogDescription>
        <div className="scroll max-h-[min(560px,62vh)] overflow-y-auto rounded-lg pr-2 outline-none">
          <div className="columns-2 gap-8">
          {GROUPS.map(([title, rows]) => (
            <section key={title} className="mb-5 break-inside-avoid">
              <h3 className="mb-1.5 text-[13px] font-semibold">{title}</h3>
              <dl>
                {rows.map(([keys, what]) => (
                  <div key={keys + what} className="flex items-baseline justify-between gap-4 py-[3px] text-[13px]">
                    <dt className="order-2 shrink-0 font-medium tabular-nums">{combo(keys)}</dt>
                    <dd className="opacity-70">{what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          </div>
        </div>
        <GlassDialogFooter><GlassDialogClose variant="solid">OK</GlassDialogClose></GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
