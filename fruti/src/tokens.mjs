// Source unique des valeurs. build.mjs en tire tokens.json et tokens.css.
// Un style de la famille Frutiger = une colonne. Tout ce qui distingue les matières
// (brillance, verre, reflet, relief) passe par des tokens : les composants n'en savent rien.
export const THEMES = [['aero', 'Frutiger Aero'], ['aurora', 'Aurora (nuit)'], ['noir', 'Aero Noir'], ['eco', 'Frutiger Eco'], ['aqua', 'Aqua marin'], ['metro', 'Frutiger Metro'], ['zen', 'Technozen']];
const c = (name, v, usage) => ({ name, usage, value: Object.fromEntries(THEMES.map(([id], i) => [id, Array.isArray(v) ? v[i] : v])) });
const t = (name, value, usage) => ({ name, value, usage });
const w = a => `rgba(255,255,255,${a})`;

export default {
  name: 'Fruti', version: 1,
  color: { themes: THEMES.map(([id, name]) => ({ id, name })), tokens: [
    c('sky-top', ['#7fd0f7', '#031425', '#24282e', '#a5dbf0', '#62d3e6', '#ffffff', '#eef2f3'], 'Haut du décor derrière l’interface.'),
    c('sky-mid', ['#c4ebfd', '#07304f', '#131518', '#e2f4d6', '#84e2e8', '#f6f6f4', '#f9fafa'], 'Milieu du décor.'),
    c('sky-low', ['#effaf0', '#0a4852', '#08090a', '#f7f4dd', '#dcfcf4', '#ebebe8', '#dde4e6'], 'Bas du décor.'),
    c('land-hi', ['#a6e34a', '#1f7d63', '#434a53', '#b4dd6a', '#1cc2d0', '#a4d916', '#d5dcdf'], 'Premier plan éclairé du décor : herbe, eau, ruban, galet.'),
    c('land-lo', ['#3f9f2a', '#082f33', '#0b0c0e', '#4e8f2c', '#026a86', '#ff5fa8', '#aebac0'], 'Premier plan à l’ombre.'),
    c('ink', ['#07304a', '#eaf8ff', '#f1f5f8', '#1f3a14', '#003a47', '#17181c', '#23303a'], 'Texte principal sur glass et surface.'),
    c('ink-muted', ['#2f566f', '#c2dfee', '#bfcad4', '#435c36', '#17535f', '#4c4f58', '#4d5c66'], 'Texte secondaire sur glass et surface.'),
    c('on-candy', ['#042a42', '#042a34', '#06121a', '#17300a', '#00303b', '#14151a', '#17242c'], 'Texte et icônes posés sur une matière bonbon (accent, go, warn, stop, pistes).'),
    c('surface', ['#f4fbff', '#0b2c45', '#17191d', '#fbfdf4', '#effdfb', '#ffffff', '#fdfefe'], 'Fond plein : menus, champs, dialogues.'),
    c('glass-hi', [w(.86), 'rgba(120,200,240,0.17)', 'rgba(84,93,104,0.58)', 'rgba(255,255,248,0.9)', w(.84), '#ffffff', w(.95)], 'Haut du dégradé de verre.'),
    c('glass-lo', ['rgba(232,247,255,0.62)', 'rgba(12,54,86,0.62)', 'rgba(14,16,19,0.88)', 'rgba(238,247,220,0.8)', 'rgba(214,248,246,0.66)', '#ffffff', 'rgba(240,244,245,0.85)'], 'Bas du dégradé de verre.'),
    c('glass-line', [w(.95), 'rgba(170,226,255,0.38)', w(.24), w(.95), w(.95), '#d5d5d0', '#ffffff'], 'Arête lumineuse du verre.'),
    c('line', ['#5b8ba8', '#6fa6c4', '#7d8894', '#6f8b57', '#3b8f9c', '#85868c', '#7a8992'], 'Bordure des contrôles, 3:1 sur surface.'),
    c('hairline', ['rgba(7,70,110,0.18)', 'rgba(170,226,255,0.18)', w(.12), 'rgba(50,90,20,0.18)', 'rgba(0,90,105,0.2)', 'rgba(20,21,26,0.14)', 'rgba(35,48,58,0.13)'], 'Séparateurs et grilles.'),
    c('well', ['#d8ecf7', '#061f34', '#0a0b0d', '#e1edcf', '#c9eeec', '#ececea', '#e6ebed'], 'Creux : rails, cellules vides.'),
    c('well-deep', ['#b9dcee', '#03121f', '#000000', '#c3d8a8', '#9fdcdc', '#dcdcd8', '#cdd6da'], 'Ombre au bord haut des creux.'),
    c('hover', ['rgba(43,188,245,0.2)', 'rgba(70,230,200,0.18)', 'rgba(25,211,245,0.18)', 'rgba(124,201,58,0.22)', 'rgba(34,211,208,0.22)', 'rgba(25,191,232,0.18)', 'rgba(134,191,212,0.24)'], 'Survol d’une ligne ou d’un élément de menu.'),
    c('accent-300', ['#9be8ff', '#b0ffec', '#7df0ff', '#c9f29a', '#a8fff4', '#19bfe8', '#cfe6ef'], 'Lumière au bas des bonbons accent.'),
    c('accent-500', ['#2bbcf5', '#46e6c8', '#19d3f5', '#7cc93a', '#22d3d0', '#19bfe8', '#86bfd4'], 'Accent principal : action, valeur, sélection. Texte on-candy dessus.'),
    c('accent-700', ['#00527f', '#7ffbe6', '#6fe6fb', '#2a6006', '#00545f', '#00708c', '#2b6177'], 'Accent en texte ou en trait sur glass et surface.'),
    c('go-300', ['#d8f988', '#c8ffb0', '#d6ff9b', '#aee3ff', '#dcfb9a', '#a4d916', '#d9efc4'], 'Lumière au bas des bonbons go.'),
    c('go-500', ['#97de2b', '#8df06a', '#9cf22e', '#57bdf0', '#a5e34a', '#a4d916', '#a9cf86'], 'Lecture en cours, actif, réussi.'),
    c('go-700', ['#2f6b00', '#b9ff9c', '#bdf76b', '#0a5580', '#325e00', '#4c6a00', '#44682a'], 'Réussite en texte sur glass et surface.'),
    c('warn-500', ['#ffc02e', '#ffd45c', '#ffb52b', '#f7c440', '#ffcf6b', '#ff9d1c', '#e9c989'], 'Solo, attention, en attente.'),
    c('warn-700', ['#7a5200', '#ffe08a', '#ffcb66', '#735000', '#7a5000', '#8a4b00', '#6f5420'], 'Attention en texte sur glass et surface.'),
    c('stop-500', ['#ff7d68', '#ff86a8', '#ff6b5c', '#f08a5f', '#ff8f80', '#ff5fa8', '#e79a90'], 'Enregistrement, saturation, suppression.'),
    c('stop-700', ['#981a08', '#ffb8cc', '#ffb3aa', '#9c3510', '#941d14', '#b01063', '#93362a'], 'Erreur en texte sur glass et surface.'),
    c('focus', ['#003f73', '#ffffff', '#ffffff', '#1d4a00', '#004a55', '#17181c', '#1d4a60'], 'Anneau de focus, plein, 3:1 partout.'),
    c('lcd', ['#04243a', '#021322', '#050607', '#14290e', '#013641', '#17181c', '#1d2a31'], 'Fond des écrans et des courbes. Sombre dans tous les styles.'),
    c('lcd-ink', ['#b4f4ff', '#b9ffef', '#8df0ff', '#d9f7b0', '#b5fff6', '#ffffff', '#e6f3f7'], 'Texte et tracé sur lcd.'),
    c('lcd-dim', ['#7fb4cc', '#7fc0b8', '#8a99a5', '#9dbb83', '#7cc4c8', '#a9aab2', '#9fb3bc'], 'Graduations et texte secondaire sur lcd.'),
    c('lcd-grid', ['rgba(140,220,255,0.16)', 'rgba(140,255,225,0.14)', w(.1), 'rgba(200,240,150,0.15)', 'rgba(150,250,245,0.17)', w(.12), w(.1)], 'Grille sur lcd.'),
    c('gloss-hi', [w(.88), w(.74), w(.62), w(.78), w(.94), w(0), w(.6)], 'Reflet : bord haut. Nul en Metro, qui est à plat.'),
    c('gloss-lo', [w(.3), w(.22), w(.13), w(.26), w(.34), w(0), w(.24)], 'Reflet : juste avant la cassure à 48 %.'),
    c('candy-glow', [w(.55), w(.45), w(.36), w(.5), w(.7), w(0), w(.28)], 'Lumière qui remonte du bas de la matière.'),
    c('candy-edge', ['rgba(0,48,92,0.3)', 'rgba(0,20,40,0.34)', 'rgba(0,0,0,0.3)', 'rgba(30,70,0,0.32)', 'rgba(0,70,90,0.36)', 'rgba(0,0,0,0)', 'rgba(35,48,58,0.2)'], 'Assombrit bord et cassure de la matière.'),
    c('track-1', '#4cc8f7', 'Couleur de piste : aqua.'), c('track-2', '#9fe23c', 'Couleur de piste : lime.'), c('track-3', '#ffc53d', 'Couleur de piste : soleil.'), c('track-4', '#ff8a75', 'Couleur de piste : corail.'),
    c('track-5', '#ff9bd0', 'Couleur de piste : pétale.'), c('track-6', '#b9a8ff', 'Couleur de piste : lavande.'), c('track-7', '#3fdcc4', 'Couleur de piste : lagon.'), c('track-8', '#8fbcff', 'Couleur de piste : azur.'),
  ] },
  type: { fonts: [], families: { sans: '"Open Sans", "Segoe UI", Frutiger, "Myriad Pro", sans-serif' }, groups: [{ name: 'Texte', family: 'sans', styles: [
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
    c('shadow-1', ['0 1px 3px rgba(0,60,100,0.32)', '0 1px 3px rgba(0,8,20,0.6)', '0 1px 3px rgba(0,0,0,0.8)', '0 1px 3px rgba(40,70,10,0.3)', '0 1px 4px rgba(0,80,100,0.34)', 'none', '0 1px 2px rgba(35,48,58,0.2)'], 'Bouton, curseur, clip.'),
    c('shadow-2', ['0 6px 18px rgba(0,70,120,0.24)', '0 6px 18px rgba(0,8,20,0.55)', '0 8px 22px rgba(0,0,0,0.7)', '0 6px 18px rgba(50,80,20,0.2)', '0 8px 22px rgba(0,80,110,0.28)', '0 0 0 rgba(0,0,0,0)', '0 4px 14px rgba(35,48,58,0.13)'], 'Panneau de verre.'),
    c('shadow-3', ['0 18px 48px rgba(0,60,110,0.36)', '0 18px 48px rgba(0,4,12,0.75)', '0 20px 50px rgba(0,0,0,0.85)', '0 18px 48px rgba(40,70,10,0.32)', '0 18px 48px rgba(0,70,100,0.4)', '0 10px 30px rgba(20,21,26,0.24)', '0 16px 40px rgba(35,48,58,0.24)'], 'Menu, dialogue, notification.'),
  ] },
};
