Potentiomètre rotatif, réglé en glissant verticalement. Maj affine, la molette et les flèches marchent aussi, un double clic revient à `reset`. `mod` montre une modulation sans changer la valeur.

```html
<fru-knob value="68" label="Volume" unit="%"></fru-knob>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | number | `50` |
| `min` | number | `0` |
| `max` | number | `100` |
| `step` | number | `0` |
| `reset` | number | `null` |
| `label` | string | `"Volume"` |
| `unit` | string | `""` |
| `decimals` | number | `-1` |
| `bipolar` | boolean | `false` |
| `size` | number | `64` |
| `mod` | number | `0` |
| `color` | string | `"accent-500"` |
| `disabled` | boolean | `false` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
