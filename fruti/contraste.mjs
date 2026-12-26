// node contraste.mjs : vérifie les paires texte/fond et contrôle/fond dans chaque style, relief compris.
import T from './src/tokens.mjs';
const P = s => { if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)).concat(1); return s.match(/[\d.]+/g).map(Number); };
const over = (a, b, k = 1) => { const t = a[3] * k; return [0, 1, 2].map(i => a[i] * t + b[i] * (1 - t)).concat(1); };
const L = c => { const f = c.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
const C = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
let bad = 0, n = 0;
for (const { id } of T.color.themes) {
  const v = k => P(T.color.tokens.find(t => t.name === k).value[id]);
  const skies = ['sky-top', 'sky-mid', 'sky-low'].map(v), glass = skies.flatMap(s => [over(v('glass-hi'), s), over(v('glass-lo'), s)]), flat = [v('surface'), v('well')];
  const candy = k => { const c = v(k); return [c, over(v('candy-edge'), c, .5), over(v('gloss-lo'), c)]; };
  const lcd = [v('lcd'), over([255, 255, 255, .1], v('lcd'))];
  const t = (what, fg, bgs, min) => { for (const b of bgs) { n++; const r = C(over(fg, b), b); if (r < min) { bad++; console.log(id.padEnd(7), what.padEnd(26), r.toFixed(2), '<', min); break; } } };
  t('ink', v('ink'), [...skies, ...glass, ...flat, v('well-deep')], 4.5); t('ink-muted', v('ink-muted'), [...glass, ...flat], 4.5);
  for (const k of ['accent-500', 'go-500', 'warn-500', 'stop-500', 'accent-300', 'go-300', ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => 'track-' + i)]) t('on-candy / ' + k, v('on-candy'), candy(k), 4.5);
  for (const k of ['accent-700', 'go-700', 'warn-700', 'stop-700']) t(k, v(k), [...glass, ...flat], 4.5);
  t('accent-700 / ciel', v('accent-700'), skies, 4.5); t('stop-700 / ciel', v('stop-700'), skies, 4.5);
  t('lcd-ink', v('lcd-ink'), lcd, 4.5); t('lcd-dim', v('lcd-dim'), lcd, 4.5);
  t('line', v('line'), [v('surface')], 3); t('focus', v('focus'), [...skies, ...glass, ...flat], 3);
}
console.log(n, 'paires,', bad, 'insuffisantes'); process.exitCode = bad ? 1 : 0;
