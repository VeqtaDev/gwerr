Découpe un échantillon et règle ses fondus.

```html
<fru-sample-editor></fru-sample-editor>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `name` | string | `"Vinyle_craquant.wav"` |
| `seconds` | number | `3.2` |
| `start` | number | `0.06` |
| `end` | number | `0.82` |
| `fade-in` | number | `0.05` |
| `fade-out` | number | `0.18` |
| `playing` | boolean | `false` |
| `seed` | number | `4` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
