Écran de position, tempo, mesure et tonalité. Un clic bascule entre mesures et temps.

```html
<fru-lcd playing></fru-lcd>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `beats` | number | `44.5` |
| `bpm` | number | `124` |
| `signature` | number | `4` |
| `mode` | string | `"bars"` |
| `playing` | boolean | `false` |
| `key` | string | `"La mineur"` |

Événements : `change`. Les valeurs sont dans `event.detail`.
