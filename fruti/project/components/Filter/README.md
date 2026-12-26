Filtre passe-bas, bande ou haut. Glisse le point : fréquence en largeur, résonance en hauteur.

```html
<fru-filter demo></fru-filter>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `cutoff` | number | `1400` |
| `resonance` | number | `0.45` |
| `type` | string | `"Passe-bas"` |
| `demo` | boolean | `false` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
