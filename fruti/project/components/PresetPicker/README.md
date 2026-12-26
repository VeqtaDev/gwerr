Passe d’un préréglage à l’autre. `dirty` ajoute une étoile si le son a changé.

```html
<fru-preset-picker></fru-preset-picker>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `presets` | string[] | exemple intégré |
| `value` | number | `1` |
| `dirty` | boolean | `false` |

Événements : `input`. Les valeurs sont dans `event.detail`.
