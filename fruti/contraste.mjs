// node contraste.mjs : vérifie les paires texte/fond et contrôle/fond dans chaque style, matière et décor compris.
import T, { MATTER } from './src/tokens.mjs';
// Teintes extrêmes et médiane des décors, relevées sur les images réduites : telles quelles, puis après le flou saturé du verre.
const SCENE = {
  aero: [['#497c16', '#81bb80', '#e5eaed'], ['#328900', '#00c3ff', '#e2ebf0']], aqua: [['#0797c2', '#19ccda', '#d1eceb'], ['#00ade3', '#00e1ff', '#bef1ef']],
  aurora: [['#032f4a', '#0a6898', '#31c9d5'], ['#003462', '#0076bc', '#00e4ec']], eco: [['#307d0f', '#68b638', '#f6fcce'], ['#0b8e00', '#50c50a', '#f5ffa0']],
  noir: [['#060b0e', '#0d3245', '#515a78'], ['#030c11', '#203342', '#006692']], zen: [['#cad4d8', '#f4f6f8', '#ffffff'], ['#c4d5dc', '#f3f6fa', '#ffffff']],
};
const P = s => { if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)).concat(1); return s.match(/[\d.]+/g).map(Number); };
const over = (a, b, k = 1) => { const t = a[3] * k; return [0, 1, 2].map(i => a[i] * t + b[i] * (1 - t)).concat(1); };
const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = v => 255 * Math.min(1, Math.max(0, v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
const L = c => { const f = c.slice(0, 3).map(lin); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
const C = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
// oklch(from c L c calc(h - dh)), comme dans fruti.css
const deep = (c, l, dh, M) => {
  if (l === 'l') return c; const [r, g, b] = c.slice(0, 3).map(lin);
  const m = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]].map(k => Math.cbrt(k[0] * r + k[1] * g + k[2] * b));
  let A = 1.9779984951 * m[0] - 2.428592205 * m[1] + .4505937099 * m[2], B = .0259040371 * m[0] + .7827717662 * m[1] - .808675766 * m[2]; let h = (Math.atan2(B, A) * 180 / Math.PI + 360) % 360; const q = Math.hypot(A, B) * M.cm, W = Math.max(0, Math.min(h - 40, 110 - h)) * M.wm; if (dh === null) { l += W * .0015; h -= W * .6; } else h -= dh; h *= Math.PI / 180; A = q * Math.cos(h); B = q * Math.sin(h);
  const [x, y, z] = [l + .3963377774 * A + .2158037573 * B, l - .1055613458 * A - .0638541728 * B, l - .0894841775 * A - 1.291485548 * B].map(v => v ** 3);
  return [4.0767416621 * x - 3.3077115913 * y + .2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - .3413193965 * z, -.0041960863 * x - .7034186147 * y + 1.707614701 * z].map(gam).concat(1);
};
let bad = 0, n = 0;
for (const { id } of T.color.themes) {
  const v = k => P(T.color.tokens.find(t => t.name === k).value[id]), M = MATTER[id];
  const [raw, blur] = (SCENE[id] || [[], []]).map(a => a.map(P)); if (!raw.length) { raw.push(v('sky-top'), v('sky-low')); blur.push(...raw); }
  // Le texte sur verre garde le halo du décor : compté pour moitié.
  const dim = s => s.slice(0, 3).map(x => Math.min(255, x * M.lum)).concat(1);
  const glass = blur.flatMap(s => [over(v('glass-hi'), dim(s)), over(v('glass-lo'), dim(s))]).map(g => over(v('halo'), g, .5)), half = g => over(v('halo'), g, .5),
    frost = blur.flatMap(s => [M.fa / 100, Math.min(M.fa / 100, id === 'metro' ? 1 : .4)].map(k => over(v('surface'), over(v('glass-lo'), dim(s)), k))),
    gel = blur.flatMap(s => ['plate-hi', 'plate-mid', 'plate-lo', 'plate-end'].map((k, i) => half(over(v(k), dim(s), [.74, .46, .38, .66][i])))), wells = blur.flatMap(s => ['well', 'well-deep'].map((k, i) => half(over(v(k), over(v('glass-lo'), dim(s)), [.58, .78][i])))),
    flat = [v('surface'), v('plate-hi'), v('plate-mid'), v('plate-lo'), ...frost, ...gel, ...wells], open = raw.map(s => over(v('halo'), s));
  // Le texte d'un bouton couvre le milieu : corps nu en bas, corps + fin de reflet en haut.
  // Corps coloré : 74 % sur le décor assombri par `gl` (boutons), 96 % sur le verre clair (étiquettes, pas), 97 % sur le dépoli (clips).
  const candy = k => { const c = v(k), D = k === 'warn-500' ? deep(c, M.dw, M.dh, M) : deep(c, M.dl, null, M); const solid = id === 'metro' ? 1 : 0, bodies = [...blur.map(s => over(D, s.slice(0, 3).map(x => Math.min(255, x * M.gl)).concat(1), solid || .74)), ...glass.map(g => over(D, g, solid || .96)), ...frost.map(g => over(D, g, solid || .97))]; return bodies.flatMap(d => [d, over(v('gloss-lo'), over(c.slice(0, 3).concat(.1), d))]); };
  const lcd = [v('lcd'), over([255, 255, 255, .15], v('lcd'))];
  const t = (what, fg, bgs, min) => { let w = 99, at; for (const b of bgs) { const r = C(over(fg, b), b); if (r < w) { w = r; at = b; } } n += bgs.length; if (w < min) { bad++; console.log(id.padEnd(7), what.padEnd(26), w.toFixed(2), '<', min, 'sur', at.slice(0, 3).map(Math.round).join()); } };
  t('ink', v('ink'), [...glass, ...flat, v('well-deep')], 4.5); t('ink / décor + halo', v('ink'), open, 4.5); t('ink-muted', v('ink-muted'), [...glass, ...flat], 4.5);
  for (const k of ['accent-500', 'go-500', 'warn-500', 'stop-500', ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => 'track-' + i)]) t('on-candy / ' + k, v('on-candy'), candy(k), 4.5);
  for (const k of ['accent-700', 'go-700', 'warn-700', 'stop-700']) t(k, v(k), [...glass, v('surface'), v('well')], 4.5);
  t('lcd-ink', v('lcd-ink'), lcd, 4.5); t('lcd-dim', v('lcd-dim'), lcd, 4.5);
  t('line', v('line'), [v('surface')], 3); t('focus', v('focus'), [...glass, ...flat, ...open], 3); t('tick', v('tick'), [v('cap-hi'), v('cap-lo')], 3);
}
console.log(n, 'paires,', bad, 'insuffisantes'); process.exitCode = bad ? 1 : 0;
