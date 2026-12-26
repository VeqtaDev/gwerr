Choix dans une liste repliée. Navigable au clavier.

```html
<fru-select icon="headphones" style="max-width:290px"></fru-select>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `options` | string[] | `["Interface USB","Haut-parleurs","Casque Bluetooth"]` |
| `value` | number | `0` |
| `label` | string | `"Sortie audio"` |
| `icon` | string | `""` |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
