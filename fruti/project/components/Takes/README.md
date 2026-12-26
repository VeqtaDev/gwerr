Assemble la meilleure prise : passe sur une prise pour l’envoyer dans la ligne finale.

```html
<fru-takes></fru-takes>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `takes` | string[] | `["Prise 1","Prise 2","Prise 3"]` |
| `segments` | any[] | `[[0,0.3,0],[0.3,0.55,2],[0.55,0.8,1],[0.8,1,2]]` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
