Courbe d’automation : clique pour ajouter un point, glisse-le, double clic pour l’enlever.

```html
<fru-automation-lane></fru-automation-lane>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `points` | any[] | `[[0,0.3],[0.2,0.3],[0.42,0.85],[0.6,0.5],[0.8,0.7],[1,0.25]]` |
| `label` | string | `"Coupure du filtre"` |
| `color` | number | `2` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
