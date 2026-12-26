Écran de démarrage avec décor, nom et avancement. Appelle `start()` ou pilote `show(i)` depuis les vraies étapes de chargement, puis attends `ready`.

```html
<fru-splash class="w" auto></fru-splash>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `name` | string | `"Mon studio"` |
| `version` | string | `"1.0"` |
| `steps` | string[] | `["Moteur audio","Interfaces MIDI","Banque de sons","Prêt"]` |
| `auto` | boolean | `false` |

Événements : `ready`. Les valeurs sont dans `event.detail`.
