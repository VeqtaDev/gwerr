Enveloppe attaque, déclin, maintien, relâche. Les temps sont en secondes ; `trigger()` montre le trajet.

```html
<fru-envelope></fru-envelope>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `attack` | number | `0.12` |
| `decay` | number | `0.3` |
| `sustain` | number | `0.6` |
| `release` | number | `0.5` |
| `max` | number | `2` |

Événements : `input`. Les valeurs sont dans `event.detail`.
