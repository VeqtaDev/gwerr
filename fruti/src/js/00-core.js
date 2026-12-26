// ---------------------------------------------------------------- Noyau
// Chaque composant est un élément <fru-…> sans dépendance. Il émet des CustomEvent
// (« input » pendant le geste, « change » à la fin) et ne produit aucun son lui-même.
const G = window.Fruti = {};
const rm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const range = n => Array.from({ length: n }, (_, i) => i);
const TAU = Math.PI * 2;
const pct = v => (v * 100).toFixed(3) + '%';
const rnd = seed => { let s = seed * 9301 + 49297; return () => (s = (s * 9301 + 49297) % 233280) / 233280; };
const NOTES = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
const noteName = m => NOTES[m % 12] + (Math.floor(m / 12) - 2);
const isBlack = m => [1, 3, 6, 8, 10].includes(m % 12);

const ready = fn => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn, { once: true }) : queueMicrotask(fn);

class Base extends HTMLElement {
  static p = {};
  constructor() { super(); this._v = {}; }
  connectedCallback() {
    if (this._on) return;
    this._on = 1;
    const go = () => {
      for (const [k, d] of Object.entries(this.constructor.p)) {
        if (k in this._v) continue;
        const a = this.getAttribute(k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
        this._v[k] = a === null ? (d && typeof d === 'object' ? structuredClone(d) : d) : cast(a, d);
      }
      this.build(); this._built = 1; this.update();
    };
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go, { once: true }) : go();
  }
  build() {} update() {}
  $(s) { return this.querySelector(s); }
  $$(s) { return [...this.querySelectorAll(s)]; }
  emit(n, detail) { this.dispatchEvent(new CustomEvent(n, { detail, bubbles: true })); }
  /** Écrit une valeur venue de l'utilisateur, puis prévient. */
  put(k, v, ev = 'input') { this[k] = v; this.emit(ev, { [k]: this[k] }); }
}
const cast = (a, d) => typeof d === 'number' ? +a : typeof d === 'boolean' ? a !== 'false' : d && typeof d === 'object' ? JSON.parse(a) : a;

const def = (name, cls) => {
  for (const k of Object.keys(cls.p)) {
    if (k in cls.prototype) throw new Error(`Fruti.${name} : la propriété « ${k} » existe déjà sur HTMLElement`);
    Object.defineProperty(cls.prototype, k, {
      get() { return this._v[k]; },
      set(v) { if (this._v[k] === v) return; this._v[k] = v; if (this._built) this.update(k); },
    });
  }
  G[name] = cls;
  customElements.define('fru-' + name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(), cls);
};

// Horloge partagée : ne travaille que pour ce qui est visible à l'écran.
const ticks = new Set(); let raf = 0;
const io = new IntersectionObserver(es => { for (const e of es) { e.target._seen = e.isIntersecting; } wake(); }, { rootMargin: '40px' });
const loop = now => {
  raf = 0; let live = 0;
  for (const k of ticks) {
    if (!k.el.isConnected || !k.el._seen) { k.last = 0; continue; }
    live++;
    if (k.auto && rm.matches) { if (!k.still) { k.still = 1; k.fn(2.4, 0); } continue; }
    k.still = 0;
    const dt = k.last ? Math.min(.05, (now - k.last) / 1000) : 0; k.last = now; k.t += dt; k.fn(k.t, dt);
  }
  if (live) raf = requestAnimationFrame(loop);
};
const wake = () => { if (!raf) raf = requestAnimationFrame(loop); };
/** auto = true : mouvement d'ambiance, figé si l'utilisateur réduit les animations. */
const tick = (el, fn, auto = true) => { const k = { el, fn, auto, t: 0, last: 0 }; ticks.add(k); io.observe(el); wake(); return k; };

// Couleurs résolues pour les canvas, relues quand le thème change.
let pal = {}; const paints = new Set();
const col = n => pal[n] ??= getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim() || '#888';
/** Même couleur, invisible : « transparent » grise les dégradés de canvas. */
const fade = c => c.length === 7 ? c + '00' : 'transparent';
const trackCol = i => col('track-' + ((i % 8) + 1));
new MutationObserver(() => { pal = {}; paints.forEach(p => p()); ticks.forEach(k => k.still = 0); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });

const canvas = (host, draw) => {
  const c = document.createElement('canvas'), g = c.getContext('2d'), o = { c, g, w: 0, h: 0 };
  c.setAttribute('aria-hidden', 'true'); host.classList.add('cv'); host.prepend(c);
  o.paint = () => { if (!o.w || !o.h) return; g.setTransform(o.d, 0, 0, o.d, 0, 0); g.clearRect(0, 0, o.w, o.h); draw(g, o.w, o.h); };
  const fit = () => { o.d = Math.min(2, devicePixelRatio || 1); o.w = host.clientWidth; o.h = host.clientHeight; c.width = o.w * o.d; c.height = o.h * o.d; o.paint(); };
  o.ro = new ResizeObserver(fit); o.ro.observe(host); fit(); paints.add(o.paint);
  return o;
};
const rrect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, Math.max(0, w), Math.max(0, h), r); };
const grid = (g, w, h, nx, ny) => {
  g.strokeStyle = col('lcd-grid'); g.lineWidth = 1; g.beginPath();
  for (let i = 1; i < nx; i++) { const x = Math.round(w * i / nx) + .5; g.moveTo(x, 0); g.lineTo(x, h); }
  for (let i = 1; i < ny; i++) { const y = Math.round(h * i / ny) + .5; g.moveTo(0, y); g.lineTo(w, y); }
  g.stroke();
};
/** Trace une courbe lumineuse avec son remplissage. f(0..1) → y en pixels. */
const curve = (g, w, h, f, color, fill = true, n = 140) => {
  g.beginPath(); for (let i = 0; i <= n; i++) { const x = i / n; g.lineTo(x * w, f(x)); }
  if (fill) { g.save(); const p = new Path2D(); for (let i = 0; i <= n; i++) p.lineTo(i / n * w, f(i / n)); p.lineTo(w, h); p.lineTo(0, h); p.closePath(); const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, color); q.addColorStop(1, fade(color)); g.globalAlpha = .38; g.fillStyle = q; g.fill(p); g.restore(); }
  g.lineJoin = 'round'; g.strokeStyle = color; g.globalAlpha = .25; g.lineWidth = 7; g.stroke(); g.globalAlpha = 1; g.lineWidth = 2.2; g.stroke();
};

const drag = (el, { down, move, up }) => {
  el.classList.add('drag');
  el.addEventListener('pointerdown', e => {
    if (e.button) return;
    const r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    if (down?.(e, r) === false) return;
    try { el.setPointerCapture(e.pointerId); } catch {}
    el.classList.add('dragging');
    const m = e => move?.(e, r, e.clientX - x0, e.clientY - y0);
    const u = e => { el.classList.remove('dragging'); el.removeEventListener('pointermove', m); el.removeEventListener('pointerup', u); el.removeEventListener('pointercancel', u); up?.(e, r); };
    el.addEventListener('pointermove', m); el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u);
  });
};
/** Clavier commun à tout ce qui se règle : flèches, Page, Début, Fin, Maj = fin. */
const keys = (el, o, k = 'value') => el.addEventListener('keydown', e => {
  const span = o.max - o.min, st = o.step || span / 100, big = span / 10;
  const d = { ArrowUp: st, ArrowRight: st, ArrowDown: -st, ArrowLeft: -st, PageUp: big, PageDown: -big }[e.key];
  let v = d ? o[k] + d * (e.shiftKey && !o.step ? .2 : 1) : e.key === 'Home' ? o.min : e.key === 'End' ? o.max : null;
  if (v === null) return;
  e.preventDefault(); o.put(k, snap(clamp(v, o.min, o.max), o.step, o.min)); o.emit('change', { [k]: o[k] });
});
const snap = (v, step, min = 0) => step ? +(Math.round((v - min) / step) * step + min).toFixed(6) : v;
const fmt = (v, o) => (o.decimals >= 0 ? v.toFixed(o.decimals) : Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(1)).toString().replace('.', ',').replace('-', '−') + (o.unit ? ' ' + o.unit : '');
const aria = (el, a) => { for (const k in a) el.setAttribute(k, a[k]); };
/** Flèches entre boutons d'un groupe. */
const rove = (host, sel, vertical) => host.addEventListener('keydown', e => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
  const L = [...host.querySelectorAll(sel)], i = L.indexOf(document.activeElement); if (i < 0) return;
  e.preventDefault(); const n = L[(i + d + L.length) % L.length]; n.focus(); if (!vertical) n.click();
});

// Éclat de bulles : la signature des actions réussies.
const burst = (el, n = 7, color = 'var(--accent-300)') => {
  if (rm.matches) return;
  for (let i = 0; i < n; i++) {
    const b = document.createElement('i'), a = -Math.PI * (.15 + .7 * i / (n - 1)), s = 5 + (i * 7 % 9), d = 26 + (i * 13 % 26);
    b.className = 'fru-bub'; b.style.cssText = `width:${s}px;height:${s}px;background-color:${color}`; el.append(b);
    b.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(1)`, opacity: .9, offset: .6 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d * 1.2}px),calc(-50% + ${Math.sin(a) * d - 16}px)) scale(1.25)`, opacity: 0 }], { duration: 620 + i * 30, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => b.remove();
  }
};

// ---------------------------------------------------------------- Icônes (24 × 24, trait 2)
const I = {
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  record: '<circle cx="12" cy="12" r="6.5" fill="currentColor"/>', rewind: '<path d="M11.5 6v12L3 12zM20.500 6v12L12 12z" fill="currentColor"/>', forward: '<path d="M12.500 6v12l8.500-6zM3.500 6v12L12 12z" fill="currentColor"/>', start: '<path d="M6 5v14"/><path d="M19 5.500v13L9 12z" fill="currentColor"/>',
  loop: '<path d="M4 11V9.500A3.500 3.500 0 0 1 7.500 6H19M16 3l3 3-3 3M20 13v1.500a3.500 3.500 0 0 1-3.500 3.500H5M8 21l-3-3 3-3"/>', metronome: '<path d="M9 3h6l4 18H5zM12 15l6-9M6.500 15h11"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>', headphones: '<path d="M4 16v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.500" height="7" rx="2"/><rect x="16.500" y="14" width="4.500" height="7" rx="2"/>',
  volume: '<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z" fill="currentColor"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', mute: '<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z" fill="currentColor"/><path d="m16 9.500 5 5M21 9.500l-5 5"/>',
  note: '<path d="M9 17V5l10-2v12"/><circle cx="6.500" cy="17" r="2.500" fill="currentColor"/><circle cx="16.500" cy="15" r="2.500" fill="currentColor"/>', wave: '<path d="M3 12h2l2-6 3 13 3-16 3 13 2-4h3"/>', piano: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 12v7M15 12v7M8 5v7h2V5M14 5v7h2V5"/>',
  drum: '<ellipse cx="12" cy="9" rx="8" ry="3.500"/><path d="M4 9v7c0 2 3.600 3.500 8 3.500s8-1.500 8-3.500V9M3 3l7 5.500M21 3l-7 5.500"/>', knob: '<circle cx="12" cy="13" r="6"/><path d="M12 13V9M4.500 19a10 10 0 1 1 15 0"/>', mixer: '<path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 15h4M10 8h4M16 13h4" stroke-width="4"/>', grid: '<rect x="4" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500"/>',
  tracks: '<path d="M4 6h9M8 12h12M4 18h7"  stroke-width="3.500"/>', plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>', eq: '<path d="M3 16c4 0 4-9 8-9s3 6 6 6 2-3 4-3"/>', pointer: '<path d="m5 3 14 8-6 1.500L10 19z" fill="currentColor"/>', pencil: '<path d="m4 20 1-4L16 5l3 3L8 19zM14 7l3 3"/>', eraser: '<path d="m8 20-5-5L14 4l6.500 6.500L11 20zM8 10l6.500 6.500M8 20h12"/>', scissors: '<circle cx="6" cy="7" r="2.500"/><circle cx="6" cy="17" r="2.500"/><path d="M8.200 8.500 20 17M8.200 15.500 20 7"/>', magnet: '<path d="M5 4v8a7 7 0 0 0 14 0V4h-4.500v8a2.500 2.500 0 0 1-5 0V4zM5 8h4.500M14.500 8H19"/>',
  search: '<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5.500 5.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', check: '<path d="m5 12.500 4.500 4.500L19 7"/>', chevron: '<path d="m7 10 5 5 5-5"/>', right: '<path d="m10 6 6 6-6 6"/>', left: '<path d="m14 6-6 6 6 6"/>', more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3.500"/>', grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', file: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>', save: '<path d="M5 4h11l4 4v12H4V5zM8 4v5h7V4M8 20v-6h8v6"/>', download: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/>', upload: '<path d="M12 16V5M7.500 9 12 4.500 16.500 9M5 20h14"/>', trash: '<path d="M5 7h14M9.500 7V4h5v3M7 7l1 13h8l1-13"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H9"/>', redo: '<path d="m16 5 4 4-4 4M20 9H10a5.500 5.500 0 0 0 0 11h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>', power: '<path d="M12 3v9M7 6.500a7.500 7.500 0 1 0 10 0"/>', bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4M2.500 9.500a9 9 0 0 1 2.500-5.500M21.500 9.500A9 9 0 0 0 19 4"/>', heart: '<path d="M12 20.500C2.500 13 3 5.500 7.800 5.500c2 0 3.400 1.200 4.200 3 .8-1.800 2.200-3 4.200-3C21 5.500 21.500 13 12 20.500z" fill="currentColor"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', star: '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.100 5.900-5.300-2.900-5.300 2.900 1.100-5.900L3.500 9.700l5.900-.8z"/>', info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5.500M12 7.500h.01"/>', warn: '<path d="M12 4 2.500 20h19zM12 10v4.500M12 17.200h.01"/>', bolt: '<path d="M13 3 5 13.500h6L10 21l8.500-11H12z" fill="currentColor"/>', zoomin: '<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5.500 5.500M10.500 8v5M8 10.500h5"/>', zoomout: '<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5.500 5.500M8 10.500h5"/>', leaf: '<path d="M5 19C4 9 10 4 20 4c0 11-5 16-14 14M5 20c2-6 5-8 9-10"/>', max: '<rect x="5" y="5" width="14" height="14" rx="1.500"/>',
};
const icon = (n, cls = '') => `<svg class="fru-i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || I.info}</svg>`;
Object.assign(G, { icons: I, icon, burst, ready, noteName });

// ---------------------------------------------------------------- Son de démonstration
// Sert aux aperçus. Dans l'application, le moteur Rust écoute les mêmes événements.
const A = G.audio = {
  get ctx() { if (!this._c) { try { const c = this._c = new AudioContext(); this.out = c.createGain(); this.out.gain.value = .35; this.an = c.createAnalyser(); this.an.fftSize = 2048; this.out.connect(this.an).connect(c.destination); } catch { return null; } } if (this._c.state === 'suspended') this._c.resume().catch(() => {}); return this._c; },
  env(node, t, d, v = 1) { const g = this.ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + .006); g.gain.exponentialRampToValueAtTime(.0001, t + d); node.connect(g).connect(this.out); },
  note(m, d = .5, type = 'triangle', v = .6) { const c = this.ctx; if (!c) return; const t = c.currentTime; for (const [k, a] of [[1, v], [2.001, v * .25]]) { const o = c.createOscillator(); o.type = type; o.frequency.value = 440 * 2 ** ((m - 69) / 12) * k; this.env(o, t, d, a); o.start(t); o.stop(t + d + .05); } },
  noise(d, freq, v, kind = 'highpass') { const c = this.ctx, t = c.currentTime, b = c.createBuffer(1, c.sampleRate * d, c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = b; f.type = kind; f.frequency.value = freq; s.connect(f); this.env(f, t, d, v); s.start(t); },
  drum(k, v = 1) { const c = this.ctx; if (!c) return; const t = c.currentTime, o = c.createOscillator(); k %= 8;
    if (k === 0 || k === 4) { o.frequency.setValueAtTime(k ? 220 : 150, t); o.frequency.exponentialRampToValueAtTime(k ? 90 : 42, t + .12); this.env(o, t, .32, v); o.start(t); o.stop(t + .4); }
    else if (k === 1) { this.noise(.18, 1400, v * .6); o.frequency.value = 190; this.env(o, t, .1, v * .5); o.start(t); o.stop(t + .2); }
    else if (k === 2) this.noise(.05, 7500, v * .4); else if (k === 3) this.noise(.3, 6500, v * .35);
    else if (k === 5) this.noise(.14, 1500, v * .7, 'bandpass'); else { o.type = 'triangle'; o.frequency.value = k === 6 ? 820 : 540; this.env(o, t, .09, v * .6); o.start(t); o.stop(t + .15); } },
  click(hi) { const c = this.ctx; if (!c) return; const o = c.createOscillator(), t = c.currentTime; o.frequency.value = hi ? 1600 : 1050; this.env(o, t, .04, .5); o.start(t); o.stop(t + .06); },
};
/** Signal simulé (attribut demo) : un groove à 120 BPM. */
const sim = (t, k = 0) => { const b = (t * 2 + k * .37) % 1, s = (t * 4 + k * .61) % 1; return clamp(.18 + .55 * Math.exp(-b * 4) + .22 * Math.exp(-s * 6) + .05 * Math.sin(t * 13 + k), 0, 1); };
const simFreq = (t, x) => { const kick = Math.exp(-((t * 2) % 1) * 5), hat = Math.exp(-((t * 4 + .5) % 1) * 7); return clamp(.62 * Math.exp(-(((x - .12) / .09) ** 2)) * (.35 + kick * .8) + .4 * Math.exp(-(((x - .42) / .2) ** 2)) * (.7 + .3 * Math.sin(t * 2.1 + x * 9)) + .32 * Math.exp(-(((x - .8) / .13) ** 2)) * hat + .06 * Math.sin(x * 71 + t * 6) + .1 * (1 - x), .02, 1); };
const simWave = (seed, n) => { const r = rnd(seed); return range(n).map(i => { const x = i / n, b = (x * 8) % 1; return clamp((.15 + .85 * Math.exp(-b * 3.2)) * (.45 + .55 * r()), .04, 1); }); };
G.sim = { level: sim, freq: simFreq, wave: simWave };
