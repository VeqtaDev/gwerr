Annonce qu’un contact se connecte ou change d’état. `Fruti.presence({ name, status, color, text, run })` la fait monter en bas à droite, avec un petit carillon.

```html
<fru-presence color="1"></fru-presence>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `name` | string | `"Lou Marin"` |
| `status` | string | `"on"` |
| `text` | string | `""` |
| `color` | number | `0` |
| `gear` | string | `"none"` |
| `picture` | string | `"perso"` |
| `mood` | string | `"wave"` |

Événements : `close`, `open`. Les valeurs sont dans `event.detail`.
