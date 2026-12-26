Banque de motifs. `queued` clignote jusqu’au prochain départ.

```html
<fru-pattern-bank queued="4"></fru-pattern-bank>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `count` | number | `16` |
| `value` | number | `0` |
| `queued` | number | `-1` |
| `filled` | number[] | `[0,1,2,4,5,8]` |

Événements : `change`. Les valeurs sont dans `event.detail`.
