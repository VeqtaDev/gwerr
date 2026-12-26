Choisit un intervalle avec deux poignées qui ne se croisent pas. Lis `from` et `to`.

```html
<fru-range style="max-width:420px"></fru-range>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `from` | number | `200` |
| `to` | number | `4200` |
| `min` | number | `20` |
| `max` | number | `8000` |
| `step` | number | `10` |
| `label` | string | `"Bande filtrée"` |
| `unit` | string | `"Hz"` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
