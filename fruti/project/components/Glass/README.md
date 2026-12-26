Panneau de verre liquide autour de n’importe quel contenu : les bords dévient le décor, le liseré suit le pointeur. Règle `depth` (épaisseur), `frost` (dépoli) et `iridescence` ; `clear` retire la teinte. La réfraction demande un moteur Chromium (Chrome, Edge, Tauri sous Windows) ; ailleurs, le verre est simplement dépoli.

```html
<fru-glass style="border-radius:34px;padding:26px 34px"></fru-glass>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `depth` | number | `30` |
| `frost` | number | `2` |
| `iridescence` | number | `0.12` |
| `clear` | boolean | `false` |
