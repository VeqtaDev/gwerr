Champ de texte à étiquette flottante. Donne `error` pour expliquer quoi corriger.

```html
<fru-field value="Marée haute" icon="note" hint="Visible dans la liste des projets" style="max-width:290px"></fru-field>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `value` | string | `""` |
| `label` | string | `"Nom du projet"` |
| `hint` | string | `""` |
| `error` | string | `""` |
| `icon` | string | `""` |
| `type` | string | `"text"` |
| `disabled` | boolean | `false` |

Événements : `input`, `change`. Les valeurs sont dans `event.detail`.
