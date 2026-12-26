Grille de clips lancés en rythme. Un clip attend le prochain temps fort avant de partir.

```html
<fru-clip-launcher></fru-clip-launcher>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `tracks` | string[] | `["Beat","Basse","Nappes","Voix"]` |
| `scenes` | string[] | `["Intro","Couplet","Refrain","Fin"]` |
| `bpm` | number | `124` |
| `cells` | any[] | exemple intégré |

Événements : `queue`, `launch`. Les valeurs sont dans `event.detail`.
