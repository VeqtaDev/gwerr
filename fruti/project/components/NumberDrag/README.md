Nombre qu’on glisse, qu’on incrémente ou qu’on tape après un double clic.

```html
<fru-number-drag></fru-number-drag>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | number | `124` |
| `min` | number | `40` |
| `max` | number | `240` |
| `step` | number | `1` |
| `label` | string | `"Tempo"` |
| `unit` | string | `"BPM"` |
| `decimals` | number | `0` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
