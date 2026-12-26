Retrouve et lance une action au clavier. Appelle `open()` sur ton raccourci ; `inline` l’affiche dans la page.

```html
<fru-command-palette inline style="width:100%;max-width:560px"></fru-command-palette>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `commands` | any[] | exemple intégré |
| `inline` | boolean | `false` |

Événements : `run`. Les valeurs sont dans `event.detail`.
