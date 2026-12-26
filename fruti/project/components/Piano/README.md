Clavier jouable. `held` éclaire des touches, `scale` marque une gamme.

```html
<fru-piano held="[57,60,64]" scale="[0,2,3,5,7,8,10]"></fru-piano>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `from` | number | `48` |
| `octaves` | number | `2` |
| `held` | any[] | `[]` |
| `scale` | any[] | `[]` |

Événements : `noteon`, `noteoff`. Les valeurs sont dans `event.detail`.
