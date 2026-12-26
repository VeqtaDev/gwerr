Barre de lecture complète : déplacement, lecture, enregistrement, position, boucle et métronome. Elle simule l’avancée ; dans une vraie application, écris `beats` depuis le moteur.

```html
<fru-transport></fru-transport>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `playing` | boolean | `false` |
| `recording` | boolean | `false` |
| `loop` | boolean | `true` |
| `metro` | boolean | `false` |
| `bpm` | number | `124` |
| `beats` | number | `44` |

Événements : `action`, `change`. Les valeurs sont dans `event.detail`.
