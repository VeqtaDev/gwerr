Une bibliothèque d'éléments HTML animés dans l'esprit des interfaces de 2004 à 2013 : verre, eau, reflets, nature et optimisme. Elle couvre une application complète et va loin dans les outils audio. Les composants sont les mêmes dans les sept styles ; seuls les tokens changent.

## Mise en route

Charge `tokens.css`, `bundle.css` et `bundle.js`, choisis un style sur la page, puis écris les éléments.

```html
<html data-theme="aero">
<div class="fru-stage">
  <fru-knob value="68" label="Volume" unit="%"></fru-knob>
</div>
```

- L'interface vit dans un élément `.fru-stage`, qui pose le décor du style (une image calculée, embarquée dans `bundle.css`) et les règles de base. Mets `background:none` si tu fournis ton propre fond, et `fru-wallpaper` derrière l'interface pour la version animée.
- Les attributs s'écrivent en kebab-case, les listes en JSON. En JavaScript, écris directement la propriété : `knob.value = 40`.
- `input` part pendant le geste, `change` à la fin. Les valeurs sont dans `event.detail`.
- L'attribut `demo` simule un signal pour les maquettes. En production, retire-le et alimente la propriété ou la fonction `source`.
- Un son n'est joué que par les composants jouables (pads, claviers, séquenceurs) et la messagerie (wizz, carillon de présence), après un geste, avec `Fruti.audio`.

## Les sept styles

| `data-theme` | Quand le prendre |
|---|---|
| `aero` | Par défaut. Ciel, collines, herbe mouillée, verre clair et boutons bleus. |
| `aurora` | La nuit de `aero` : lac, aurore boréale, verre bleu profond. |
| `noir` | Aero Noir : verre fumé et cyan, pour les longues sessions. |
| `eco` | Feuilles en gros plan et contre-jour, dominante verte. |
| `aqua` | Sous la surface de l'eau, reflets les plus forts, coins les plus ronds. |
| `metro` | À plat, sans reflet ni ombre, rubans de couleurs vives. |
| `zen` | Technozen : blanc, gris bleuté, angles sages. |

Un seul style par écran. Ne mélange pas leurs couleurs à la main.

## Persos et messagerie

- Les persos (`fru-buddy`) représentent toujours quelqu'un ou un moment d'attente. Un perso animé par zone suffit ; dans une liste, mets `still`.
- La présence se lit à la couleur **et** au symbole : coche en ligne, barre occupé, horloge absent, croix hors ligne.
- Le wizz et les clins d'œil interrompent : jamais déclenchés par l'application elle-même, et pas plus d'un par seconde.
- Persos, cadres et émoticônes sont des dessins originaux de Fruti. N'y mêle pas les logos ou les images d'une messagerie existante.

## Matières

- **Verre** (`glass-hi`, `glass-lo`, `glass-line`, `glass-edge`, `streak-hi`) : panneaux et barres posés sur le décor. Il floute et sature ce qu'il y a derrière, avec un filet clair dedans et un trait sombre dehors. Il n'existe que sur un décor : sur un fond uni, prends `surface`. Un verre posé sur un verre ne refloute pas.
- **Verre liquide** : le bord des panneaux, boutons et curseurs dévie le décor comme une lentille, avec un liseré irisé qui suit le pointeur. C'est automatique dès qu'un élément porte `.glass` ou est un bouton. Il faut un moteur Chromium (Chrome, Edge, Tauri sous Windows) ; ailleurs le verre est simplement dépoli.
- **Coût du verre** : un panneau posé sur un autre panneau ne refloute pas le décor. Si l'image ralentit, la réfraction se coupe seule, d'abord sur les panneaux, puis partout. `Fruti.liquid.quality(2)` la force, `quality(1)` garde les petites pièces, `quality(0)` ne laisse que le flou, `quality('auto')` revient au réglage normal.
- **Bonbon** (`gloss-hi`, `gloss-lo`, `candy-line` sur une couleur en 500) : ce qui s'actionne ou s'allume. Le corps est une version profonde de la couleur, calculée par le style ; la couleur vive éclaire le bas ; le reflet blanc casse net à 48 %. Pose la classe `candy` et la variable `--c`, le reste suit.
- **Plastique** (`plate-hi` à `plate-end`) : boutons neutres, avec la même cassure.
- **Dôme** (`cap-hi`, `cap-lo`, `chrome`, `tick`) : boutons rotatifs, billes de curseurs, têtes de faders.
- **Creux** (`well`, `well-deep`) : rails, cases vides, champs de réglage.
- **Écran** (`lcd`, `lcd-ink`, `lcd-dim`, `lcd-grid`) : courbes et chiffres. Sombre dans tous les styles.

## Couleurs

- `accent-500` agit et sélectionne, `go-500` joue ou réussit, `warn-500` attend ou isole, `stop-500` enregistre, sature ou supprime.
- La couleur 500 est une lumière : lueurs, vumètres, courbes. Le texte se pose sur le corps profond du bonbon, en `on-candy`, jamais sur le 500 nu.
- Un texte posé directement sur le décor garde le `halo` hérité de `.fru-stage`. Ne l'enlève pas.
- En texte ou en trait fin sur `surface` ou sur verre, prends la version 700.
- `track-1` à `track-8` identifient des pistes. Elles ne portent jamais un état.
- La couleur ne dit jamais tout : ajoute un mot, une icône ou une forme.

## Texte

Frutiger si elle est installée, sinon Segoe UI, sinon Open Sans. Fin en grand et franc en petit. `display` et `readout` en graisse 300, étiquettes en 600, rien sous 12px. Les chiffres qui bougent sont tabulaires. On tutoie, les boutons nomment l'action (« Enregistrer », pas « OK »), une erreur dit quoi corriger.

## Icônes

Une soixantaine de pictogrammes maison, dessinés sur une grille de 24 avec un trait de 2,3 et des bouts ronds. Appelle-les par leur nom, `icon="save"` sur un composant ou `Fruti.icon('save')` en JavaScript ; la liste est dans `Fruti.icons`. Elles prennent la couleur du texte. Une icône seule porte toujours un `label`. Pas d'emoji.

## Mouvement

- Départ vif, arrivée douce, 100 à 300 ms. Seules les pièces de verre qu'on pousse (curseurs, interrupteurs, segments) dépassent un peu leur cible, comme une goutte.
- Le survol s'allume tout de suite et s'éteint lentement, sur près d'une seconde.
- Les bulles récompensent une réussite. Pas plus d'un éclat par action.
- Avec les animations réduites, tout reste utilisable : décors et mesures se figent, les transitions disparaissent.

## À éviter

- Deux boutons `accent` dans la même zone.
- Un décor animé derrière du texte sans panneau de verre.
- Des dégradés inventés : passe par les tokens de matière.
- Un réglage accessible seulement à la souris.
