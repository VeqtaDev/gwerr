Relie des entrées à des sorties. `links` liste les paires [entrée, sortie].

```html
<fru-routing-matrix></fru-routing-matrix>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `inputs` | string[] | `["Micro 1","Micro 2","Ligne G","Ligne D"]` |
| `outputs` | string[] | `["Voix","Guitare","Synthé","Casque"]` |
| `links` | any[] | `[[0,0],[1,1],[2,2],[3,2],[0,3]]` |

Événements : `change`. Les valeurs sont dans `event.detail`.
