// ---------------------------------------------------------------- Verre liquide
// Un verre épais au bord bombé dévie ce qu'on voit à travers. Pour chaque forme, on calcule la déviation
// (loi de Snell sur un bord arrondi) dans une carte, puis un filtre SVG l'applique au décor derrière l'élément.
// Moteurs sans filtre SVG de fond : l'élément garde le flou simple écrit dans la feuille de style.
const liquid = (() => {
  const can = /Chrome\/|Edg\//.test(navigator.userAgent) && window.CSS?.supports?.('backdrop-filter', 'url(#a)');
  // [sélecteur, épaisseur du bord et déviation en part du petit côté, plafond en px, flou, irisation]
  const KINDS = [
    ['.sl b,.sw b,.fd-c,.xf-r b,.seg-p,.to-p', { b: .5, d: .3, max: 20, blur: .2, chroma: .1 }],
    ['.btn,.ib,.btn-glass,.po,.orb,.split,.pad,.lc-c,.dk span,.stp button,.m-fr.verre', { b: .46, d: .36, max: 26, blur: .6, chroma: .12 }],
    ['.menu,.cmd,.dg-w,.toast,.pv-b,.al', { b: .3, d: .28, max: 26, blur: 7, chroma: .08 }],
    ['.glass', { b: .36, d: .3, max: 40, blur: 0, chroma: 0, panel: true }],
    ['.spl-c,.dz', { b: .36, d: .3, max: 40, blur: 1.6, chroma: 0 }],
  ];
  const ALL = KINDS.map(k => k[0]).join(), NS = 'http://www.w3.org/2000/svg', seen = new Map(), bank = new Map(); let host, n = 0, due = 0, level = 2;

  /** Profil du bord : déviation de 0 (à plat) à 1 (tranche), pour une surface en quart de super-ellipse et un indice de 1,5. */
  const PROFILE = (() => { const f = t => (1 - (1 - t) ** 4) ** .25, a = range(129).map(i => { const t = Math.max(.004, i / 128), s = (f(Math.min(1, t + .002)) - f(t - .002)) / .004, th = Math.atan(s), r = Math.asin(Math.sin(th) / 1.5); return (f(t) + .35) * Math.tan(th - r); }), m = Math.max(...a); return a.map(v => v / m); })();

  const map = (w, h, r, b, zoom, D, [X, Y, pw, ph]) => {
    const k = Math.min(2, 640 / Math.max(pw, ph)), W = Math.max(2, Math.round(pw * k)), H = Math.max(2, Math.round(ph * k)), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H), px = im.data, hw = w / 2, hh = h / 2;
    for (let j = 0, o = 0; j < H; j++) for (let i = 0; i < W; i++, o += 4) {
      const x = X + (i + .5) / k - hw, y = Y + (j + .5) / k - hh, qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r; let nx = 0, ny = 0, d;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); d = r - l; nx = qx / l; ny = qy / l; } else if (qx > qy) { d = r - qx; nx = 1; } else { d = r - qy; ny = 1; }
      const t = clamp(d / b, 0, 1) * 128, q = t | 0, e = t >= 128 ? 0 : PROFILE[q] + (PROFILE[q + 1] - PROFILE[q]) * (t - q);
      // Vers l'intérieur au bord, plus un grossissement d'ensemble pour les loupes.
      const dx = -Math.sign(x) * nx * e * D - x * zoom, dy = -Math.sign(y) * ny * e * D - y * zoom, M = D + zoom * Math.max(hw, hh);
      px[o] = 127.5 + clamp(dx / M, -1, 1) * 127.5; px[o + 1] = 127.5 + clamp(dy / M, -1, 1) * 127.5; px[o + 2] = 128; px[o + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c.toDataURL();
  };
  const filter = (w, h, r, o, part = [0, 0, w, h]) => {
    const m = Math.min(w, h), b = Math.min(m / 2, Math.max(3, Math.min(o.max, m * o.b))), D = Math.min(o.max * .85, m * o.d), zoom = o.zoom ? 1 - 1 / o.zoom : 0, key = [w, h, r, b, D, zoom, o.blur, o.chroma, ...part].map(v => +v.toFixed(2)).join();
    let f = bank.get(key); if (f) { f.use++; return f; }
    if (!host) { host = document.createElementNS(NS, 'svg'); host.setAttribute('aria-hidden', 'true'); host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none'; document.body.append(host); }
    const id = 'fru-lq' + ++n, S = 2 * (D + zoom * Math.max(w, h) / 2), [, , pw, ph] = part, box = `x="0" y="0" width="${pw}" height="${ph}"`;
    const el = document.createElementNS(NS, 'filter'); for (const [k, v] of Object.entries({ id, x: 0, y: 0, width: pw, height: ph, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) el.setAttribute(k, v);
    // Chaque couleur est déviée un peu différemment : c'est ce qui irise le bord. Sans irisation, une seule passe suffit.
    const src = o.blur ? 'b' : 'SourceGraphic', soft = o.blur ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${o.blur}" edgeMode="mirror" result="b"/>` : '', img = `<feImage href="${map(w, h, r, b, zoom, D, part)}" ${box} preserveAspectRatio="none" result="m"/>`;
    const pass = (k, i, row) => `<feDisplacementMap in="${src}" in2="m" scale="${(S * k).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>${row ? `<feColorMatrix values="${row}" result="c${i}"/>` : ''}`;
    el.innerHTML = soft + img + (o.chroma ? `${pass(1 + o.chroma, 0, '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0')}${pass(1, 1, '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0')}${pass(1 - o.chroma, 2, '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0')}<feBlend in="c0" in2="c1" mode="screen" result="d"/><feBlend in="d" in2="c2" mode="screen" result="e"/><feGaussianBlur in="e" stdDeviation=".45"/>` : pass(1));
    host.append(el); f = { id, el, key, use: 1 }; bank.set(key, f); return f;
  };
  const drop = f => { if (f && !--f.use) { f.el.remove(); bank.delete(f.key); } };
  const fit = el => {
    const s = seen.get(el); if (!s) return; const w = el.clientWidth || el.offsetWidth, h = el.clientHeight || el.offsetHeight; if (w < 8 || h < 8) return;
    const R = getComputedStyle(el).borderTopLeftRadius, r = Math.min(R.endsWith('%') ? parseFloat(R) / 100 * Math.min(w, h) : parseFloat(R) || 0, Math.min(w, h) / 2), sig = [w, h, r, JSON.stringify(s.o), level].join();
    if (sig === s.sig) return; s.sig = sig; const old = s.f; s.f = []; R1: {
      if (level < (s.o.panel ? 2 : 1)) { el.style.removeProperty('--lq'); s.rim?.remove(); s.rim = null; break R1; }
      const b = Math.ceil(Math.max(r, Math.min(s.o.max, Math.min(w, h) * s.o.b))), nested = s.o.panel && el.parentElement?.closest('.glass');
      // Grand panneau : le milieu est plat, il ne dévie rien. Seules quatre bandes de bord passent dans le filtre.
      if (s.o.panel && w * h > 6e4 && Math.min(w, h) > b * 2.1) {
        if (!s.rim) { s.rim = document.createElement('span'); s.rim.className = 'rim'; s.rim.setAttribute('aria-hidden', 'true'); s.rim.innerHTML = '<i></i><i></i><i></i><i></i>'; } if (s.rim.parentNode !== el) el.append(s.rim);
        [[0, 0, w, b], [0, h - b, w, b], [0, b, b, h - 2 * b], [w - b, b, b, h - 2 * b]].forEach((q, i) => { const f = filter(w, h, Math.max(1, r), s.o, q), t = s.rim.children[i].style; s.f.push(f); t.cssText = `left:${q[0]}px;top:${q[1]}px;width:${q[2]}px;height:${q[3]}px`; t.borderRadius = [`${r}px ${r}px 0 0`, `0 0 ${r}px ${r}px`, '', ''][i]; t.setProperty('--lq', `url(#${f.id})`); });
        el.style.removeProperty('--lq'); break R1;
      }
      s.rim?.remove(); s.rim = null; if (nested) break R1; // Posé sur un verre déjà flou : rien à dévier.
      s.f.push(filter(w, h, Math.max(1, r), s.o)); el.style.setProperty('--lq', `url(#${s.f[0].id})`);
    }
    old?.forEach(drop);
  };
  const ro = can && new ResizeObserver(es => es.forEach(e => fit(e.target)));
  const add = (el, o) => { if (!can) return; if (seen.has(el)) { seen.get(el).o = o; fit(el); return; } seen.set(el, { o }); ro.observe(el, { box: 'border-box' }); };
  const scan = () => {
    due = 0; for (const [el, s] of seen) if (!el.isConnected) { ro.unobserve(el); s.f?.forEach(drop); seen.delete(el); }
    document.querySelectorAll(ALL).forEach(el => { if (!seen.has(el) && el.closest('.fru-stage,.menu,.toasts,dialog')) add(el, KINDS.find(k => el.matches(k[0]))[1]); });
  };
  const later = () => { due ||= requestAnimationFrame(scan); };
  if (can) ready(() => {
    scan(); new MutationObserver(m => { if (m.some(x => x.addedNodes.length || x.removedNodes.length)) later(); }).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(() => requestAnimationFrame(() => seen.forEach((s, el) => fit(el)))).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  });

  // Qualité automatique : si la machine ne suit pas, les panneaux puis les petites pièces reviennent au flou simple.
  const setLevel = v => { level = v; document.documentElement.dataset.verre = v; seen.forEach((s, el) => fit(el)); };
  let auto = true; const watch = () => { if (!auto || !level || document.hidden) return; const a = []; let t0 = 0; const f = t => { if (t0) a.push(t - t0); t0 = t; if (a.length < 50) return requestAnimationFrame(f); a.sort((x, y) => x - y); if (a[25] > 38 && a[45] < 400) { setLevel(level - 1); setTimeout(watch, 1500); } }; requestAnimationFrame(f); };
  if (can) ready(() => { setTimeout(watch, 2500); addEventListener('resize', () => { clearTimeout(watch.id); watch.id = setTimeout(watch, 2500); }); });

  // La lumière du bord se tourne vers le pointeur, et une lueur le suit dans le verre.
  let last, ev; const light = () => {
    const el = ev.target.closest?.('.glass'); if (last && last !== el) last.style.setProperty('--mo', 0); last = el; if (el) { const r = el.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; el.style.setProperty('--mx', x + 'px'); el.style.setProperty('--my', y + 'px'); el.style.setProperty('--mo', 1); el.style.setProperty('--ra', Math.atan2(y - r.height / 2, x - r.width / 2) * 57.3 + 90 + 'deg'); } ev = null;
  };
  addEventListener('pointermove', e => { if (rm.matches) return; if (!ev) requestAnimationFrame(light); ev = e; }, { passive: true });
  return { can, add, count: () => bank.size, get level() { return level; },
    /** 'auto' (par défaut), ou 2 : tout réfracte, 1 : petites pièces seulement, 0 : flou simple. */
    quality(v) { auto = v === 'auto'; setLevel(auto ? 2 : clamp(v, 0, 2)); if (auto) watch(); } };
})();
G.liquid = liquid;

/** Panneau de verre liquide : entoure n'importe quel contenu. */
def('Glass', class extends Base {
  static p = { depth: 30, frost: 2, iridescence: .12, clear: false };
  build() { this.classList.add('glass', 'gl'); }
  update() { this.classList.toggle('clear', this.clear); liquid.add(this, { b: .5, d: .4, max: this.depth, blur: this.frost, chroma: this.iridescence }); }
});

/** Loupe de verre qu'on attrape et qu'on lance : elle grossit et déforme ce qu'elle survole. */
def('Lens', class extends Base {
  static p = { size: 150, zoom: 1.4, iridescence: .03, x: .5, y: .5, label: 'Loupe', wander: false };
  build() {
    this.innerHTML = `<div class="ln" role="img" tabindex="0" aria-label="${esc(this.label)}"></div>`; const b = this.firstChild; let px, py, vx = 0, vy = 0, held = false, ox, oy, s = 0;
    const room = () => { const p = this.offsetParent || document.body; return [p.clientWidth, p.clientHeight]; };
    const place = () => { const [w, h] = room(); px ??= this.x * w; py ??= this.y * h; const v = Math.hypot(vx, vy), k = clamp(v / 2600, 0, .28); s = lerp(s, k, .3); const a = Math.atan2(vy, vx); b.style.transform = `translate(${px - this.size / 2}px,${py - this.size / 2}px) rotate(${a}rad) scale(${1 + s},${1 - s * .7}) rotate(${-a}rad)${held ? ' scale(1.06)' : ''}`; };
    let mx, my, mt; drag(b, { down: e => { held = true; ox = px; oy = py; vx = vy = 0; mx = e.clientX; my = e.clientY; mt = performance.now(); }, move: (e, r, dx, dy) => { const t = performance.now(), dt = Math.max(8, t - mt) / 1000; vx = lerp(vx, (e.clientX - mx) / dt, .5); vy = lerp(vy, (e.clientY - my) / dt, .5); mx = e.clientX; my = e.clientY; mt = t; px = ox + dx; py = oy + dy; place(); }, up: () => { held = false; } });
    b.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); px += d[0] * 16; py += d[1] * 16; place(); });
    // Glisse, rebond mou sur les bords, et promenade lente quand on ne la tient pas.
    tick(this, (t, dt) => { const [w, h] = room(), m = this.size / 2; if (!held) { px += vx * dt; py += vy * dt; const q = Math.exp(-2.2 * dt); vx *= q; vy *= q; if (px < m) { px = m; vx = Math.abs(vx) * .5; } if (px > w - m) { px = Math.max(m, w - m); vx = -Math.abs(vx) * .5; } if (py < m) { py = m; vy = Math.abs(vy) * .5; } if (py > h - m) { py = Math.max(m, h - m); vy = -Math.abs(vy) * .5; } if (this.wander && Math.hypot(vx, vy) < 40) { px += Math.cos(t * .5) * 34 * dt; py += Math.sin(t * .83) * 26 * dt; } } else { vx *= .9; vy *= .9; } place(); });
    place();
  }
  update() { const b = this.firstChild; b.style.width = b.style.height = this.size + 'px'; liquid.add(b, { b: .24, d: .13, max: 60, blur: 0, chroma: this.iridescence, zoom: this.zoom }); }
});
