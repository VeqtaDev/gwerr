Écran d’entrée : un grand cadre, un nom, un état et la couleur du perso. Aucun mot de passe. `connect` part à la validation ; remets `busy` à `false` quand c’est prêt.

```html
<fru-sign-in></fru-sign-in>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `label` | string | `"Entre dans le studio"` |
| `name` | string | `"Lou"` |
| `status` | string | `"on"` |
| `color` | number | `1` |
| `gear` | string | `"headphones"` |
| `busy` | boolean | `false` |

Événements : `connect`, `input`. Les valeurs sont dans `event.detail`.
