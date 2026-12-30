# Gwerr

DAW de bureau : moteur audio en Rust, fenêtre Tauri, interface React + TypeScript.

- `engine/` : le moteur audio, sans dépendance à la fenêtre. Séquence, synthés, instruments, batterie, soundfonts, ampli guitare, accordeur, prises, effets, export WAV, format `.gwerr`.
- `engine/web/` : le même moteur en WebAssembly, pour la version navigateur (`src/lib/preview.ts`, `src/lib/web/`).
- `src-tauri/` : la fenêtre, les cartes son, les claviers MIDI et les fichiers.
- `plugins/` : l'hôte des plugins VST3. `plugins/essai/` est un plugin de test, jamais livré.
- `src/community/` et `server/` : la communauté, et son serveur (comptes, fichiers, paiements).
- `src/project/` : le projet (pistes, clips, notes), l'historique et les commandes.
- `src/views/` : les écrans.
- `src/components/gwerr/` : les composants audio en verre (potentiomètre, fader, enveloppe, filtre, niveaux).
- `src/components/liquid-glass/` : [Liquid Glass UI](https://liquidglass.onemorethink.dev), copiée telle quelle. Ne pas modifier.

Le design suit les Human Interface Guidelines d'Apple : verre réservé aux contrôles et à la navigation, contenu mat, apparence claire ou sombre selon Windows.

```
npm install
npm run tauri dev    # l'application
npm run dev          # dans le navigateur sur localhost:1420, avec le son
npm run engine:web   # refait src/lib/web/moteur.wasm après un changement du moteur
npm test             # tests de l'interface
cargo test -p gwerr-engine
```

Smart App Control (Windows 11) bloque les programmes que `cargo` fabrique pendant la compilation (erreur 4551).

## Le format `.gwerr`

Un ZIP sans compression : `projet.json` (pistes, clips, notes, réglages), `sons/` (tous les fichiers audio et instruments utilisés), `apercu.wav` et `apercu.txt` (l'extrait de l'accueil et la seconde où il commence). Un projet se suffit à lui-même : on l'envoie, il s'ouvre ailleurs. Tout projet ouvert passe par `unpack` (`src/project/file.ts`), qui borne chaque valeur et n'ouvre jamais un micro ni un fichier hors du paquet.

## Dans le navigateur

Le vrai moteur joue, on importe, on enregistre au clavier et au micro, on enregistre et on ouvre des `.gwerr`, on exporte en WAV. Choisir sa carte son, ASIO, les claviers MIDI et le live demandent l'application. Le projet en cours, ses sons importés et les projets récents sont gardés par le navigateur (`src/lib/shelf.ts`). Sans l'accès aux fichiers d'Edge ou de Chrome, un projet enregistré part dans Téléchargements.

## Ne rien perdre, tout dire

- Quitter, ouvrir ou créer avec du travail non enregistré pose la question : enregistrer, ne pas enregistrer, annuler (`mayLeave`, `src/project/actions.ts`).
- Une seule grosse opération à la fois, avec sa progression et « Arrêter » (`src/project/tasks.ts`). Les enregistrements rapprochés se suivent sans se marcher dessus.
- Tout message passe par `src/lib/say.ts`, toute erreur par `src/lib/explain.ts` : ce qui s'est passé, et quoi faire. Jamais de texte technique à l'écran.
- Un fichier s'écrit à côté puis remplace l'ancien : une coupure n'abîme rien.
- `src/lib/guard.ts` veille sur la fermeture, les pannes, la carte son, une deuxième fenêtre et les fichiers lâchés.

## Instruments

Les instruments de Gwerr sont calculés par le moteur, sans aucun enregistrement : rien à créditer, rien à payer. La soundfont livrée à côté est un cas à part, voir plus bas.

- `synth.rs` (soustractif, jusqu'à sept voix), `fm.rs` (quatre opérateurs), `acoustic.rs` (piano, cordes, vents, lames… fabriqués à la première note, puis joués comme une soundfont), `sounds.rs` (percussions et effets).
- `src/project/presets.ts` les range par familles et les règle. Un test rend chaque instrument et vérifie qu'il s'entend sans saturer.
- Un clic dans la bibliothèque fait entendre une phrase du bon genre, ou les notes de la piste choisie (`src/project/listen.ts`), à part du morceau. Rien n'entre dans le projet avant un double-clic, Entrée ou un bouton.

### Soundfonts

Un `.sf2` ajouté est copié dans le dossier de Gwerr (dans la version navigateur, gardé par le navigateur). Un projet enregistré n'emporte que les instruments qu'il joue : `Font::part`, `engine/src/sf2.rs`. Beaucoup reprennent des sons de jeux, et c'est à chacun d'en vérifier les droits avant de publier ou de vendre.

`src-tauri/soundfonts/` est livré avec Gwerr, à côté du programme. Il contient `STH.sf2` (« Sonic 1/2/3/K Instruments », 293 instruments, assemblée par William Borges dos Santos, [musical-artifacts.com/artifacts/6271](https://musical-artifacts.com/artifacts/6271)), gardé par Git LFS : `git lfs pull` après un clone. **Ses sons viennent des jeux Sonic de Sega : à vérifier, ou à retirer de ce dossier, avant de distribuer Gwerr.** Le dossier vidé, il faut aussi ôter `resources` de `tauri.conf.json`.

## Courbes

La touche A montre la courbe d'un réglage sur chaque piste et chaque bus : volume, balance, réverb, écho, filtre des synthés et des instruments (`src/project/automation.ts`, lues par `engine/src/mixer.rs`).

## Glissés, étirement, bus

- Une note `slide` ne se joue pas : elle tire la note tenue la plus proche. La règle est écrite deux fois, `slides` dans `engine/src/mixer.rs` et `pulls` dans `src/project/notes.ts` (pour le dessin) : les changer ensemble.
- Un clip audio qui a un `tempo` est étiré pour suivre celui du projet, sans changer de hauteur (`engine/src/stretch.rs`, calculé en jouant). `tune` change la hauteur sans changer la durée.
- Huit bus au plus : saturation, égaliseur, compresseur. Une piste y sort (`output`) ou y envoie une copie (`sends`). Un bus a ses courbes (volume, balance, réverb, écho, saturation, compression) et ne va pas vers un autre bus.

## Importer FL Studio, Reaper, Ableton

`src/project/import/` lit les `.flp`, `.rpp` et `.als` et rend un projet Gwerr : tempo, pistes, clips, notes, volumes et sons. L'original n'est jamais modifié et l'application dit ce qui n'a pas suivi. Ne suivent pas : les plugins et leurs réglages, les automations, les changements de tempo. L'étirement et la hauteur des sons suivent depuis les trois. Les sons sont cherchés au chemin écrit, puis dans le dossier du projet (`engine/src/locate.rs`) ; un chemin réseau n'est jamais ouvert.

Les formats `.flp` et `.als` ne sont pas documentés. Les tests fabriquent leurs fichiers ; pour FL Studio, le décalage des clips audio et la marque « muet » restent à confirmer sur de vrais projets.

## Installateur

`npm run installer` fabrique `target/release/Installer Gwerr.exe`, un seul fichier à envoyer. C'est une petite application Tauri (`installer/`, page dans `src/installer/`) qui embarque l'installateur NSIS et le lance en silence. Sans WebView2, elle ouvre l'installateur classique, qui le télécharge.

- `http://localhost:1420/installer.html?cas=maj` montre la fenêtre sans rien installer ; les autres cas sont dans `src/installer/bridge.ts`.
- « Désinstaller » dans Windows lance `gwerr.exe --uninstall` (`src-tauri/hooks.nsh`), qui montre la même fenêtre (`src-tauri/src/uninstall.rs`, `uninstall.html`) et fait travailler `uninstall.exe` en silence.
- `GWERR_PRODUCT="Gwerr Essai"` fabrique une installation à part, pour essayer sans toucher la vraie (l'installateur NSIS doit porter le même nom : `tauri build --config`).

## Version Mac

`.github/workflows/mac.yml` la fabrique sur un Mac de GitHub (puces Apple, macOS 13 ou plus) et dépose le `.dmg` dans les artefacts du lancement. Il part à la main ou quand ce fichier change : une minute de Mac en coûte dix.

- Ce qui diffère : `src-tauri/tauri.macos.conf.json`, `src-tauri/src/mac.rs` (menus, fichiers ouverts depuis le Finder), `src/lib/mac.ts` (Commande, Option, noms des touches).
- Pas encore de plugins VST : l'hôte ne connaît que Windows (`plugins/src/elsewhere.rs`).
- L'app n'est pas signée par un compte Apple. Au premier lancement, macOS la bloque : Réglages Système, Confidentialité et sécurité, « Ouvrir quand même ».

## Plugins VST3

Un plugin se pose comme instrument d'une piste, ou comme effet d'une piste ou d'un bus. Gwerr cherche dans les dossiers VST3 de Windows et dans ceux qu'on lui montre ; les plugins 32 bits et VST2 ne sont pas lus.

- Chaque fichier est examiné puis essayé dans un programme à part : un plugin qui plante ne ferme pas Gwerr. S'il plante plus tard, une fois ouvert, il est bloqué au démarrage suivant, avec un bouton pour lui redonner sa chance (`src-tauri/src/plugins.rs`).
- Le projet garde les réglages du plugin, jamais le plugin. S'il manque ailleurs, la piste se tait et Gwerr le dit.
- L'export et l'extrait ouvrent leurs propres copies des plugins : on peut continuer à jouer pendant ce temps.
- Rien de tout cela dans la version navigateur.

## Clic droit

Il ouvre un menu partout, sauf là où il efface, comme dans FL Studio : notes, coups de batterie et points d'une courbe. Glisser avec le bouton droit efface les clips traversés. Les menus sont dans `src/views/menus.ts` et à côté de chaque vue.

## Raccourcis

F1 les affiche tous (`src/views/Shortcuts.tsx`). Ils sont branchés dans `src/App.tsx`.

## ASIO

Absent par défaut : une Focusrite marche avec le pilote Windows. Pour l'inclure, installer LLVM, définir `LIBCLANG_PATH`, puis :

```
npm run tauri dev -- --features asio
```

Le SDK ASIO est sous double licence, GPLv3 ou accord gratuit à signer avec Steinberg. Pour distribuer Gwerr sans ouvrir son code, il faut le second.

## Live

Le mixage part vers une sortie choisie, en plus des enceintes et sans le métronome. Pour qu'un logiciel de live le voie comme un micro, il faut un câble virtuel, par exemple [VB-CABLE](https://vb-audio.com/Cable/), que chacun installe lui-même.

## Ouvrir la communauté

`server/` est le serveur de la communauté, à mettre sur son propre VPS : tout est dans [server/README.md](server/README.md). Son adresse s'écrit dans `community.json` ; vide, l'application dit que la communauté n'est pas ouverte et la version navigateur montre des exemples. `VITE_COMMUNITY_URL=http://127.0.0.1:8787 npm run dev` essaie avec un serveur local.

## Logo

Une gueule qui grogne, dont les dents sont les barres d'un égaliseur. `src-tauri/icons/source/logo.svg` est l'original, `petit.svg` sa version aux écarts élargis pour 48 px et moins. `src/assets/logo.svg` et `public/favicon.svg` copient `petit.svg` ; `icon.png` et `icon.ico` sont des rendus.
