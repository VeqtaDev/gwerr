Fondu entre deux sources, de −1 à 1.

```html
<fru-crossfader style="max-width:420px"></fru-crossfader>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | number | `0` |
| `min` | number | `-1` |
| `max` | number | `1` |
| `step` | number | `0` |
| `a` | string | `"A"` |
| `b` | string | `"B"` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
