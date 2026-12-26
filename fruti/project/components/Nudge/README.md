Bouton de wizz : secoue la fenêtre désignée par `target` pour attirer l’attention. `Fruti.nudge(élément)` fait la même chose depuis le code. Avec les animations réduites, un contour clignote à la place.

```html
<fru-nudge target="#z"></fru-nudge>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `label` | string | `"Envoyer un wizz"` |
| `target` | string | `""` |

Événements : `nudge`. Les valeurs sont dans `event.detail`.
