Bouton à deux états pour les bandes serrées. Pour un réglage avec phrase, prends plutôt Switch.

```html
<fru-toggle label="M" name="Muet" on></fru-toggle>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `label` | string | `"M"` |
| `name` | string | `"Muet"` |
| `icon` | string | `""` |
| `on` | boolean | `false` |
| `tone` | string | `"accent"` |

Événements : `change`. Les valeurs sont dans `event.detail`.
