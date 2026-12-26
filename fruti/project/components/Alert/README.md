Message qui reste à l’écran, avec la solution. Pour une simple confirmation, prends `Fruti.toast`.

```html
<fru-alert></fru-alert>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `tone` | string | `"warn"` |
| `label` | string | `"Latence élevée"` |
| `text` | string | exemple intégré |
| `action` | string | `"Régler"` |

Événements : `action`, `close`. Les valeurs sont dans `event.detail`.
