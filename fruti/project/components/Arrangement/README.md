Vue des pistes avec leurs clips à déplacer et à redimensionner. Les positions sont en mesures.

```html
<fru-arrangement></fru-arrangement>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `bars` | number | `12` |
| `bpm` | number | `124` |
| `playing` | boolean | `false` |
| `position` | number | `2` |
| `tracks` | any[] | exemple intégré |
| `clips` | any[] | exemple intégré |

Événements : `change`, `input`. Les valeurs sont dans `event.detail`.
