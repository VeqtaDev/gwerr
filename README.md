<div align="center">

<img src="docs/logo.svg" width="112" alt="">

# Gwerr

**Un studio de musique complet, libre et gratuit.**<br>
Moteur audio en Rust, interface de verre, pour Windows et Mac.

[![Licence MIT](https://img.shields.io/badge/licence-MIT-84cc16?style=flat-square)](LICENSE)
![Windows](https://img.shields.io/badge/Windows-10%20et%2011-0a6fe8?style=flat-square)
![macOS](https://img.shields.io/badge/macOS-13%2B%20puce%20Apple-0a6fe8?style=flat-square)
![Rust](https://img.shields.io/badge/moteur-Rust-e8590c?style=flat-square)

<img src="docs/studio-sombre.png" alt="Le studio de Gwerr : bibliothèque, pistes, séquenceur et inspecteur">

</div>

> **In English:** Gwerr is a free, open-source digital audio workstation with a Rust audio engine, a Tauri shell and a React interface. The app and its docs are in French for now.

## Ce qu'on peut faire avec

- **Composer** : pistes et clips, piano roll, séquenceur de batterie, accords, arpèges, gammes, notes glissées, courbes d'automation.
- **Choisir ses sons à l'oreille** : un clic fait entendre un instrument, même avec tes propres notes, avant de l'ajouter.
- **Jouer sans rien installer** : près de 60 instruments et 33 percussions et effets, tous calculés par le moteur. Trois soundfonts sont livrées (581 instruments), et on peut ajouter les siennes.
- **Enregistrer** : micro, guitare avec ampli et accordeur, clavier MIDI ou clavier de l'ordinateur.
- **Mixer** : égaliseur, compresseur, saturation, réverb, écho, chorus, jusqu'à huit bus.
- **Ouvrir ses plugins** : instruments et effets VST3, sous Windows.
- **Reprendre ses projets** : import depuis FL Studio, Reaper et Ableton Live.
- **Passer en direct** : le mixage part vers une sortie à part, pour un logiciel de live.

<div align="center">
<img src="docs/mixage-clair.png" alt="Le mixage, en apparence claire">
</div>

Un projet tient dans un seul fichier `.gwerr`, avec tous ses sons : on l'envoie, il s'ouvre ailleurs.

## Télécharger

| | |
|---|---|
| **Windows 10 et 11** | [Gwerr-0.3.2-Windows.exe](https://github.com/VeqtaDev/gwerr/releases/download/v0.3.2/Gwerr-0.3.2-Windows.exe) |
| **Mac à puce Apple**, macOS 13 ou plus | [Gwerr-0.3.2-Mac.dmg](https://github.com/VeqtaDev/gwerr/releases/download/v0.3.2/Gwerr-0.3.2-Mac.dmg) |

Gwerr n'est pas encore signé, alors le système demande confirmation au premier lancement :

- **Windows** : « Informations complémentaires », puis « Exécuter quand même ». Si le Contrôle intelligent des applications est actif, il peut le bloquer sans proposer ce choix.
- **Mac** : Réglages Système, Confidentialité et sécurité, « Ouvrir quand même ».

## Le compiler

Il faut [Node.js](https://nodejs.org) 24, [Rust](https://rustup.rs) et [Git LFS](https://git-lfs.com). Sous Windows, ajoute les outils C++ de Visual Studio ; sur un Mac, ceux de Xcode.

```sh
git clone https://github.com/VeqtaDev/gwerr.git
cd gwerr
git lfs pull
npm install
npm run tauri dev
```

`npm run dev` ouvre la version navigateur sur `localhost:1420`. `npm run installer` fabrique l'installateur Windows.

## Comment c'est fait

| Dossier | Rôle |
|---|---|
| [`engine/`](engine) | Le moteur audio : séquence, synthés, effets, export. Le même tourne en WebAssembly dans le navigateur. |
| [`plugins/`](plugins) | L'hôte VST3 |
| [`src-tauri/`](src-tauri) | La fenêtre, les cartes son, le MIDI, les fichiers |
| [`src/`](src) | L'interface, en React et TypeScript |
| [`server/`](server) | Le serveur de la communauté, à héberger soi-même |

Les choix, les formats et les pièges sont dans [docs/TECHNIQUE.md](docs/TECHNIQUE.md).

## Où ça en est

Gwerr est jeune. Ce qui manque encore :

- les plugins VST3 sur Mac ;
- la communauté, dont le serveur est écrit mais pas encore ouvert ;
- des essais sur de vrais projets FL Studio et avec plus de cartes son et de plugins.

## Participer

Un bug, une idée, un projet qui s'importe mal ? Ouvre une [issue](https://github.com/VeqtaDev/gwerr/issues). Pour du code, lance d'abord `npm test` et `cargo test -p gwerr-engine`.

## Licence et crédits

Le code est sous [licence MIT](LICENSE). Les composants de verre viennent de [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) (MIT).

**Les soundfonts livrées ne sont pas couvertes par la licence MIT**, chacune garde la sienne : voir [credits.txt](src-tauri/soundfonts/credits.txt). En particulier, les sons de `STH.sf2` viennent des jeux Sonic et appartiennent à Sega, sans lien avec Gwerr. Retire ce fichier si tu redistribues Gwerr, et vérifie tes droits avant de publier un morceau qui l'utilise.

VST est une marque de Steinberg Media Technologies. FL Studio, Reaper et Ableton Live appartiennent à leurs éditeurs, sans lien avec Gwerr.
