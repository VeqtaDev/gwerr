Tranche de console : effets, panoramique, volume, niveau, muet, solo, armer.

```html
<fru-channel-strip demo></fru-channel-strip>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `name` | string | `"Batterie"` |
| `color` | number | `0` |
| `icon` | string | `"drum"` |
| `volume` | number | `-4` |
| `pan` | number | `0` |
| `mute` | boolean | `false` |
| `solo` | boolean | `false` |
| `armed` | boolean | `false` |
| `demo` | boolean | `false` |
| `master` | boolean | `false` |
| `inserts` | string[] | `["EQ","Comp"]` |
| `height` | number | `170` |

Événements : `addinsert`, `input`, `change`. Les valeurs sont dans `event.detail`.
