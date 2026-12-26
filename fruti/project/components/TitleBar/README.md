Barre de titre de fenêtre en verre. Émet `minimize`, `maximize` et `close` ; relie-les à la vraie fenêtre.

```html
<fru-title-bar app="Mon studio" dirty></fru-title-bar>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `label` | string | `"Nouveau morceau"` |
| `app` | string | `""` |
| `icon` | string | `"note"` |
| `dirty` | boolean | `false` |
| `active` | boolean | `true` |

Événements : `maximize`. Les valeurs sont dans `event.detail`.
