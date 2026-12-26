Curseur de volume vertical gradué en décibels. Double clic : retour à 0 dB.

```html
<fru-fader value="-6"></fru-fader>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | number | `0` |
| `min` | number | `-60` |
| `max` | number | `6` |
| `step` | number | `0` |
| `label` | string | `"Niveau"` |
| `scale` | boolean | `true` |
| `height` | number | `180` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
