Petit perso brillant qui représente quelqu’un. Ses yeux suivent le pointeur et il saute quand on clique. `mood` : `idle`, `wave`, `dance` (au tempo de `bpm`), `love`, `sleep`. `gear` : `headphones`, `sprout`, `cap`, `crown`. `status` : `on`, `busy`, `away`, `off`. `still` coupe l’animation dans les listes.

```html
<fru-buddy color="1" mood="wave"></fru-buddy>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `color` | number | `0` |
| `status` | string | `"on"` |
| `mood` | string | `"idle"` |
| `gear` | string | `"none"` |
| `size` | number | `120` |
| `bpm` | number | `120` |
| `label` | string | `""` |
| `still` | boolean | `false` |

Événements : `poke`. Les valeurs sont dans `event.detail`.
