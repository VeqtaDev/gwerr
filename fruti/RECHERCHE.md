# Famille Frutiger : recherche et ressources

Relevé du 26 décembre 2026. « Documenté » = institut, encyclopédie, éditeur ou code source. « Communauté » = wikis de fans et blogs.

## Le Frutiger Aero (documenté)
- Milieu des années 2000 au début des années 2010, souvent daté 2004-2013. Nommé après coup (2017 ou 2018 selon les sources) par Sofi Xian (Lee) et Froyo Tam, du Consumer Aesthetics Research Institute. Windows Aero + police Frutiger.
- Matières : surfaces brillantes, verre translucide, objets réels rendus en volume. Palette : bleus et verts vifs, blanc, jaune.
- Motifs : ciel, herbe en gros plan, eau, bulles, aurores, bokeh, reflets d'objectif. Presque jamais d'humains.
- Lettres : linéales humanistes (Frutiger, Segoe UI). Fin : le design plat, vers 2012-2013.
- Exemples : Windows Vista et 7, KDE Plasma 4, Wii, premiers iPhone.

## Anatomie retenue
Relevée dans le guide UX Windows 7 de Microsoft et le code de 7.css (MIT, © 2021 Khang Nguyen Duy). Nos valeurs sont réécrites, aucun code n'est copié.
- Dégradé vertical avec **cassure nette** à 45-50 %, filet blanc intérieur de 1px, bordure plus sombre.
- Barre de titre : lumière colorée qui monte du bas au survol ; rouge pour fermer.
- Survol rapide à l'allumage, **lent à l'extinction** (7.css : 0,3 s puis 1 s).
- Progression : un reflet traverse en 60 % d'un cycle de 3 s, puis attend.
- Mouvement : 100 à 300 ms, départ vif et arrivée douce, sans rebond ; jamais seul porteur d'une information ; désactivable.

## Les styles de la bibliothèque
| Thème | Statut | Ce qui le distingue |
|---|---|---|
| `aero` Frutiger Aero | documenté | brillance forte, verre, bleu ciel et vert |
| `aurora` Frutiger Aurora | communauté | aurores boréales ; sert de version nuit d'Aero |
| `dark` Dark Aero | communauté | plastique noir laqué, graphite, touches néon |
| `eco` Frutiger Eco | communauté | verts, papier clair, feuilles, globes |
| `aqua` Helvetica Aqua Aero | communauté | mer, plage, lagon, brillance maximale |
| `metro` Frutiger Metro | documenté comme transition | aplats vifs, courbes et rubans, aucun relief |
| `zen` Technozen | communauté | pendant japonais, blanc et argent, très calme |

Les palettes par thème sont nos choix de design à partir de ces descriptions, pas des relevés historiques.

## Ressources
| Ressource | Licence indiquée | Verdict |
|---|---|---|
| [Open Sans](https://github.com/googlefonts/opensans) | SIL OFL 1.1 | Utilisée. Embarquable, garder la licence. |
| [7.css](https://github.com/khang-nd/7.css) | MIT | Référence technique. |
| [7-Aero-Stylesheet](https://github.com/z2r-yt/7-aero-stylesheet) | MIT | Référence seulement : ses images semblent venir de Windows. |
| [Fonds d'écran KnightAnNi](https://knightanni.itch.io/frutiger-aero-wallpapers) | CC0 1.0 | Réutilisables. Zips de 2 Mo (4K) et 925 Ko (1080p). Non téléchargés. |
| [Oxygen Icons, KDE](https://github.com/KDE/oxygen-icons) | LGPL (3 ou plus selon REUSE.toml) | Possibles à part, en fichiers séparés avec la licence. Jamais dans le bundle. |
| [frutiger-aero-icons](https://github.com/skeuoss/frutiger-aero-icons) | aucune | À éviter : tirées de Windows, MSN, Wii. |
| [aerocss](https://github.com/lodinesoftware/aerocss) | GPL-3.0 | À éviter, et le style est plat. |
| Frutiger (Linotype), Rodin (Fontworks) | commerciale | À acheter si voulues. |

## Inaccessibles
- frutigeraeroarchive.org : 403 sur l'accueil et sur /resources. Non contourné.
- Aesthetics Wiki (402), Wikiwand (403), fiches CARI des variantes (404).

## Sources
[Wikipedia](https://en.wikipedia.org/wiki/Frutiger_Aero) · [CARI](https://cari.institute/aesthetics/frutiger-aero) · [Waterloo Computer Museum](https://uwaterloo.ca/computer-museum/exhibits/frutiger-aero-future-2000s) · [Microsoft, animations](https://learn.microsoft.com/en-us/windows/win32/uxguide/vis-animations) · [daisyUI Aero](https://trends.daisyui.com/trend/frutiger-aero/) · [daisyUI Metro](https://trends.daisyui.com/trend/vectordelia-frutiger-metro/) · [daisyUI Aqua](https://trends.daisyui.com/trend/aqua-ui/) · [Icons8](https://icons8.com/blog/articles/what-is-frutiger-aero/) · [Design Pieces](https://www.designpieces.com/2026/08/frutiger-aero-design-resources/) · [Licence Oxygen](https://techbase.kde.org/Projects/Oxygen/Licensing)
