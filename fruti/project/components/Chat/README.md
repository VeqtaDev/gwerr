Fenêtre de conversation complète : grandes photos à droite, émoticônes, wizz et clins d’œil. Écoute `send`, `nudge` et `wink`, puis réponds avec `push({ from: "them", text })`, `nudge()` ou `wink("bisous")`. `typing` montre que l’autre écrit.

```html
<fru-chat style="max-width:600px"></fru-chat>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `contact` | object | exemple intégré |
| `me` | object | `{"name":"Lou","status":"on","color":1,"gear":"sprout"}` |
| `messages` | any[] | exemple intégré |
| `typing` | boolean | `false` |
| `height` | number | `400` |

Événements : `wink`, `nudge`, `send`. Les valeurs sont dans `event.detail`.
