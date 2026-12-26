Change le style de toute la page parmi les sept de la famille. Il pose `data-theme` sur `<html>` et émet `change` ; à toi de mémoriser le choix.

```html
<fru-style-picker></fru-style-picker>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | string | `""` |
| `label` | string | `"Style"` |

Événements : `change`. Les valeurs sont dans `event.detail`.
