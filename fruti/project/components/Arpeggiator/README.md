Transforme un accord en suite de notes. Donne l’accord dans `chord`, en numéros MIDI.

```html
<fru-arpeggiator></fru-arpeggiator>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `mode` | number | `0` |
| `rate` | number | `1` |
| `octaves` | number | `2` |
| `on` | boolean | `false` |
| `chord` | number[] | `[57,60,64]` |

Événements : `change`. Les valeurs sont dans `event.detail`.
