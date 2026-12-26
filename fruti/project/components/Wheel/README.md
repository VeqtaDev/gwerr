Molette de hauteur ou de modulation. `spring` la ramène au centre quand on la lâche.

```html
<fru-wheel></fru-wheel>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | number | `0` |
| `spring` | boolean | `true` |
| `label` | string | `"Pitch"` |
| `min` | number | `-1` |
| `max` | number | `1` |
| `step` | number | `0` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
