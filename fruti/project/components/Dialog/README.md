Demande une décision avant de continuer. `open()` renvoie une promesse avec la valeur du bouton choisi ; Échap et un clic dehors valent `cancel`.

```html
<fru-dialog inline></fru-dialog>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `label` | string | `"Enregistrer les changements ?"` |
| `text` | string | exemple intégré |
| `icon` | string | `"save"` |
| `actions` | any[] | exemple intégré |
| `inline` | boolean | `false` |

Événements : `close`. Les valeurs sont dans `event.detail`.
