Clin d’œil animé qui remplit son parent : un perso surgit au milieu d’une pluie de cœurs, de notes ou d’étoiles. `play("bisous" | "concert" | "fete")` renvoie une promesse. Le parent doit être en `position:relative`.

```html
<fru-wink size="200"></fru-wink>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `kind` | string | `"concert"` |
| `size` | number | `190` |

Événements : `play`, `end`. Les valeurs sont dans `event.detail`.
