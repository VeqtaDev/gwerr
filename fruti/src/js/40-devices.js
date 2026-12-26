// ================================================================ Instruments et effets
/** Poignées communes aux courbes : trouve la plus proche, la fait briller, la déplace. */
const handles = (el, host, pts, move, paint) => {
  let i = -1; el.hot = -1; const f = (e, r) => [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  const near = (e, r, max) => { let b = -1, d = max; pts(r.width, r.height).forEach(([x, y], k) => { const q = Math.hypot(x - e.clientX + r.left, y - e.clientY + r.top); if (q < d) { d = q; b = k; } }); return b; };
  const done = () => el.emit('change', { ...el._v });
  drag(host, { down: (e, r) => { i = near(e, r, 1e9); el.hot = i; move(i, ...f(e, r)); paint(); }, move: (e, r) => { move(i, ...f(e, r)); paint(); }, up: done });
  host.addEventListener('pointermove', e => { if (e.buttons) return; const k = near(e, host.getBoundingClientRect(), 26); if (k !== el.hot) { el.hot = k; paint(); } });
  host.addEventListener('pointerleave', () => { if (!host.classList.contains('dragging') && el.hot >= 0) { el.hot = -1; paint(); } });
  host.tabIndex = 0;
  host.addEventListener('keydown', e => {
    const w = host.clientWidth, h = host.clientHeight, P = pts(w, h), d = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.03], ArrowDown: [0, .03] }[e.key];
    if (!d && e.key !== ' ') return; e.preventDefault();
    if (e.key === ' ' || el.hot < 0) el.hot = (el.hot + 1) % P.length; else { const p = P[el.hot]; move(el.hot, clamp(p[0] / w + d[0], 0, 1), clamp(p[1] / h + d[1], 0, 1)); done(); }
    paint();
  });
};
const knobDot = (g, x, y, hot, C) => {
  if (hot) { g.globalAlpha = .3; g.beginPath(); g.arc(x, y, 17, 0, TAU); g.fillStyle = C; g.fill(); g.globalAlpha = 1; }
  g.beginPath(); g.arc(x, y, hot ? 9 : 7, 0, TAU); const q = g.createRadialGradient(x - 2, y - 4, 1, x, y, 10); q.addColorStop(0, '#fff'); q.addColorStop(1, C); g.fillStyle = q; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
};
const ms = s => s < 1 ? Math.round(s * 1000) + ' ms' : s.toFixed(2).replace('.', ',') + ' s';
const hz = f => f < 1000 ? Math.round(f) + ' Hz' : (f / 1000).toFixed(f < 1e4 ? 2 : 1).replace('.', ',') + ' kHz';
const f2x = f => Math.log(f / 20) / Math.log(1000), x2f = x => 20 * 1000 ** x;
const read = L => `<div class="rdt">${L.map(l => `<span><small>${l}</small><b></b></span>`).join('')}</div>`;
const setRead = (el, V) => el.$$('.rdt b').forEach((b, i) => b.textContent = V[i]);
const axHz = `<div class="ax">${[50, 200, 1000, 5000, 15000].map(f => `<s style="left:${pct(f2x(f))}">${f < 1000 ? f : f / 1000 + 'k'}</s>`).join('')}</div>`;

def('Envelope', class extends Base {
  static p = { attack: .12, decay: .3, sustain: .6, release: .5, max: 2 };
  build() {
    this.innerHTML = `<div class="dv lcd" aria-label="Enveloppe" role="application"></div>${read(['Attaque', 'Déclin', 'Maintien', 'Relâche'])}`;
    const h = this.firstChild, m = this.max, sq = v => Math.sqrt(v / m) * .27;
    const P = (w, H) => { const a = sq(this.attack) * w, d = a + sq(this.decay) * w, s = d + w * .16, y = 12 + (1 - this.sustain) * (H - 24); return [[a, 12], [d, y], [s + sq(this.release) * w, H - 12], [s, y]]; };
    this.ph = -1;
    const c = this.c = canvas(h, (g, w, H) => {
      grid(g, w, H, 8, 4); const p = P(w, H), C = col('accent-500'), S = [[0, H - 12, p[0]], [...p[0], p[1]], [...p[1], p[3]], [...p[3], p[2]]];
      curve(g, w, H, x => { x *= w; for (const [x0, y0, [x1, y1]] of S) if (x <= x1) { const t = clamp((x - x0) / (x1 - x0 || 1), 0, 1); return y0 + (y1 - y0) * (1 - (1 - t) ** 2.4); } return H - 12; }, C, true, 220);
      if (this.ph >= 0) { g.fillStyle = col('go-300'); g.fillRect(this.ph * w - 1, 0, 2, H); }
      p.slice(0, 3).forEach((q, i) => knobDot(g, q[0], q[1], this.hot === i, C));
    });
    handles(this, h, (w, H) => P(w, H).slice(0, 3), (i, x, y) => {
      const v = z => clamp((z / .27) ** 2 * m, .001, m), V = this._v, H = h.clientHeight;
      if (i === 0) V.attack = v(Math.max(0, x)); if (i === 1) { V.decay = v(Math.max(0, x - sq(V.attack))); V.sustain = clamp(1 - (y * H - 12) / (H - 24), 0, 1); } if (i === 2) V.release = v(Math.max(0, x - sq(V.attack) - sq(V.decay) - .16));
      this.update(); this.emit('input', { ...V });
    }, () => c.paint());
    tick(this, (t, dt) => { if (this.ph < 0) return; this.ph += dt / 1.6; if (this.ph > 1) this.ph = -1; c.paint(); }, false);
  }
  /** Montre le trajet d'une note. */
  trigger() { this.ph = 0; }
  update() { setRead(this, [ms(this.attack), ms(this.decay), Math.round(this.sustain * 100) + ' %', ms(this.release)]); this.c.paint(); }
});
def('Eq', class extends Base {
  static p = { demo: false, bands: [{ f: 60, g: 4, q: .7 }, { f: 320, g: -5, q: 1.4 }, { f: 2400, g: 3, q: 1 }, { f: 9000, g: 5, q: .7 }] };
  build() {
    this.innerHTML = `<div class="dv lcd tall" role="application" aria-label="Égaliseur. Glisser une bande, molette pour sa largeur, double clic pour la remettre à zéro.">${axHz}</div>${read(['Bande', 'Fréquence', 'Gain', 'Largeur'])}`;
    const h = this.firstChild, C = i => col('track-' + [1, 7, 3, 5][i % 4]), n = this.bands.length, Y = (v, H) => H / 2 - v / 18 * (H / 2 - 10); let T = 2;
    const one = (b, i, x) => { const d = (x - f2x(b.f)) * 10; return i === 0 || i === n - 1 ? b.g / (1 + Math.exp((i ? -d : d) * 2.6)) : b.g * Math.exp(-(d ** 2) * b.q * .9); }, sum = x => this.bands.reduce((s, b, i) => s + one(b, i, x), 0);
    const c = this.c = canvas(h, (g, w, H) => {
      grid(g, w, H, 10, 6);
      if (this.demo) { g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= 120; i++) { const x = i / 120; g.lineTo(x * w, H - simFreq(T, x) * H * .62 * 10 ** (sum(x) / 40)); } g.lineTo(w, H); g.fillStyle = col('lcd-dim'); g.globalAlpha = .32; g.fill(); }
      this.bands.forEach((b, i) => { g.beginPath(); g.moveTo(0, H / 2); for (let k = 0; k <= 90; k++) g.lineTo(k / 90 * w, Y(one(b, i, k / 90), H)); g.lineTo(w, H / 2); g.fillStyle = C(i); g.globalAlpha = this.hot === i ? .42 : .2; g.fill(); }); g.globalAlpha = 1;
      curve(g, w, H, x => Y(sum(x), H), col('lcd-ink'), false, 200); this.bands.forEach((b, i) => knobDot(g, f2x(b.f) * w, Y(b.g, H), this.hot === i, C(i)));
    });
    handles(this, h, (w, H) => this.bands.map(b => [f2x(b.f) * w, Y(b.g, H)]), (i, x, y) => { const b = this.bands[i], H = h.clientHeight; b.f = clamp(x2f(x), 20, 20000); b.g = clamp((H / 2 - y * H) / (H / 2 - 10) * 18, -18, 18); this.sel = i; this.info(); this.emit('input', { bands: this.bands }); }, () => { if (this.hot >= 0) this.sel = this.hot; this.info(); c.paint(); });
    h.addEventListener('wheel', e => { if (this.hot < 0) return; e.preventDefault(); const b = this.bands[this.hot]; b.q = clamp(b.q * (e.deltaY < 0 ? 1.12 : .89), .2, 8); this.update(); this.emit('input', { bands: this.bands }); }, { passive: false });
    h.addEventListener('dblclick', () => { if (this.hot >= 0) { this.bands[this.hot].g = 0; this.update(); this.emit('change', { bands: this.bands }); } });
    tick(this, t => { T = t; if (this.demo) c.paint(); });
  }
  info() { const i = this.sel ?? 1, b = this.bands[i]; setRead(this, [String(i + 1), hz(b.f), fmt(b.g, { decimals: 1, unit: 'dB' }), b.q.toFixed(2).replace('.', ',')]); }
  update() { this.info(); this.c.paint(); }
});
const WAVES = { Sinus: x => Math.sin(x * TAU), Triangle: x => 1 - 4 * Math.abs((x + .25) % 1 - .5), Scie: x => 1 - 2 * (x % 1), Carré: x => x % 1 < .5 ? .9 : -.9, Bruit: x => Math.sin(x * 997) * Math.cos(x * 313) };
def('Oscillator', class extends Base {
  static p = { wave: 'Scie', warp: 0 };
  build() {
    const W = Object.keys(WAVES); this.innerHTML = `<div class="dv lcd" aria-hidden="true"></div><div class="os" role="radiogroup" aria-label="Forme d’onde">${W.map(w => `<button type="button" role="radio" class="tg accent" data-w="${w}" aria-label="${w}" title="${w}"><svg viewBox="0 0 32 18" aria-hidden="true"><path d="M${range(33).map(i => `${i} ${(9 - WAVES[w](i / 32 * .999) * 7).toFixed(1)}`).join('L')}"/></svg></button>`).join('')}</div>`;
    let a = WAVES[this.wave], b = a, k = 1, ph = 0; this.go = w => { const f = a, g = b, q = k; a = q >= 1 ? g : x => lerp(f(x), g(x), q); b = WAVES[w]; k = rm.matches ? 1 : 0; };
    const c = this.c = canvas(this.firstChild, (g, w, h) => { grid(g, w, h, 8, 4); const f = x => { const y = (x % 1) ** (1 + this.warp * 2); return k >= 1 ? b(y) : lerp(a(y), b(y), k); }; curve(g, w, h, x => h / 2 - f(x * 2 + ph) * h * .36, col('accent-500'), false, 260); });
    tick(this, (t, dt) => { ph = (ph + dt * .12) % 1; if (k < 1) k = Math.min(1, k + dt * 5); c.paint(); });
    this.onclick = e => { const q = e.target.closest('button'); if (q) { this.put('wave', q.dataset.w, 'change'); A.note(57, .5, { Triangle: 'triangle', Scie: 'sawtooth', Carré: 'square' }[this.wave] || 'sine', .3); } }; rove(this, 'button');
  }
  update(k) { this.$$('button').forEach(b => { const on = b.dataset.w === this.wave; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }); if (k === 'wave') { this.go(this.wave); this.c.paint(); } }
});
def('Filter', class extends Base {
  static p = { cutoff: 1400, resonance: .45, type: 'Passe-bas', demo: false };
  build() {
    const T = ['Passe-bas', 'Passe-bande', 'Passe-haut']; this.innerHTML = `<div class="dv lcd" role="application" aria-label="Filtre"></div><fru-segmented label="Type de filtre" value="${T.indexOf(this.type)}" options='${JSON.stringify(T)}'></fru-segmented>${read(['Coupure', 'Résonance'])}`;
    const seg = this.$('fru-segmented'), h = this.firstChild; seg.addEventListener('change', e => { e.stopPropagation(); this.put('type', T[seg.value], 'change'); }); let tt = 2;
    const res = x => { const d = (x - f2x(this.cutoff)) * 10, k = T.indexOf(this.type), a = Math.abs(d); return (k === 0 ? (d > 0 ? -(a ** 1.25) * 9 : 0) : k === 2 ? (d < 0 ? -(a ** 1.25) * 9 : 0) : -(a ** 1.2) * 8) + this.resonance * 13 * Math.exp(-(d ** 2) * 3); }, Y = (v, H) => clamp(H * .38 - v / 30 * H * .7, -4, H + 4);
    const c = this.c = canvas(h, (g, w, H) => { grid(g, w, H, 10, 4); if (this.demo) { g.fillStyle = col('lcd-dim'); g.globalAlpha = .35; const n = 48; for (let i = 0; i < n; i++) { const x = i / n, v = simFreq(tt, x) * 10 ** (Math.min(0, res(x)) / 26); g.fillRect(x * w + 1, H - v * H * .7, w / n - 2, H); } g.globalAlpha = 1; } curve(g, w, H, x => Y(res(x), H), col('accent-500'), true, 220); knobDot(g, f2x(this.cutoff) * w, Y(this.resonance * 13, H), this.hot === 0, col('accent-500')); });
    handles(this, h, (w, H) => [[f2x(this.cutoff) * w, Y(this.resonance * 13, H)]], (i, x, y) => { this._v.cutoff = clamp(x2f(x), 20, 20000); this._v.resonance = clamp((.38 - y) / .7 * 30 / 13, 0, 1); this.update(); this.emit('input', { ...this._v }); }, () => c.paint());
    tick(this, t => { tt = t; if (this.demo) c.paint(); });
  }
  update() { setRead(this, [hz(this.cutoff), Math.round(this.resonance * 100) + ' %']); this.c.paint(); }
});
def('Lfo', class extends Base {
  static p = { rate: .6, depth: .7, wave: 'Sinus' };
  build() {
    this.innerHTML = `<div class="lf"><div class="dv lcd" aria-hidden="true"></div><div class="lf-k"><fru-knob size="48" min="0.05" max="8" value="${this.rate}" label="Vitesse" unit="Hz" decimals="2"></fru-knob><fru-knob size="48" value="${this.depth * 100}" label="Force" unit="%"></fru-knob><button type="button" class="ib btn-glass"></button></div></div>`;
    let ph = 0; const W = ['Sinus', 'Triangle', 'Scie', 'Carré'], [r, d] = this.$$('fru-knob');
    this.addEventListener('input', e => { if (e.target === this) return; e.stopPropagation(); this.rate = r.value; this.depth = d.value / 100; this.emit('input', { ...this._v }); });
    this.$('button').onclick = () => this.put('wave', W[(W.indexOf(this.wave) + 1) % 4], 'change');
    const c = canvas(this.$('.dv'), (g, w, h) => { grid(g, w, h, 6, 4); const f = x => h / 2 - WAVES[this.wave](x * 2 % 1) * this.depth * h * .38, C = col('track-6'), x = ph % 1 * .5 + .25; curve(g, w, h, f, C, true); knobDot(g, x * w, f(x), true, C); });
    tick(this, (t, dt) => { ph += dt * this.rate; c.paint(); });
  }
  update() { const b = this.$('button'); aria(b, { 'aria-label': 'Forme : ' + this.wave, title: 'Forme : ' + this.wave }); b.innerHTML = `<svg class="fru-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M${range(19).map(i => `${i + 3} ${(12 - WAVES[this.wave](i / 18 * .999) * 7).toFixed(1)}`).join('L')}"/></svg>`; }
});
def('SampleEditor', class extends Base {
  static p = { name: 'Vinyle_craquant.wav', seconds: 3.2, start: .06, end: .82, fadeIn: .05, fadeOut: .18, playing: false, seed: 4 };
  build() {
    const v = simWave(this.seed, 400); this.innerHTML = `<div class="dv lcd tall" role="application" aria-label="Éditeur d’échantillon"><span class="au-l">${esc(this.name)}</span></div>${read(['Début', 'Fin', 'Fondu d’entrée', 'Fondu de sortie'])}`; const h = this.firstChild; let p = 0;
    const P = (w, H) => { const d = this.end - this.start; return [[this.start * w, H - 12], [this.end * w, H - 12], [(this.start + d * this.fadeIn) * w, 38], [(this.end - d * this.fadeOut) * w, 38]]; }, env = x => { const y = (x - this.start) / (this.end - this.start); return y < 0 || y > 1 ? 0 : Math.min(1, y / (this.fadeIn || 1e-6), (1 - y) / (this.fadeOut || 1e-6)); };
    const c = this.c = canvas(h, (g, w, H) => {
      grid(g, w, H, 16, 2); const m = H / 2 + 12, n = Math.floor(w / 3);
      for (let i = 0; i < n; i++) { const x = i / n, e = env(x), y = v[Math.floor(x * 400)] * (e || 1) * (H / 2 - 26); g.fillStyle = e ? col(this.playing && x <= p ? 'go-500' : 'accent-500') : col('lcd-dim'); g.globalAlpha = e ? 1 : .35; g.fillRect(i * 3, m - y, 2, y * 2); } g.globalAlpha = 1;
      const q = P(w, H); g.strokeStyle = col('warn-500'); g.lineWidth = 2; g.beginPath(); g.moveTo(q[0][0], H); g.quadraticCurveTo(q[0][0], 38, q[2][0], 38); g.lineTo(q[3][0], 38); g.quadraticCurveTo(q[1][0], 38, q[1][0], H); g.stroke(); q.forEach((k, i) => knobDot(g, clamp(k[0], 8, w - 8), k[1], this.hot === i, col(i < 2 ? 'go-500' : 'warn-500'))); if (this.playing) { g.fillStyle = '#fff'; g.fillRect(p * w, 0, 2, H); }
    });
    handles(this, h, P, (i, x) => { const V = this._v, d = V.end - V.start; if (i === 0) V.start = Math.min(x, V.end - .03); if (i === 1) V.end = Math.max(x, V.start + .03); if (i === 2) V.fadeIn = clamp((x - V.start) / d, 0, 1 - V.fadeOut); if (i === 3) V.fadeOut = clamp((V.end - x) / d, 0, 1 - V.fadeIn); this.update(); this.emit('input', { ...V }); }, () => c.paint());
    tick(this, (t, dt) => { if (!this.playing) { p = this.start; return; } p += dt / this.seconds; if (p > this.end) { p = this.start; this.put('playing', false, 'change'); } c.paint(); }, false);
  }
  update() { const s = this.seconds, d = (this.end - this.start) * s; setRead(this, [ms(this.start * s), ms(this.end * s), ms(this.fadeIn * d), ms(this.fadeOut * d)]); this.c.paint(); }
});
def('Compressor', class extends Base {
  static p = { threshold: -22, ratio: 4, knee: 8, makeup: 4, demo: false };
  build() {
    this.innerHTML = `<div class="cp"><div class="dv lcd sq" role="application" aria-label="Courbe de compression"></div><div>${read(['Seuil', 'Taux', 'Gain'])}<fru-gain-reduction></fru-gain-reduction></div></div>`; const h = this.$('.dv'), gr = this.$('fru-gain-reduction'); let L = -60;
    const out = i => { const k = this.knee, d = i - this.threshold, r = this.ratio; return (2 * d < -k ? i : 2 * Math.abs(d) <= k ? i + (1 / r - 1) * (d + k / 2) ** 2 / (2 * k) : this.threshold + d / r) + this.makeup; }, Y = (v, H) => clamp(-v / 60 * H, 9, H - 9), P = (w, H) => [[(this.threshold + 60) / 60 * w, Y(out(this.threshold), H)], [w - 10, Y(out(0), H)]];
    const c = this.c = canvas(h, (g, w, H) => { grid(g, w, H, 6, 6); g.strokeStyle = col('lcd-dim'); g.lineWidth = 1; g.setLineDash([3, 5]); g.beginPath(); g.moveTo(0, H); g.lineTo(w, 0); g.stroke(); g.setLineDash([]); curve(g, w, H, x => clamp(-out(x * 60 - 60) / 60 * H, 1, H), col('accent-500')); if (this.demo) knobDot(g, (L + 60) / 60 * w, Y(out(L), H), true, col('go-500')); P(w, H).forEach((p, i) => knobDot(g, ...p, this.hot === i, col(i ? 'warn-500' : 'accent-500'))); });
    handles(this, h, P, (i, x, y) => { if (i === 0) this._v.threshold = clamp(x * 60 - 60, -60, -1); else this._v.ratio = clamp(-this.threshold / Math.max(.6, -y * 60 - this.makeup - this.threshold), 1, 20); this.update(); this.emit('input', { ...this._v }); }, () => c.paint());
    tick(this, t => { if (!this.demo) return; L = sim(t) * 50 - 48; gr.value = Math.max(0, L - out(L) + this.makeup); c.paint(); });
  }
  update() { setRead(this, [String(Math.round(this.threshold)).replace('-', '−') + ' dB', this.ratio.toFixed(1).replace('.', ',') + ' : 1', '+' + this.makeup + ' dB']); this.c.paint(); }
});
def('Delay', class extends Base {
  static p = { time: 375, feedback: .55, mix: .4, pingpong: true };
  build() {
    this.innerHTML = `<div class="dv lcd" aria-hidden="true"></div><div class="kr3"><fru-knob size="50" min="30" max="1000" value="${this.time}" label="Temps" unit="ms" decimals="0"></fru-knob><fru-knob size="50" value="${this.feedback * 100}" label="Retour" unit="%" max="95"></fru-knob><fru-knob size="50" value="${this.mix * 100}" label="Mélange" unit="%"></fru-knob><fru-switch label="Ping-pong"></fru-switch></div>`; let T = 0; const [a, b, m] = this.$$('fru-knob'), s = this.$('fru-switch');
    const c = this.c = canvas(this.firstChild, (g, w, h) => { grid(g, w, h, 8, 2); let v = 1; for (let i = 0; i < 90; i++) { const x = 14 + i * this.time / 2600 * w; if (x > w || v < .03) break; const H = clamp((i ? this.mix * 1.4 : 1) * v, 0, 1) * h * .42, up = !this.pingpong || i % 2 === 0, dn = !this.pingpong || i % 2 === 1 || i === 0, age = T - i * this.time / 1000, k = age > 0 && age < .25 ? 1 - age / .25 : 0; g.fillStyle = col(i ? 'track-7' : 'accent-500'); g.globalAlpha = .55 + .45 * k; rrect(g, x - 4 - k * 2, h / 2 - (up ? H : 0), 8 + k * 4, (up ? H : 0) + (dn ? H : 0), 4); g.fill(); if (i) v *= this.feedback; } g.globalAlpha = 1; });
    this.addEventListener('input', e => { if (e.target === this) return; e.stopPropagation(); Object.assign(this._v, { time: a.value, feedback: b.value / 100, mix: m.value / 100 }); c.paint(); this.emit('input', { ...this._v }); }); s.addEventListener('change', e => { e.stopPropagation(); this.put('pingpong', s.on, 'change'); }); tick(this, (t, dt) => { T = (T + dt) % 2.6; c.paint(); });
  }
  update() { this.$('fru-switch').on = this.pingpong; this.c.paint(); }
});
def('Reverb', class extends Base {
  static p = { size: .6, decay: 2.4, damping: .4 };
  build() {
    this.innerHTML = `<div class="dv lcd" aria-hidden="true"></div><div class="kr3"><fru-knob size="50" value="${this.size * 100}" label="Taille" unit="%"></fru-knob><fru-knob size="50" min="0.2" max="10" value="${this.decay}" label="Durée" unit="s"></fru-knob><fru-knob size="50" value="${this.damping * 100}" label="Étouffer" unit="%"></fru-knob></div>`; let T = 0; const K = this.$$('fru-knob');
    const c = canvas(this.firstChild, (g, w, h) => { const cx = w / 2, cy = h * .58; for (let i = 0; i < 9; i++) { const p = (i / 9 + T / (this.decay + 1) * .5) % 1, r = p * w * (.2 + this.size * .42); g.globalAlpha = (1 - p) ** (1 + this.damping * 2.4) * .9; g.strokeStyle = col(i % 2 ? 'accent-300' : 'track-7'); g.lineWidth = 2.5 * (1 - p) + .5; g.beginPath(); g.ellipse(cx, cy, r, r * .36, 0, 0, TAU); g.stroke(); } g.globalAlpha = 1; knobDot(g, cx, cy - 8 - Math.abs(Math.sin(T * 1.6)) * 14, true, col('accent-500')); });
    this.addEventListener('input', e => { if (e.target === this) return; e.stopPropagation(); Object.assign(this._v, { size: K[0].value / 100, decay: K[1].value, damping: K[2].value / 100 }); this.emit('input', { ...this._v }); }); tick(this, (t, dt) => { T += dt; c.paint(); });
  }
});
def('PresetPicker', class extends Base {
  static p = { presets: ['Aube claire', 'Verre soufflé', 'Marée basse', 'Néon doux', 'Prairie'], value: 1, dirty: false };
  build() { this.innerHTML = `<div class="ps lcd"><button type="button" aria-label="Préréglage précédent">${icon('left')}</button><button type="button" class="n" aria-haspopup="menu"><span></span></button><button type="button" aria-label="Préréglage suivant">${icon('right')}</button></div>`; const [a, n, b] = this.$$('button'), to = (i, d) => { this.d = d; this.dirty = false; this.put('value', (i + this.presets.length) % this.presets.length, 'change'); }; a.onclick = () => to(this.value - 1, -1); b.onclick = () => to(this.value + 1, 1); n.onclick = e => G.menu(this.presets.map((p, i) => ({ label: p, checked: i === this.value, run: () => to(i, i > this.value ? 1 : -1) })), this.firstChild, e.detail === 0); }
  update(k) { const s = this.$('span'); s.textContent = this.presets[this.value] + (this.dirty ? ' *' : ''); if (k === 'value' && !rm.matches) s.animate([{ transform: `translateX(${(this.d || 1) * 24}px)`, opacity: 0 }, {}], { duration: 200, easing: 'ease-out' }); }
});
def('Device', class extends Base {
  static p = { label: 'Filtre lagon', on: true, open: true };
  build() { const k = [...this.childNodes], s = document.createElement('section'); s.className = 'de glass'; s.innerHTML = `<header><button type="button" class="pw" aria-label="Activer">${icon('power')}</button><span>${esc(this.label)}</span><fru-preset-picker></fru-preset-picker><button type="button" class="ib btn-quiet sm fo" aria-label="Replier">${icon('chevron')}</button></header><div class="fold"><div><div class="de-b"></div></div></div>`; this.replaceChildren(s); this.$('.de-b').append(...k); this.$('.pw').onclick = () => this.put('on', !this.on, 'change'); this.$('.fo').onclick = () => this.put('open', !this.open, 'change'); this.$('.de-b').addEventListener('input', () => { this.$('fru-preset-picker').dirty = true; }); }
  update() { const s = this.firstChild; s.classList.toggle('off', !this.on); s.classList.toggle('shut', !this.open); this.$('.pw').setAttribute('aria-pressed', this.on); this.$('.fo').setAttribute('aria-expanded', this.open); this.$('.fold > div').inert = !this.open; }
});
def('EffectRack', class extends Base {
  static p = { effects: [{ name: 'Égaliseur', icon: 'eq', on: true }, { name: 'Compresseur', icon: 'mixer', on: true }, { name: 'Délai', icon: 'more', on: false }, { name: 'Réverb', icon: 'wave', on: true }] };
  build() {
    this.innerHTML = '<div class="er"></div>'; this.draw(); const L = this.firstChild, save = () => this.emit('change', { effects: this.effects }), mv = (a, b) => { this.effects.splice(b, 0, this.effects.splice(a, 1)[0]); this.draw(); save(); };
    L.addEventListener('click', e => { const el = e.target.closest('[data-i]'), i = +el?.dataset.i; if (e.target.closest('.led')) { this.effects[i].on = !this.effects[i].on; this.draw(); save(); } else if (e.target.closest('.del')) { const end = () => { this.effects.splice(i, 1); this.draw(); save(); }; rm.matches ? end() : el.animate([{}, { transform: 'scale(.9)', opacity: 0 }], 160).onfinish = end; } else if (e.target.closest('.ad')) { const [name, ic] = [['Chorus', 'loop'], ['Phaser', 'wave'], ['Saturation', 'bolt']][this.effects.length % 3]; this.effects.push({ name, icon: ic, on: true }); this.draw(this.effects.length - 1); save(); } });
    L.addEventListener('pointerdown', e => { const h = e.target.closest('.gp'); if (!h || e.button) return; e.preventDefault(); const el = h.closest('[data-i]'), a = +el.dataset.i, R = this.$$('[data-i]'), H = el.offsetHeight + 6, y0 = e.clientY; let to = a; el.classList.add('lift'); h.setPointerCapture(e.pointerId); const m = e => { const d = e.clientY - y0; el.style.transform = `translateY(${d}px)`; to = clamp(a + Math.round(d / H), 0, R.length - 1); R.forEach((r, i) => { if (r !== el) r.style.transform = i > a && i <= to ? `translateY(${-H}px)` : i < a && i >= to ? `translateY(${H}px)` : ''; }); }, u = () => { h.removeEventListener('pointermove', m); h.removeEventListener('pointerup', u); mv(a, to); }; h.addEventListener('pointermove', m); h.addEventListener('pointerup', u); });
    L.addEventListener('keydown', e => { const h = e.target.closest('.gp'), d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!h || !d) return; e.preventDefault(); const i = +h.closest('[data-i]').dataset.i, j = clamp(i + d, 0, this.effects.length - 1); mv(i, j); this.$$('.gp')[j].focus(); });
  }
  draw(born = -1) { this.firstChild.innerHTML = this.effects.map((f, i) => `<div class="er-r glass ${f.on ? '' : 'off'} ${i === born ? 'born' : ''}" data-i="${i}"><button type="button" class="gp" aria-label="Déplacer ${esc(f.name)}">${icon('grip')}</button><button type="button" class="led" aria-pressed="${f.on}" aria-label="Activer ${esc(f.name)}"></button>${icon(f.icon)}<span>${esc(f.name)}</span><button type="button" class="del ib btn-quiet sm" aria-label="Retirer ${esc(f.name)}">${icon('close')}</button></div>`).join('') + `<button type="button" class="ad">${icon('plus')}Ajouter un effet</button>`; }
  update(k) { if (k) this.draw(); }
});
def('ModMatrix', class extends Base {
  static p = { sources: ['LFO 1', 'LFO 2', 'Env 1', 'Vélocité'], targets: ['Hauteur', 'Coupure', 'Volume', 'Pan'], amounts: [[.1, .6, 0, 0], [0, 0, 0, -.5], [0, .8, .4, 0], [0, .3, .7, 0]] };
  build() {
    this.innerHTML = `<div class="rm mdm" style="--n:${this.targets.length}"><i></i>${this.targets.map(o => `<b>${esc(o)}</b>`).join('')}${this.sources.map((n, y) => `<span>${esc(n)}</span>${this.targets.map((o, x) => `<div class="lcd" role="slider" tabindex="0" data-x="${x}" data-y="${y}" aria-valuemin="-100" aria-valuemax="100" aria-label="${esc(n)} vers ${esc(o)}"><i></i><output></output></div>`).join('')}`).join('')}</div>`;
    this.$$('[role=slider]').forEach(c => { const { x, y } = c.dataset, set = (v, ev = 'input') => { this.amounts[y][x] = Math.abs(v) < .03 ? 0 : clamp(v, -1, 1); this.update(); this.emit(ev, { amounts: this.amounts }); }; let v0; drag(c, { down: () => { v0 = this.amounts[y][x]; }, move: (e, r, dx, dy) => set(v0 - dy / 80 + dx / 160), up: () => this.emit('change', { amounts: this.amounts }) }); c.ondblclick = () => set(0, 'change'); c.onkeydown = e => { const d = { ArrowUp: .05, ArrowRight: .05, ArrowDown: -.05, ArrowLeft: -.05 }[e.key]; if (d) { e.preventDefault(); set(this.amounts[y][x] + d, 'change'); } }; });
  }
  update() { this.$$('[role=slider]').forEach(c => { const v = this.amounts[c.dataset.y][c.dataset.x]; c.style.setProperty('--v', Math.abs(v)); c.classList.toggle('neg', v < 0); c.lastChild.textContent = v ? (v > 0 ? '+' : '−') + Math.round(Math.abs(v) * 100) : ''; c.setAttribute('aria-valuenow', Math.round(v * 100)); }); }
});
