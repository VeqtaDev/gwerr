// ================================================================ Analyse
/** el.source : fonction () → tableau 0..1 fournie par le moteur. Sans elle, l'attribut demo simule un signal. */
const scopeEl = (name, cls, label, p, make) => def(name, class extends Base { static p = { demo: false, ...p }; build() { this.innerHTML = `<div class="dv lcd ${cls}" role="img" aria-label="${label}"></div>`; make(this, this.firstChild); } });
const pick = (d, x) => d[Math.min(d.length - 1, Math.floor(x * d.length))];

scopeEl('Spectrum', 'tall', 'Analyseur de spectre', { bars: 48 }, (el, h) => {
  h.innerHTML = axHz; const n = el.bars, v = Array(n).fill(0), p = Array(n).fill(0);
  const c = canvas(h, (g, w, H) => { grid(g, w, H, 10, 4); const q = g.createLinearGradient(0, H, 0, 0), b = w / n; q.addColorStop(0, col('accent-500')); q.addColorStop(.6, col('go-500')); q.addColorStop(1, col('warn-500')); for (let i = 0; i < n; i++) { const y = v[i] * (H - 30); g.fillStyle = q; rrect(g, i * b + 1.5, H - 20 - y, b - 3, y, Math.min(3, y / 2)); g.fill(); g.fillStyle = col('gloss-lo'); g.fillRect(i * b + 2.5, H - 18 - y, (b - 3) * .35, Math.max(0, y - 4)); g.fillStyle = col('lcd-ink'); g.fillRect(i * b + 1.5, H - 23 - p[i] * (H - 30), b - 3, 2); } });
  tick(el, (t, dt) => { const d = el.source?.(); for (let i = 0; i < n; i++) { const x = d ? pick(d, i / n) : el.demo ? simFreq(t, i / n) : 0; v[i] = !dt || x > v[i] ? x : Math.max(x, v[i] - dt * 1.6); p[i] = Math.max(v[i], p[i] - dt * .35); } c.paint(); });
});
scopeEl('Oscilloscope', '', 'Oscilloscope', {}, (el, h) => {
  let T = 2; const c = canvas(h, (g, w, H) => { grid(g, w, H, 10, 4); const d = el.source?.(), a = .3 + sim(T) * .7; curve(g, w, H, x => H / 2 - (d ? pick(d, x) : el.demo ? a * (Math.sin(x * 19 + T * 5) * .5 + Math.sin(x * 43 - T * 8) * .25 + Math.sin(x * 97 + T * 3) * .1) : 0) * H * .48, col('go-500'), false, 260); });
  tick(el, t => { T = t; c.paint(); });
});
scopeEl('Spectrogram', 'tall', 'Spectrogramme', {}, (el, h) => {
  const b = document.createElement('canvas'), W = b.width = 240, H = b.height = 72, x = b.getContext('2d'), S = [[4, 20, 40], [0, 98, 156], [43, 188, 245], [151, 222, 43], [255, 230, 120], [255, 255, 255]]; let acc = 0;
  const ramp = v => { const k = clamp(v, 0, .999) * 5, i = Math.floor(k); return `rgb(${S[i].map((q, j) => Math.round(lerp(q, S[i + 1][j], k - i)))})`; };
  const column = (t, X) => { const d = el.source?.(); for (let i = 0; i < H; i++) { x.fillStyle = ramp(d ? pick(d, i / H) : el.demo ? simFreq(t, i / H) * 1.15 : 0); x.fillRect(X, H - 1 - i, 1, 1); } };
  for (let i = 0; i < W; i++) column(i / 40, i); const c = canvas(h, (g, w, q) => g.drawImage(b, 0, 0, w, q));
  tick(el, (t, dt) => { acc += dt; while (acc > .025) { acc -= .025; x.drawImage(b, -1, 0); column(t + 6, W - 1); } c.paint(); });
});
scopeEl('Goniometer', 'sq', 'Image stéréo', {}, (el, h) => {
  h.innerHTML = '<s class="cl-g">G</s><s class="cl-d">D</s><div class="cor"><i></i></div>'; const P = [], m = h.querySelector('.cor i');
  const c = canvas(h, (g, w, H) => { const cx = w / 2, cy = H / 2 - 6, r = Math.min(w, H) * .4; g.strokeStyle = col('lcd-grid'); g.lineWidth = 1; g.beginPath(); g.moveTo(cx - r, cy - r); g.lineTo(cx + r, cy + r); g.moveTo(cx + r, cy - r); g.lineTo(cx - r, cy + r); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke(); g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); g.fillStyle = col('accent-300'); P.forEach(([a, b, k]) => { g.globalAlpha = k; g.fillRect(cx + a * r - 1, cy + b * r - 1, 2.4, 2.4); }); g.globalAlpha = 1; });
  tick(el, (t, dt) => { P.forEach(p => p[2] -= dt * 1.7); while (P.length && P[0][2] <= 0) P.shift(); const d = el.source?.(); if (d) for (const [l, r] of d) P.push([(r - l) * .7, -(l + r) * .7, 1]); else if (el.demo) for (let k = 0; k < (dt ? 14 : 200); k++) { const q = t * 41 + k * 2.3, a = sim(t); P.push([Math.sin(q * 1.37 + 1) * a * .42 * Math.cos(k), Math.sin(q) * a * .9, dt ? 1 : .6]); } if (P.length > 900) P.splice(0, P.length - 900); m.style.left = pct(.72 + Math.sin(t * .8) * .1); c.paint(); });
});
def('Loudness', class extends Base {
  static p = { value: -14.2, target: -14, demo: false };
  build() { this.innerHTML = `<div class="lu"><svg viewBox="0 0 160 100" aria-hidden="true"><g transform="translate(80 78)"><path class="kr" d="${arc(66, -100, 100, 0)}"/><path class="lz"/><path class="kv"/></g></svg><div><b></b><span>LUFS intégré</span></div><p></p></div>`; tick(this, t => { if (this.demo) this.value = -14.3 + Math.sin(t * .5) * 1.8 + Math.sin(t * 1.7) * .4; }); }
  update() { const X = v => lerp(-100, 100, clamp((v + 36) / 36, 0, 1)), d = this.value - this.target, ok = Math.abs(d) <= 1, k = this.$('.kv'), n = Math.abs(d).toFixed(1).replace('.', ','); this.$('.lz').setAttribute('d', arc(76, X(this.target - 1), X(this.target + 1), 0)); k.setAttribute('d', arc(66, -100, X(this.value), 0)); k.style.stroke = `var(--${ok ? 'go-500' : d > 0 ? 'stop-500' : 'accent-500'})`; this.$('b').textContent = this.value.toFixed(1).replace('.', ',').replace('-', '−'); const p = this.$('p'), s = ok ? 'Dans la cible' : d > 0 ? `Trop fort de ${n} LU` : `Plus bas de ${n} LU`; if (p.textContent !== s) { p.textContent = s; p.className = ok ? 'ok' : d > 0 ? 'hot' : ''; } }
});
def('Tuner', class extends Base {
  static p = { frequency: 110, demo: false, a4: 440 };
  build() { this.innerHTML = `<div class="tu lcd"><b></b><div class="tu-s">${range(21).map(i => `<i class="${i === 10 ? 'c' : ''}"></i>`).join('')}<u></u></div><div class="tu-b"><span>bas</span><output></output><span>haut</span></div></div>`; tick(this, t => { if (this.demo) this.frequency = 110 * 2 ** (Math.sin(t * .7) * Math.exp(-(t % 9) / 3) * 38 / 1200); }); }
  update() { const m = 69 + 12 * Math.log2(this.frequency / this.a4), n = Math.round(m), c = (m - n) * 100, ok = Math.abs(c) < 4, o = this.$('output'), s = ok ? 'Juste' : (c > 0 ? '+' : '−') + Math.round(Math.abs(c)) + ' cents'; this.$('b').textContent = noteName(n); this.$('u').style.left = pct(.5 + c / 100); this.firstChild.classList.toggle('ok', ok); if (o.textContent !== s) o.textContent = s; }
});
def('LoadMeter', class extends Base {
  static p = { cpu: .3, demo: false };
  build() { this.innerHTML = '<div class="ld glass"><div class="ld-g lcd"></div><span><b></b><small>Processeur</small></span></div>'; const H = range(40).map(i => .28 + .1 * Math.sin(i * .6)); const c = canvas(this.$('.ld-g'), (g, w, h) => curve(g, w, h, x => h - 2 - H[Math.round(x * 39)] * (h - 6), col(this.cpu > .85 ? 'stop-500' : this.cpu > .65 ? 'warn-500' : 'go-500'))); let a = 0; tick(this, (t, dt) => { a += dt; if (dt && a < .25) return; a = 0; if (this.demo) this.cpu = clamp(.38 + .2 * Math.sin(t * .4) + .1 * Math.sin(t * 2.3), 0, 1); H.push(this.cpu); H.shift(); c.paint(); }); }
  update() { this.$('b').textContent = Math.round(this.cpu * 100) + ' %'; }
});
