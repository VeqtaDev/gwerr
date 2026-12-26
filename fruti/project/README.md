Une bibliothèque d'éléments HTML animés dans l'esprit des interfaces de 2004 à 2013 : verre, eau, reflets, nature et optimisme. Elle couvre une application complète et va loin dans les outils audio. Les composants sont les mêmes dans les sept styles ; seuls les tokens changent.

## Mise en route

Charge `tokens.css`, `bundle.css` et `bundle.js`, choisis un style sur la page, puis écris les éléments.

```html
<html data-theme="aero">
<div class="fru-stage">
  <fru-knob value="68" label="Volume" unit="%"></fru-knob>
</div>
```

- L'interface vit dans un élément `.fru-stage`, qui pose le ciel et les règles de base. Mets `background:none` si tu fournis ton propre décor.
- Les attributs s'écrivent en kebab-case, les listes en JSON. En JavaScript, écris directement la propriété : `knob.value = 40`.
- `input` part pendant le geste, `change` à la fin. Les valeurs sont dans `event.detail`.
- L'attribut `demo` simule un signal pour les maquettes. En production, retire-le et alimente la propriété ou la fonction `source`.
- Un son n'est joué que par les composants jouables (pads, claviers, séquenceurs), après un geste, avec `Fruti.audio`.

## Les sept styles

| `data-theme` | Quand le prendre |
|---|---|
| `aero` | Par défaut. Ciel, herbe, verre et bonbons bleus. |
| `aurora` | La nuit de `aero` : bleu profond et lueurs vertes. |
| `noir` | Aero Noir : verre fumé et cyan, pour les longues sessions. |
| `eco` | Feuilles et lumière de matin, dominante verte. |
| `aqua` | Lagon, reflets les plus forts, coins les plus ronds. |
| `metro` | À plat, sans reflet ni ombre, couleurs vives. |
| `zen` | Blanc, gris bleuté, angles sages. |

Un seul style par écran. Ne mélange pas leurs couleurs à la main.

## Matières

- **Verre** (`glass-hi`, `glass-lo`, `glass-line`) : panneaux et barres posés sur le décor. Jamais de verre sur du verre.
- **Bonbon** (`gloss-hi`, `gloss-lo`, `candy-glow`, `candy-edge` sur une couleur en 500) : ce qui s'actionne ou s'allume. La cassure du reflet est à 48 %.
- **Creux** (`well`, `well-deep`) : rails, cases vides, champs de réglage.
- **Écran** (`lcd`, `lcd-ink`, `lcd-dim`, `lcd-grid`) : courbes et chiffres. Sombre dans tous les styles.

## Couleurs

- `accent-500` agit et sélectionne, `go-500` joue ou réussit, `warn-500` attend ou isole, `stop-500` enregistre, sature ou supprime.
- Sur ces fonds et sur les pistes, le texte est toujours `on-candy`.
- En texte ou en trait fin sur `surface` ou sur verre, prends la version 700.
- `track-1` à `track-8` identifient des pistes. Elles ne portent jamais un état.
- La couleur ne dit jamais tout : ajoute un mot, une icône ou une forme.

## Texte

Open Sans, fin en grand et franc en petit. `display` et `readout` en graisse 300, étiquettes en 600, rien sous 12px. Les chiffres qui bougent sont tabulaires. On tutoie, les boutons nomment l'action (« Enregistrer », pas « OK »), une erreur dit quoi corriger.

## Icônes

Une soixantaine de pictogrammes maison, dessinés sur une grille de 24 avec un trait de 2 et des bouts ronds. Appelle-les par leur nom, `icon="save"` sur un composant ou `Fruti.icon('save')` en JavaScript ; la liste est dans `Fruti.icons`. Elles prennent la couleur du texte. Une icône seule porte toujours un `label`. Pas d'emoji.

## Mouvement

- Départ vif, arrivée douce, 100 à 300 ms. Pas de rebond.
- Le survol s'allume tout de suite et s'éteint lentement, sur près d'une seconde.
- Les bulles récompensent une réussite. Pas plus d'un éclat par action.
- Avec les animations réduites, tout reste utilisable : décors et mesures se figent, les transitions disparaissent.

## À éviter

- Deux boutons `accent` dans la même zone.
- Un décor animé derrière du texte sans panneau de verre.
- Des dégradés inventés : passe par les tokens de matière.
- Un réglage accessible seulement à la souris.
