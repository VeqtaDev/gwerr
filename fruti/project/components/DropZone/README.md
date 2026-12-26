Reçoit des fichiers déposés ou choisis. Émet `files` ; rien n’est envoyé nulle part.

```html
<fru-drop-zone style="max-width:420px"></fru-drop-zone>
```

| Attribut | Type | Par défaut |
|---|---|---|
| `label` | string | `"Dépose tes sons ici"` |
| `text` | string | `"WAV, AIFF, FLAC ou MP3"` |
| `accept` | string | `"audio/*"` |

Événements : `files`. Les valeurs sont dans `event.detail`.
