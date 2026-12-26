// Source unique des valeurs. build.mjs en tire tokens.json et tokens.css.
// Un style de la famille Frutiger = une colonne. Tout ce qui distingue les matières
// (brillance, verre, reflet, relief) passe par des tokens : les composants n'en savent rien.
export const THEMES = [['aero', 'Frutiger Aero'], ['aurora', 'Aurora (nuit)'], ['noir', 'Aero Noir'], ['eco', 'Frutiger Eco'], ['aqua', 'Aqua marin'], ['metro', 'Frutiger Metro'], ['zen', 'Technozen']];
const c = (name, v, usage) => ({ name, usage, value: Object.fromEntries(THEMES.map(([id], i) => [id, Array.isArray(v) ? v[i] : v])) });
const t = (name, value, usage) => ({ name, value, usage });
const w = a => `rgba(255,255,255,${a})`;

// Clarté du corps des matières (oklch), par style. 'l' = la couleur telle quelle : styles à plat.
// rw : force des éclats du verre. fa : part de couleur du verre dépoli. gl : ce que le verre teinté laisse passer.
// lum : luminosité du décor vu à travers le verre, pour garder le texte lisible.
// wm : les jaunes et oranges glissent vers l'orange brûlé au lieu du brun. cm : gain de saturation du corps.
// dw et dh : clarté et décalage de teinte de l'ambre, qui virerait au brun.
export const MATTER = {
  aero: { rw: 1, fa: 60, gl: 0.45, lum: 1.06, wm: 1, cm: 1.18, dl: .398, dw: .465, dh: 28, hot: 62, rim: 40 }, aurora: { rw: 0.72, fa: 58, gl: 0.45, lum: 0.5, wm: 1, cm: 1.18, dl: .42, dw: .48, dh: 28, hot: 55, rim: 50 }, noir: { rw: 0.62, fa: 62, gl: 0.45, lum: 0.6, wm: 1, cm: 1.18, dl: .43, dw: .5, dh: 28, hot: 45, rim: 60 },
  eco: { rw: 1, fa: 62, gl: 0.45, lum: 1.06, wm: 1, cm: 1.18, dl: .4, dw: .46, dh: 28, hot: 60, rim: 40 }, aqua: { rw: 1, fa: 58, gl: 0.45, lum: 1.04, wm: 1, cm: 1.18, dl: .38, dw: .435, dh: 28, hot: 70, rim: 38 }, metro: { rw: 0, fa: 100, gl: 1, lum: 1, wm: 0, cm: 1, dl: 'l', dw: 'l', dh: 0, hot: 0, rim: 0 }, zen: { rw: 1, fa: 60, gl: 1.1, lum: 1, wm: 0, cm: 1, dl: 'l', dw: 'l', dh: 0, hot: 60, rim: 22 },
};
export default {
  name: 'Fruti', version: 1,
  color: { themes: THEMES.map(([id, name]) => ({ id, name })), tokens: [
    c('sky-top', ['#1c86dc', '#031425', '#24282e', '#d9f59a', '#12b4cf', '#ffffff', '#ffffff'], 'Haut du décor derrière l’interface.'),
    c('sky-mid', ['#8fd6fb', '#07304f', '#131518', '#a5dd5c', '#5fdbe6', '#f6f6f4', '#f1f5f6'], 'Milieu du décor.'),
    c('sky-low', ['#dff6cf', '#0a4852', '#08090a', '#5fb526', '#c4f6f0', '#ebebe8', '#d3dde1'], 'Bas du décor.'),
    c('land-hi', ['#a6e34a', '#1f7d63', '#434a53', '#b4dd6a', '#1cc2d0', '#a4d916', '#d5dcdf'], 'Premier plan éclairé du décor : herbe, eau, ruban, galet.'),
    c('land-lo', ['#3f9f2a', '#082f33', '#0b0c0e', '#4e8f2c', '#026a86', '#ff5fa8', '#aebac0'], 'Premier plan à l’ombre.'),
    c('ink', ['#042540', '#f2fbff', '#f4f7fa', '#12300a', '#00323f', '#17181c', '#23303a'], 'Texte principal sur glass et surface.'),
    c('ink-muted', ['#143d5a', '#cde8f5', '#dde5ec', '#2f4d22', '#0b4752', '#4c4f58', '#4d5c66'], 'Texte secondaire sur glass et surface.'),
    c('on-candy', ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#14151a', '#17242c'], 'Texte et icônes posés sur une matière bonbon (accent, go, warn, stop, pistes).'),
    c('surface', ['#f4fbff', '#0b2c45', '#17191d', '#fbfdf4', '#effdfb', '#ffffff', '#fdfefe'], 'Fond plein : menus, champs, dialogues.'),
    c('glass-hi', [w(.4), 'rgba(150,220,255,0.16)', 'rgba(130,145,160,0.26)', 'rgba(255,255,244,0.44)', w(.36), '#ffffff', w(.62)], 'Haut du dégradé de verre.'),
    c('glass-lo', ['rgba(214,240,255,0.2)', 'rgba(8,48,82,0.3)', 'rgba(12,14,17,0.5)', 'rgba(236,252,206,0.28)', 'rgba(206,252,252,0.2)', '#ffffff', 'rgba(240,244,245,0.4)'], 'Bas du dégradé de verre.'),
    c('glass-line', [w(.72), 'rgba(190,240,255,0.34)', w(.2), w(.72), w(.8), '#d5d5d0', '#ffffff'], 'Arête lumineuse du verre.'),
    c('line', ['#5b8ba8', '#6fa6c4', '#7d8894', '#6f8b57', '#3b8f9c', '#85868c', '#7a8992'], 'Bordure des contrôles, 3:1 sur surface.'),
    c('hairline', ['rgba(4,60,105,0.24)', 'rgba(170,226,255,0.2)', w(.14), 'rgba(40,80,10,0.24)', 'rgba(0,80,95,0.24)', 'rgba(20,21,26,0.14)', 'rgba(35,48,58,0.13)'], 'Séparateurs et grilles.'),
    c('well', ['#d8ecf7', '#061f34', '#0a0b0d', '#e1edcf', '#c9eeec', '#ececea', '#e6ebed'], 'Creux : rails, cellules vides.'),
    c('well-deep', ['#b9dcee', '#03121f', '#000000', '#c3d8a8', '#9fdcdc', '#dcdcd8', '#cdd6da'], 'Ombre au bord haut des creux.'),
    c('hover', ['rgba(43,188,245,0.2)', 'rgba(70,230,200,0.18)', 'rgba(25,211,245,0.18)', 'rgba(124,201,58,0.22)', 'rgba(34,211,208,0.22)', 'rgba(25,191,232,0.18)', 'rgba(134,191,212,0.24)'], 'Survol d’une ligne ou d’un élément de menu.'),
    c('accent-300', ['#b8f4ff', '#c4fff1', '#a8f6ff', '#e6ffb0', '#ccfff8', '#19bfe8', '#cfe6ef'], 'Lumière au bas des bonbons accent.'),
    c('accent-500', ['#25c0ff', '#3ff0cf', '#19d3f5', '#8be03a', '#1fe0dc', '#19bfe8', '#86bfd4'], 'Accent principal : action, valeur, sélection. Texte on-candy dessus.'),
    c('accent-700', ['#00476f', '#7ffbe6', '#6fe6fb', '#1f4f02', '#00545f', '#00708c', '#2b6177'], 'Accent en texte ou en trait sur glass et surface.'),
    c('go-300', ['#ecffb0', '#d8ffc8', '#e2ffb4', '#c4efff', '#eaffb8', '#a4d916', '#d9efc4'], 'Lumière au bas des bonbons go.'),
    c('go-500', ['#9be81f', '#8df06a', '#9cf22e', '#4cc3ff', '#a5ea3c', '#a4d916', '#a9cf86'], 'Lecture en cours, actif, réussi.'),
    c('go-700', ['#235400', '#b9ff9c', '#bdf76b', '#064a72', '#285000', '#4c6a00', '#44682a'], 'Réussite en texte sur glass et surface.'),
    c('warn-500', ['#ffc02e', '#ffd45c', '#ffb52b', '#f7c440', '#ffcf6b', '#ff9d1c', '#e9c989'], 'Solo, attention, en attente.'),
    c('warn-700', ['#5f3b00', '#ffe08a', '#ffcb66', '#5f4000', '#603d00', '#8a4b00', '#6f5420'], 'Attention en texte sur glass et surface.'),
    c('stop-500', ['#ff6a4d', '#ff7aa0', '#ff5a48', '#ff7d4a', '#ff7a66', '#ff5fa8', '#e79a90'], 'Enregistrement, saturation, suppression.'),
    c('stop-700', ['#8c1404', '#ffb8cc', '#ffb3aa', '#8a2a08', '#941d14', '#b01063', '#93362a'], 'Erreur en texte sur glass et surface.'),
    c('focus', ['#001f3f', '#ffffff', '#ffffff', '#0a2400', '#00333c', '#17181c', '#1d4a60'], 'Anneau de focus, plein, 3:1 partout.'),
    c('lcd', ['#021a30', '#021322', '#050607', '#0f2608', '#012a36', '#17181c', '#1d2a31'], 'Fond des écrans et des courbes. Sombre dans tous les styles.'),
    c('lcd-ink', ['#b4f4ff', '#b9ffef', '#8df0ff', '#d9f7b0', '#b5fff6', '#ffffff', '#e6f3f7'], 'Texte et tracé sur lcd.'),
    c('lcd-dim', ['#7fb4cc', '#7fc0b8', '#8a99a5', '#9dbb83', '#7cc4c8', '#a9aab2', '#b9c9d1'], 'Graduations et texte secondaire sur lcd.'),
    c('lcd-grid', ['rgba(140,220,255,0.16)', 'rgba(140,255,225,0.14)', w(.1), 'rgba(200,240,150,0.15)', 'rgba(150,250,245,0.17)', w(.12), w(.1)], 'Grille sur lcd.'),
    c('gloss-hi', [w(.66), w(.58), w(.5), w(.64), w(.74), w(0), w(.6)], 'Reflet : bord haut. Nul en Metro, qui est à plat.'),
    c('gloss-lo', [w(.13), w(.1), w(.07), w(.12), w(.15), w(0), w(.24)], 'Reflet : juste avant la cassure à 48 %.'),
    c('candy-glow', [w(.55), w(.45), w(.36), w(.5), w(.7), w(0), w(.28)], 'Lumière qui remonte du bas de la matière.'),
    c('candy-edge', ['rgba(0,40,80,0.42)', 'rgba(0,10,25,0.5)', 'rgba(0,0,0,0.55)', 'rgba(24,60,0,0.42)', 'rgba(0,60,80,0.45)', 'rgba(0,0,0,0)', 'rgba(35,48,58,0.2)'], 'Assombrit bord et cassure de la matière.'),
    c('glass-edge', ['rgba(0,45,90,0.32)', 'rgba(0,8,20,0.55)', 'rgba(0,0,0,0.7)', 'rgba(25,70,0,0.32)', 'rgba(0,70,95,0.32)', '#d5d5d0', 'rgba(60,80,92,0.24)'], 'Contour sombre du verre, hors du filet clair.'),
    c('glass-in', [w(.55), 'rgba(120,230,255,0.24)', w(.14), w(.5), w(.6), w(0), w(.6)], 'Lueur dans l’épaisseur du verre.'),
    c('streak-hi', [w(.42), w(.18), w(.18), w(.4), w(.46), w(0), w(.4)], 'Reflet diagonal du verre, coin haut.'),
    c('streak-lo', [w(.17), w(.06), w(.05), w(.15), w(.2), w(0), w(0)], 'Bandes diagonales du verre.'),
    c('bar-hi', [w(.72), w(.26), w(.24), w(.7), w(.76), w(0), w(.6)], 'Bandeau de titre : haut du reflet.'),
    c('bar-lo', [w(.24), w(.08), w(.07), w(.22), w(.28), w(0), w(.2)], 'Bandeau de titre : juste avant la cassure.'),
    c('halo', [w(.75), 'rgba(0,14,30,0.85)', 'rgba(0,0,0,0.85)', w(.7), w(.75), w(0), w(0)], 'Halo derrière le texte posé sur le décor.'),
    c('plate-hi', ['#ffffff', '#3c6b88', '#555d66', '#ffffff', '#ffffff', '#ffffff', '#ffffff'], 'Plastique neutre : haut.'),
    c('plate-mid', ['#e9f4fc', '#1d4763', '#353b42', '#f1f8e4', '#e6fbfb', '#ffffff', '#f3f6f7'], 'Plastique neutre : avant la cassure.'),
    c('plate-lo', ['#cbe2f2', '#0b2d46', '#15181b', '#d6e8bd', '#bfeaec', '#ffffff', '#e9eef0'], 'Plastique neutre : après la cassure.'),
    c('plate-end', ['#eefaff', '#1f6277', '#2c4148', '#f6ffe2', '#ecffff', '#ffffff', '#f6f9fa'], 'Plastique neutre : lueur du bas.'),
    c('cap-hi', ['#ffffff', '#4b7891', '#6a737d', '#ffffff', '#ffffff', '#ffffff', '#ffffff'], 'Dôme des boutons rotatifs et des billes : haut.'),
    c('cap-lo', ['#a9c4d6', '#0a2a41', '#0d0f11', '#b9cfa0', '#9ed3d8', '#e6e6e2', '#ccd6da'], 'Dôme : bas.'),
    c('chrome', ['#eaf5fc', '#8fc3da', '#7d8791', '#f2f9e6', '#eafdfd', '#17181c', '#ffffff'], 'Bague claire autour du bouton lecture.'),
    c('groove', ['rgba(0,45,90,0.38)', 'rgba(0,8,20,0.7)', '#000000', 'rgba(25,70,0,0.36)', 'rgba(0,60,80,0.36)', '#dcdcd8', '#cdd6da'], 'Gorge des boutons rotatifs.'),
    c('tick', ['#0a63a8', '#b8fff0', '#8df0ff', '#2f7a08', '#006875', '#17181c', '#23303a'], 'Repère des boutons rotatifs.'),
    c('candy-line', [w(.42), w(.3), w(.24), w(.42), w(.5), w(0), w(.4)], 'Filet clair à l’intérieur de la matière.'),
    c('track-1', '#4cc8f7', 'Couleur de piste : aqua.'), c('track-2', '#9fe23c', 'Couleur de piste : lime.'), c('track-3', '#ffa22e', 'Couleur de piste : soleil.'), c('track-4', '#ff8a75', 'Couleur de piste : corail.'),
    c('track-5', '#ff9bd0', 'Couleur de piste : pétale.'), c('track-6', '#b9a8ff', 'Couleur de piste : lavande.'), c('track-7', '#3fdcc4', 'Couleur de piste : lagon.'), c('track-8', '#8fbcff', 'Couleur de piste : azur.'),
  ] },
  type: { fonts: [], families: { sans: 'Frutiger, "Segoe UI", "Open Sans", "Myriad Pro", sans-serif' }, groups: [{ name: 'Texte', family: 'sans', styles: [
    { name: 'display', fontSize: '48px', lineHeight: 1.05, fontWeight: 300, letterSpacing: '-0.02em', sample: 'Bienvenue', usage: 'Démarrage et grands titres. Fin, comme les écrans d’accueil de 2007.' },
    { name: 'title', fontSize: '22px', lineHeight: 1.25, fontWeight: 400, sample: 'Nouveau morceau', usage: 'Titre de fenêtre et de dialogue.' },
    { name: 'heading', fontSize: '15px', lineHeight: 1.35, fontWeight: 600, sample: 'Table de mixage', usage: 'Titre de panneau et d’appareil.' },
    { name: 'body', fontSize: '14px', lineHeight: 1.5, fontWeight: 400, sample: 'Glisse un son ici pour commencer.', usage: 'Texte courant, menus, boutons.' },
    { name: 'label', fontSize: '12px', lineHeight: 1.3, fontWeight: 600, sample: 'Coupure', usage: 'Étiquettes et graduations. Rien en dessous de 12px.' },
    { name: 'readout', fontSize: '28px', lineHeight: 1.1, fontWeight: 300, sample: '12.3.1', usage: 'Chiffres des écrans lcd, en chiffres tabulaires.' },
  ] }] },
  spacing: { tokens: [t('space-1', '4px', 'Entre une icône et son texte.'), t('space-2', '8px', 'Entre contrôles voisins.'), t('space-3', '12px', 'Marge interne d’un petit panneau.'), t('space-4', '16px', 'Marge interne d’un panneau.'), t('space-6', '24px', 'Entre groupes.'), t('space-8', '32px', 'Marge des dialogues.')] },
  radius: { tokens: [t('radius-sm', '5px', 'Pas, notes, clips.'), t('radius-md', '9px', 'Champs, pads, menus.'), t('radius-lg', '16px', 'Panneaux, appareils, dialogues.'), t('radius-pill', '999px', 'Boutons, interrupteurs, badges.')] },
  shadow: { tokens: [
    c('shadow-1', ['0 2px 5px rgba(0,40,85,0.5)', '0 2px 5px rgba(0,6,18,0.7)', '0 2px 5px rgba(0,0,0,0.85)', '0 2px 5px rgba(20,60,0,0.45)', '0 2px 5px rgba(0,60,85,0.5)', 'none', '0 1px 2px rgba(35,48,58,0.2)'], 'Bouton, curseur, clip.'),
    c('shadow-2', ['0 10px 28px rgba(0,40,90,0.42)', '0 10px 28px rgba(0,4,14,0.65)', '0 10px 28px rgba(0,0,0,0.75)', '0 10px 28px rgba(20,60,0,0.4)', '0 10px 28px rgba(0,60,90,0.42)', '0 0 0 rgba(0,0,0,0)', '0 4px 14px rgba(35,48,58,0.13)'], 'Panneau de verre.'),
    c('shadow-3', ['0 18px 48px rgba(0,60,110,0.36)', '0 18px 48px rgba(0,4,12,0.75)', '0 20px 50px rgba(0,0,0,0.85)', '0 18px 48px rgba(40,70,10,0.32)', '0 18px 48px rgba(0,70,100,0.4)', '0 10px 30px rgba(20,21,26,0.24)', '0 16px 40px rgba(35,48,58,0.24)'], 'Menu, dialogue, notification.'),
  ] },
};
