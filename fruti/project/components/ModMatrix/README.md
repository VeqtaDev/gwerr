Relie des sources de modulation à des paramètres, de −100 à +100.

```html
<fru-mod-matrix></fru-mod-matrix>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `sources` | string[] | `["LFO 1","LFO 2","Env 1","Vélocité"]` |
| `targets` | string[] | `["Hauteur","Coupure","Volume","Pan"]` |
| `amounts` | any[] | `[[0.1,0.6,0,0],[0,0,0,-0.5],[0,0.8,0.4,0],[0,0.3,0.7,0]]` |

Événements : `change`. Les valeurs sont dans `event.detail`.
