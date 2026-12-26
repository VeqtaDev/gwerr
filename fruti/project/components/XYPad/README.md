Règle deux paramètres d’un seul geste. `x` et `y` vont de 0 à 1 ; nomme les axes avec `label-x` et `label-y`.

```html
<fru-xypad style="max-width:420px"></fru-xypad>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `x` | number | `0.35` |
| `y` | number | `0.6` |
| `label-x` | string | `"Coupure"` |
| `label-y` | string | `"Résonance"` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
