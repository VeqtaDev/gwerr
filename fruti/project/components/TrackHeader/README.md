En-tête de piste : nom modifiable, niveau, volume, muet, solo, armer.

```html
<fru-track-header demo selected style="max-width:360px"></fru-track-header>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `name` | string | `"Basse"` |
| `color` | number | `0` |
| `icon` | string | `"wave"` |
| `mute` | boolean | `false` |
| `solo` | boolean | `false` |
| `armed` | boolean | `false` |
| `volume` | number | `78` |
| `demo` | boolean | `false` |
| `selected` | boolean | `false` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
