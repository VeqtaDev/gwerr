Curseur horizontal pour une valeur continue. `bipolar` remplit depuis le centre.

```html
<fru-slider value="62" label="Opacité" unit="%" style="max-width:280px"></fru-slider>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | number | `40` |
| `min` | number | `0` |
| `max` | number | `100` |
| `step` | number | `0` |
| `label` | string | `"Zoom"` |
| `unit` | string | `""` |
| `decimals` | number | `-1` |
| `bipolar` | boolean | `false` |
| `color` | string | `"accent-500"` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
