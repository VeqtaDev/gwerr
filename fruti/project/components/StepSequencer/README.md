Grille de pas pour composer un rythme. Clique ou peins ; la valeur 0 à 1 de chaque pas est sa vélocité. Mets `playing` pour l’animer.

```html
<fru-step-sequencer></fru-step-sequencer>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `rows` | string[] | `["Kick","Snare","Charley","Clap"]` |
| `steps` | number | `16` |
| `bpm` | number | `124` |
| `playing` | boolean | `false` |
| `pattern` | any[] | exemple intégré |

Événements : `input`, `preview`, `change`, `trigger`. Les valeurs sont dans `event.detail`.
