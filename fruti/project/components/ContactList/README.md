Contacts rangés par présence, avec message perso ou morceau écouté. Double clic ou Entrée émet `open`. `setStatus(i, état)` change un état en direct.

```html
<fru-contact-list style="width:100%;max-width:310px"></fru-contact-list>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `contacts` | any[] | exemple intégré |
| `selected` | number | `-1` |

Événements : `open`, `change`. Les valeurs sont dans `event.detail`.
