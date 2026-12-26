/* @ds-bundle: {"format":4,"namespace":"Fruti","components":[{"name":"StylePicker"},{"name":"Wallpaper"},{"name":"Glass"},{"name":"Lens"},{"name":"Splash"},{"name":"Avatar"},{"name":"Button"},{"name":"IconButton"},{"name":"SplitButton"},{"name":"Toggle"},{"name":"Segmented"},{"name":"Toolbar"},{"name":"Favorite"},{"name":"Knob"},{"name":"Fader"},{"name":"Slider"},{"name":"Range"},{"name":"XYPad"},{"name":"NumberDrag"},{"name":"Switch"},{"name":"Checkbox"},{"name":"Radio"},{"name":"Field"},{"name":"Search"},{"name":"Select"},{"name":"Swatches"},{"name":"Wheel"},{"name":"Transport"},{"name":"PlayOrb"},{"name":"RecordButton"},{"name":"Lcd"},{"name":"TapTempo"},{"name":"Metronome"},{"name":"CountIn"},{"name":"StepSequencer"},{"name":"DrumPads"},{"name":"Piano"},{"name":"PianoRoll"},{"name":"VelocityLane"},{"name":"PatternBank"},{"name":"KeyWheel"},{"name":"Arpeggiator"},{"name":"Arrangement"},{"name":"Ruler"},{"name":"TrackHeader"},{"name":"Clip"},{"name":"AutomationLane"},{"name":"Minimap"},{"name":"Takes"},{"name":"ClipLauncher"},{"name":"Looper"},{"name":"Crossfader"},{"name":"Mixer"},{"name":"ChannelStrip"},{"name":"Meter"},{"name":"VuMeter"},{"name":"GainReduction"},{"name":"Sends"},{"name":"RoutingMatrix"},{"name":"Oscillator"},{"name":"Envelope"},{"name":"Filter"},{"name":"Eq"},{"name":"Compressor"},{"name":"Lfo"},{"name":"Delay"},{"name":"Reverb"},{"name":"SampleEditor"},{"name":"ModMatrix"},{"name":"PresetPicker"},{"name":"Device"},{"name":"EffectRack"},{"name":"Spectrum"},{"name":"Oscilloscope"},{"name":"Spectrogram"},{"name":"Goniometer"},{"name":"Loudness"},{"name":"Tuner"},{"name":"LoadMeter"},{"name":"TitleBar"},{"name":"MenuBar"},{"name":"Tabs"},{"name":"Dock"},{"name":"Breadcrumb"},{"name":"Tree"},{"name":"SoundList"},{"name":"Zoom"},{"name":"StatusBar"},{"name":"Panel"},{"name":"SplitView"},{"name":"Popover"},{"name":"Dialog"},{"name":"CommandPalette"},{"name":"ContextArea"},{"name":"Tooltip"},{"name":"Buddy"},{"name":"DisplayPicture"},{"name":"Profile"},{"name":"ContactList"},{"name":"Chat"},{"name":"Emoticon"},{"name":"EmoticonPicker"},{"name":"Nudge"},{"name":"Wink"},{"name":"Presence"},{"name":"SignIn"},{"name":"Progress"},{"name":"Spinner"},{"name":"Badge"},{"name":"Alert"},{"name":"EmptyState"},{"name":"Skeleton"},{"name":"DropZone"},{"name":"Kbd"}]} */
(() => {
'use strict';
if (window.Fruti) return;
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

// ================================================================ Actions
def('Button', class extends Base {
  static p = { label: 'Bouton', icon: '', variant: 'glass', size: 'md', loading: false, disabled: false };
  build() { this.innerHTML = '<button type="button"></button>'; this.b = this.firstChild; this.b.onclick = e => { if (this.loading) { e.stopPropagation(); return; } if (this.variant !== 'glass' && this.variant !== 'quiet') burst(this.b, 6, this.variant === 'go' ? 'var(--go-300)' : this.variant === 'stop' ? 'var(--stop-500)' : 'var(--accent-300)'); }; }
  update() { const b = this.b; b.className = `btn ${this.variant === 'glass' ? 'btn-glass' : this.variant === 'quiet' ? 'btn-quiet' : 'candy'} ${this.variant} ${this.size}`; b.disabled = this.disabled; b.setAttribute('aria-busy', this.loading); b.innerHTML = (this.loading ? '<i class="ring"></i>' : this.done ? icon('check', 'pop') : this.icon ? icon(this.icon) : '') + `<span>${esc(this.label)}</span>`; }
  /** Attend une promesse : anneau, puis coche et bulles. */
  async run(promise, done) { const l = this.label; this.loading = true; try { await promise; this.loading = false; this.done = 1; if (done) this.label = done; this.update(); burst(this.b, 9, 'var(--go-300)'); setTimeout(() => { this.done = 0; this.label = l; this.update(); }, 1600); } catch (e) { this.loading = false; this.b.animate([0, -6, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), 320); throw e; } }
});
def('IconButton', class extends Base {
  static p = { icon: 'plus', label: 'Ajouter', variant: 'glass', size: 'md', disabled: false, badge: '' };
  build() { this.innerHTML = '<button type="button"></button>'; }
  update() { const b = this.firstChild; b.className = `ib ${this.variant === 'glass' ? 'btn-glass' : this.variant === 'quiet' ? 'btn-quiet' : 'candy'} ${this.variant} ${this.size}`; b.disabled = this.disabled; aria(b, { 'aria-label': this.label, title: this.label }); b.innerHTML = icon(this.icon) + (this.badge ? `<em>${esc(this.badge)}</em>` : ''); }
});
def('Toggle', class extends Base {
  static p = { label: 'M', name: 'Muet', icon: '', on: false, tone: 'accent' };
  build() { this.innerHTML = '<button type="button"></button>'; this.firstChild.onclick = () => { this.put('on', !this.on, 'change'); }; }
  update() { const b = this.firstChild; b.className = 'tg ' + this.tone + (this.on ? ' on' : ''); aria(b, { 'aria-pressed': this.on, 'aria-label': this.name, title: this.name }); b.innerHTML = (this.icon ? icon(this.icon) : '') + (this.label ? `<span>${esc(this.label)}</span>` : ''); }
});
def('Segmented', class extends Base {
  static p = { options: ['Mesure', 'Temps', 'Libre'], value: 0, label: 'Choix' };
  build() { this.innerHTML = `<div class="seg well" role="radiogroup" aria-label="${esc(this.label)}"><i class="seg-p candy"></i>${this.options.map((o, i) => `<button type="button" role="radio" data-i="${i}">${esc(o)}</button>`).join('')}</div>`; this.onclick = e => { const b = e.target.closest('button'); if (b) this.put('value', +b.dataset.i, 'change'); }; rove(this, 'button'); new ResizeObserver(() => this.place()).observe(this); }
  place() { const b = this.$$('button')[this.value]; if (b) this.$('.seg-p').style.cssText = `width:${b.offsetWidth}px;transform:translateX(${b.offsetLeft}px)`; }
  update() { this.$$('button').forEach((b, i) => { b.setAttribute('aria-checked', i === this.value); b.tabIndex = i === this.value ? 0 : -1; }); this.place(); }
});
def('SplitButton', class extends Base {
  static p = { label: 'Exporter', icon: 'download', items: [{ label: 'WAV 24 bits', icon: 'wave' }, { label: 'MP3 320 kbit/s', icon: 'note' }, { label: 'Pistes séparées', icon: 'tracks' }] };
  build() { this.innerHTML = `<div class="split candy accent"><button type="button" class="m">${icon(this.icon)}<span>${esc(this.label)}</span></button><button type="button" class="c" aria-label="Autres choix" aria-haspopup="menu">${icon('chevron')}</button></div>`; this.$('.m').onclick = () => { burst(this.$('.split')); this.emit('select', this.items[0]); }; this.$('.c').onclick = e => G.menu(this.items.map(i => ({ ...i, run: () => { this.$('.m span').textContent = i.label; this.emit('select', i); } })), this.$('.split'), e.detail === 0); }
});
def('Favorite', class extends Base {
  static p = { on: false, label: 'Favori' };
  build() { this.innerHTML = `<button type="button" class="fav">${icon('star')}</button>`; this.firstChild.onclick = () => { this.put('on', !this.on, 'change'); if (this.on) burst(this.firstChild, 8, 'var(--warn-500)'); }; }
  update() { aria(this.firstChild, { 'aria-pressed': this.on, 'aria-label': this.label, title: this.label }); }
});

// ================================================================ Réglages
const A0 = -135, A1 = 135;
const arc = (r, a, b, c = 32) => { const p = d => { const t = (d - 90) * Math.PI / 180; return `${(c + r * Math.cos(t)).toFixed(2)} ${(c + r * Math.sin(t)).toFixed(2)}`; }; if (Math.abs(b - a) < .2) return ''; const [s, e] = a < b ? [a, b] : [b, a]; return `M${p(s)}A${r} ${r} 0 ${e - s > 180 ? 1 : 0} 1 ${p(e)}`; };
def('Knob', class extends Base {
  static p = { value: 50, min: 0, max: 100, step: 0, reset: NaN, label: 'Volume', unit: '', decimals: -1, bipolar: false, size: 64, mod: 0, color: 'accent-500', disabled: false };
  build() {
    this.def = Number.isNaN(this.reset) ? this.value : this.reset;
    this.innerHTML = `<div class="kn" role="slider" tabindex="0"><svg viewBox="0 0 64 64" aria-hidden="true"><path class="kr" d="${arc(28, A0, A1)}"/><path class="km"/><path class="kv"/></svg><div class="kc"><i class="kd"></i></div></div><output class="kl"></output>`;
    const k = this.k = this.firstChild; k.style.width = k.style.height = this.size + 'px'; let v0;
    drag(k, { down: () => { if (this.disabled) return false; v0 = this.value; this.live(1); }, move: (e, r, dx, dy) => { const v = v0 + (dx - dy) / (e.shiftKey ? 900 : 170) * (this.max - this.min); this.put('value', snap(clamp(v, this.min, this.max), this.step, this.min)); }, up: () => { this.live(0); this.emit('change', { value: this.value }); } });
    k.addEventListener('dblclick', () => { k.classList.add('ease'); this.put('value', this.def, 'change'); setTimeout(() => k.classList.remove('ease'), 350); });
    k.addEventListener('wheel', e => { e.preventDefault(); if (this.disabled) return; this.put('value', snap(clamp(this.value - Math.sign(e.deltaY) * (this.step || (this.max - this.min) / 100), this.min, this.max), this.step, this.min), 'change'); this.live(1); clearTimeout(this.w); this.w = setTimeout(() => this.live(0), 700); }, { passive: false });
    k.addEventListener('focus', () => this.live(1)); k.addEventListener('blur', () => this.live(0)); keys(k, this);
  }
  live(on) { this.showing = on; this.update(); }
  update() {
    const f = (this.value - this.min) / (this.max - this.min), a = lerp(A0, A1, f); this.k.style.setProperty('--c', `var(--${this.color})`);
    this.$('.kv').setAttribute('d', arc(28, this.bipolar ? 0 : A0, a)); this.$('.km').setAttribute('d', this.mod ? arc(23.5, a, clamp(a + this.mod * 270, A0, A1)) : ''); this.$('.kd').style.transform = `rotate(${a}deg)`;
    const o = this.$('.kl'); o.textContent = this.showing ? fmt(this.value, this) : this.label; o.classList.toggle('val', !!this.showing);
    this.k.classList.toggle('off', this.disabled); aria(this.k, { 'aria-label': this.label, 'aria-valuemin': this.min, 'aria-valuemax': this.max, 'aria-valuenow': +this.value.toFixed(3), 'aria-valuetext': fmt(this.value, this) });
  }
});
const DB = [6, 0, -6, -12, -24, -48];
const dbPos = d => d <= -60 ? 0 : clamp(d >= -12 ? .5 + (d + 12) / 36 : d >= -24 ? .3 + (d + 24) / 60 : (d + 60) / 120, 0, 1), posDb = p => p <= .005 ? -60 : p >= .5 ? (p - .5) * 36 - 12 : p >= .3 ? (p - .3) * 60 - 24 : p * 120 - 60;
const dbTxt = d => d <= -59.9 ? '−∞ dB' : fmt(d, { decimals: 1, unit: 'dB' });
def('Fader', class extends Base {
  static p = { value: 0, min: -60, max: 6, step: 0, label: 'Niveau', scale: true, height: 180 };
  build() {
    this.innerHTML = `<div class="fd" role="slider" tabindex="0" style="height:${this.height}px"><div class="fd-r well"><i class="fd-f"></i></div>${this.scale ? DB.map(d => `<s style="bottom:calc(20px + (100% - 40px)*${dbPos(d)})">${d > 0 ? '+' + d : String(d).replace('-', '−')}</s>`).join('') : ''}<div class="fd-c"><i></i></div><output></output></div>`;
    const f = this.f = this.firstChild; let p0;
    drag(f, { down: (e, r) => { if (!e.target.closest('.fd-c')) this.put('value', posDb(clamp(1 - (e.clientY - r.top - 20) / (r.height - 40), 0, 1))); p0 = dbPos(this.value); }, move: (e, r, dx, dy) => { let v = posDb(clamp(p0 - dy / (r.height - 40) * (e.shiftKey ? .2 : 1), 0, 1)); if (Math.abs(v) < .5 && !e.shiftKey) v = 0; this.put('value', v); }, up: () => this.emit('change', { value: this.value }) });
    f.addEventListener('dblclick', () => this.put('value', 0, 'change')); keys(f, this);
  }
  update() { this.f.style.setProperty('--p', dbPos(this.value)); this.$('output').textContent = dbTxt(this.value); aria(this.f, { 'aria-label': this.label, 'aria-orientation': 'vertical', 'aria-valuemin': this.min, 'aria-valuemax': this.max, 'aria-valuenow': +this.value.toFixed(1), 'aria-valuetext': dbTxt(this.value) }); }
});
def('Slider', class extends Base {
  static p = { value: 40, min: 0, max: 100, step: 0, label: 'Zoom', unit: '', decimals: -1, bipolar: false, color: 'accent-500' };
  build() { this.innerHTML = `<div class="sl-h"><span>${esc(this.label)}</span></div><div class="sl" role="slider" tabindex="0"><div class="well"><i></i></div><b><output></output></b></div>`; const s = this.s = this.$('.sl'); const set = (e, r) => this.put('value', snap(lerp(this.min, this.max, clamp((e.clientX - r.left - 11) / (r.width - 22), 0, 1)), this.step, this.min)); drag(s, { down: set, move: set, up: () => this.emit('change', { value: this.value }) }); keys(s, this); }
  update() { const p = (this.value - this.min) / (this.max - this.min); this.s.style.cssText = `--p:${p};--a:${this.bipolar ? Math.min(.5, p) : 0};--b:${this.bipolar ? Math.max(.5, p) : p};--c:var(--${this.color})`; this.$('output').textContent = fmt(this.value, this); aria(this.s, { 'aria-label': this.label, 'aria-valuemin': this.min, 'aria-valuemax': this.max, 'aria-valuenow': +this.value.toFixed(3), 'aria-valuetext': fmt(this.value, this) }); }
});
def('Range', class extends Base {
  static p = { from: 200, to: 4200, min: 20, max: 8000, step: 10, label: 'Bande filtrée', unit: 'Hz' };
  build() {
    this.innerHTML = `<div class="sl-h"><span>${esc(this.label)}</span><output></output></div><div class="sl rg"><div class="well"><i></i></div><b tabindex="0" role="slider" data-k="from"></b><b tabindex="0" role="slider" data-k="to"></b></div>`; const s = this.s = this.$('.sl'); let k, a, b;
    const at = (e, r) => lerp(this.min, this.max, clamp((e.clientX - r.left - 11) / (r.width - 22), 0, 1)), one = (k, v) => this.put(k, snap(clamp(v, k === 'from' ? this.min : this.from, k === 'to' ? this.max : this.to), this.step));
    drag(s, { down: (e, r) => { const v = at(e, r); a = this.from; b = this.to; k = e.target.dataset.k || (v < a ? 'from' : v > b ? 'to' : 'both'); if (k !== 'both') one(k, v); }, move: (e, r, dx) => { if (k !== 'both') return one(k, at(e, r)); const d = clamp(dx / (r.width - 22) * (this.max - this.min), this.min - a, this.max - b); this._v.from = snap(a + d, this.step); this.put('to', snap(b + d, this.step)); this.update(); }, up: () => this.emit('change', { from: this.from, to: this.to }) });
    this.$$('b').forEach(h => h.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); one(h.dataset.k, this[h.dataset.k] + d * (this.max - this.min) / 50); } }));
  }
  update() { const f = v => (v - this.min) / (this.max - this.min); this.s.style.cssText = `--a:${f(this.from)};--b:${f(this.to)}`; this.$('output').textContent = fmt(this.from, { decimals: 0 }) + ' à ' + fmt(this.to, { decimals: 0, unit: this.unit }); this.$$('b').forEach(h => aria(h, { 'aria-label': this.label + (h.dataset.k === 'from' ? ', début' : ', fin'), 'aria-valuemin': this.min, 'aria-valuemax': this.max, 'aria-valuenow': this[h.dataset.k] })); }
});
def('XYPad', class extends Base {
  static p = { x: .35, y: .6, labelX: 'Coupure', labelY: 'Résonance' };
  build() {
    this.innerHTML = `<div class="xy lcd" tabindex="0" role="group"><i class="xh"></i><i class="xv"></i><b class="orb"></b><span>${esc(this.labelX)}</span><span>${esc(this.labelY)}</span></div>`; const q = this.q = this.firstChild; this.tr = [];
    const set = (e, r) => { this._v.x = clamp((e.clientX - r.left) / r.width, 0, 1); this._v.y = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); this.update(); this.emit('input', { x: this.x, y: this.y }); };
    drag(q, { down: set, move: set, up: () => this.emit('change', { x: this.x, y: this.y }) });
    q.addEventListener('keydown', e => { const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (d) { e.preventDefault(); this._v.x = clamp(this.x + d[0] * .03, 0, 1); this._v.y = clamp(this.y + d[1] * .03, 0, 1); this.update(); this.emit('change', { x: this.x, y: this.y }); } });
    const c = canvas(q, (g, w, h) => { grid(g, w, h, 8, 6); this.tr.forEach(([x, y, a]) => { g.globalAlpha = a * .5; g.fillStyle = col('accent-300'); g.beginPath(); g.arc(x * w, (1 - y) * h, 3 + 9 * a, 0, TAU); g.fill(); }); g.globalAlpha = 1; });
    tick(this, (t, dt) => { if (!this.tr.length) return; this.tr.forEach(p => p[2] -= dt * 1.8); this.tr = this.tr.filter(p => p[2] > 0); c.paint(); }, false);
  }
  update() { this.q.style.setProperty('--x', this.x); this.q.style.setProperty('--y', 1 - this.y); if (!rm.matches) { this.tr.push([this.x, this.y, 1]); if (this.tr.length > 60) this.tr.shift(); } this.q.setAttribute('aria-label', `${this.labelX} ${Math.round(this.x * 100)} %, ${this.labelY} ${Math.round(this.y * 100)} %`); }
});
def('NumberDrag', class extends Base {
  static p = { value: 124, min: 40, max: 240, step: 1, label: 'Tempo', unit: 'BPM', decimals: 0 };
  build() {
    this.innerHTML = `<label class="nd"><span>${esc(this.label)}</span><div class="nd-b lcd"><button type="button" tabindex="-1" aria-label="Moins">${icon('minus')}</button><div class="nd-v" role="spinbutton" tabindex="0"></div><input hidden inputmode="decimal" aria-label="${esc(this.label)}"><button type="button" tabindex="-1" aria-label="Plus">${icon('plus')}</button></div></label>`;
    const v = this.v = this.$('.nd-v'), i = this.$('input'); let v0; const set = x => this.put('value', snap(clamp(x, this.min, this.max), this.step));
    drag(v, { down: () => { v0 = this.value; }, move: (e, r, dx, dy) => set(v0 + (dx - dy) / (e.shiftKey ? 20 : 4) * this.step), up: () => this.emit('change', { value: this.value }) }); keys(v, this);
    const [a, b] = this.$$('button'); a.onclick = () => set(this.value - this.step); b.onclick = () => set(this.value + this.step);
    const edit = () => { i.hidden = false; v.hidden = true; i.value = String(this.value).replace('.', ','); i.select(); i.focus(); }, done = ok => { if (i.hidden) return; i.hidden = true; v.hidden = false; const n = parseFloat(i.value.replace(',', '.')); if (ok && !isNaN(n)) { set(n); this.emit('change', { value: this.value }); } };
    v.addEventListener('dblclick', edit); v.addEventListener('keydown', e => { if (e.key === 'Enter') edit(); }); i.onblur = () => done(1); i.onkeydown = e => { if (e.key === 'Enter') { done(1); v.focus(); } if (e.key === 'Escape') { done(0); v.focus(); } };
  }
  update() { this.v.innerHTML = `${esc(fmt(this.value, { decimals: this.decimals }))}<small>${esc(this.unit)}</small>`; aria(this.v, { 'aria-label': this.label, 'aria-valuemin': this.min, 'aria-valuemax': this.max, 'aria-valuenow': this.value, 'aria-valuetext': fmt(this.value, this) }); }
});
def('Switch', class extends Base {
  static p = { on: false, label: 'Aimanter à la grille', disabled: false };
  build() { this.innerHTML = `<button type="button" role="switch" class="sw"><i class="well"><b></b></i><span>${esc(this.label)}</span></button>`; this.firstChild.onclick = () => this.put('on', !this.on, 'change'); }
  update() { this.firstChild.setAttribute('aria-checked', this.on); this.firstChild.disabled = this.disabled; }
});
def('Checkbox', class extends Base {
  static p = { checked: false, mixed: false, label: 'Normaliser à l’export' };
  build() { this.innerHTML = `<button type="button" role="checkbox" class="ck"><i class="well"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 6 6L21 4"/></svg></i><span>${esc(this.label)}</span></button>`; this.firstChild.onclick = () => { this._v.mixed = false; this.put('checked', !this.checked, 'change'); }; }
  update() { this.firstChild.setAttribute('aria-checked', this.mixed ? 'mixed' : this.checked); }
});
def('Radio', class extends Base {
  static p = { options: ['44,1 kHz', '48 kHz', '96 kHz'], value: 1, label: 'Fréquence d’échantillonnage' };
  build() { this.innerHTML = `<div role="radiogroup" class="rd" aria-label="${esc(this.label)}"><p>${esc(this.label)}</p>${this.options.map((o, i) => `<button type="button" role="radio" data-i="${i}"><i class="well"><b></b></i><span>${esc(o)}</span></button>`).join('')}</div>`; this.onclick = e => { const b = e.target.closest('button'); if (b) this.put('value', +b.dataset.i, 'change'); }; rove(this, 'button'); }
  update() { this.$$('button').forEach((b, i) => { b.setAttribute('aria-checked', i === this.value); b.tabIndex = i === this.value ? 0 : -1; }); }
});
let uid = 0;
def('Field', class extends Base {
  static p = { value: '', label: 'Nom du projet', hint: '', error: '', icon: '', type: 'text', disabled: false };
  build() { const id = 'gwf' + ++uid; this.innerHTML = `<div class="tf">${this.icon ? icon(this.icon) : ''}<input id="${id}" type="${esc(this.type)}" placeholder=" " aria-describedby="${id}h"><label for="${id}">${esc(this.label)}</label></div><p id="${id}h" class="tf-h"></p>`; this.i = this.$('input'); this.i.oninput = e => { e.stopPropagation(); this._v.value = this.i.value; this._v.error = ''; this.update('error'); this.emit('input', { value: this.value }); }; this.i.onchange = e => { e.stopPropagation(); this.emit('change', { value: this.value }); }; }
  update(k) { if (k !== 'error' && this.i.value !== this.value) this.i.value = this.value; this.i.disabled = this.disabled; const h = this.$('.tf-h'); h.innerHTML = this.error ? icon('warn') + esc(this.error) : esc(this.hint); this.classList.toggle('bad', !!this.error); this.i.setAttribute('aria-invalid', !!this.error); if (k === 'error' && this.error) this.$('.tf').animate([0, -6, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), 320); }
});
def('Search', class extends Base {
  static p = { value: '', placeholder: 'Chercher un son', count: -1 };
  build() { this.innerHTML = `<div class="se"><span>${icon('search')}</span><input type="search" aria-label="${esc(this.placeholder)}" placeholder="${esc(this.placeholder)}"><output></output><button type="button" aria-label="Effacer">${icon('close')}</button></div>`; this.i = this.$('input'); this.i.oninput = e => { e.stopPropagation(); this.put('value', this.i.value); }; this.i.onkeydown = e => { if (e.key === 'Escape') { this.put('value', ''); } }; this.$('button').onclick = () => { this.put('value', ''); this.i.focus(); }; }
  update() { if (this.i.value !== this.value) this.i.value = this.value; this.$('button').hidden = !this.value; this.$('output').textContent = this.value && this.count >= 0 ? this.count + (this.count > 1 ? ' sons' : ' son') : ''; }
});
def('Select', class extends Base {
  static p = { options: ['Interface USB', 'Haut-parleurs', 'Casque Bluetooth'], value: 0, label: 'Sortie audio', icon: '' };
  build() { this.innerHTML = `<div class="slc"><span class="slc-l">${esc(this.label)}</span><button type="button" class="btn-glass" aria-haspopup="menu">${this.icon ? icon(this.icon) : ''}<span></span>${icon('chevron', 'cv-i')}</button></div>`; const b = this.$('button'); b.onclick = e => { b.setAttribute('aria-expanded', true); G.menu(this.options.map((o, i) => ({ label: o, checked: i === this.value, run: () => this.put('value', i, 'change') })), b, e.detail === 0).then(() => b.setAttribute('aria-expanded', false)); }; b.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); this.put('value', clamp(this.value + d, 0, this.options.length - 1), 'change'); } }; }
  update() { const s = this.$('button span'); s.textContent = this.options[this.value]; this.$('button').setAttribute('aria-label', this.label + ' : ' + this.options[this.value]); if (this._built) s.animate([{ transform: 'translateY(6px)', opacity: 0 }, {}], 160); }
});
def('Swatches', class extends Base {
  static p = { value: 0, label: 'Couleur de piste' };
  build() { const n = ['Aqua', 'Lime', 'Soleil', 'Corail', 'Pétale', 'Lavande', 'Lagon', 'Azur']; this.innerHTML = `<div class="swt" role="radiogroup" aria-label="${esc(this.label)}">${n.map((x, i) => `<button type="button" role="radio" class="candy" style="--c:var(--track-${i + 1})" aria-label="${x}" title="${x}" data-i="${i}">${icon('check')}</button>`).join('')}</div>`; this.onclick = e => { const b = e.target.closest('button'); if (b) this.put('value', +b.dataset.i, 'change'); }; rove(this, 'button'); }
  update() { this.$$('button').forEach((b, i) => { b.setAttribute('aria-checked', i === this.value); b.tabIndex = i === this.value ? 0 : -1; }); }
});
def('Wheel', class extends Base {
  static p = { value: 0, spring: true, label: 'Pitch', min: -1, max: 1, step: 0 };
  build() { this.innerHTML = `<div class="wh" role="slider" tabindex="0"><i class="wh-r"></i><b></b></div><span class="wh-l">${esc(this.label)}</span>`; if (!this.spring) this._v.min = 0; const w = this.w = this.firstChild; let v0; drag(w, { down: () => { v0 = this.value; this.back?.(); }, move: (e, r, dx, dy) => this.put('value', clamp(v0 - dy / 55 * (this.spring ? 1 : .6), this.min, this.max)), up: () => { if (!this.spring) return; if (rm.matches) return this.put('value', 0, 'change'); let v = 0, x = this.value, on = 1; this.back = () => { on = 0; }; const f = () => { if (!on) return; v = (v - x * .28) * .72; x += v; this.put('value', x); if (Math.abs(x) + Math.abs(v) > .004) requestAnimationFrame(f); else this.put('value', 0, 'change'); }; f(); } }); keys(w, this); }
  update() { this.w.style.setProperty('--v', this.spring ? this.value : this.value * 2 - 1); aria(this.w, { 'aria-label': this.label, 'aria-orientation': 'vertical', 'aria-valuemin': this.min, 'aria-valuemax': this.max, 'aria-valuenow': +this.value.toFixed(2) }); }
});

// ================================================================ Transport
def('PlayOrb', class extends Base {
  static p = { playing: false, size: 76 };
  build() { this.innerHTML = `<button type="button" class="po" style="width:${this.size}px;height:${this.size}px"><i></i>${icon('play', 'a')}${icon('pause', 'b')}</button>`; this.firstChild.onclick = () => this.put('playing', !this.playing, 'change'); }
  update() { aria(this.firstChild, { 'aria-pressed': this.playing, 'aria-label': this.playing ? 'Pause' : 'Lecture' }); }
});
def('RecordButton', class extends Base {
  static p = { state: 'off', size: 52 };
  build() { this.innerHTML = `<button type="button" class="rb" style="width:${this.size}px;height:${this.size}px"><i></i></button>`; this.firstChild.onclick = () => this.put('state', { off: 'armed', armed: 'on', on: 'off' }[this.state], 'change'); }
  update() { const b = this.firstChild; b.dataset.s = this.state; aria(b, { 'aria-label': { off: 'Armer l’enregistrement', armed: 'Démarrer l’enregistrement', on: 'Arrêter l’enregistrement' }[this.state] }); b.title = b.getAttribute('aria-label'); }
});
const two = n => String(Math.floor(n)).padStart(2, '0');
def('Lcd', class extends Base {
  static p = { beats: 44.5, bpm: 124, signature: 4, mode: 'bars', playing: false, key: 'La mineur' };
  build() { this.innerHTML = `<div class="lc lcd"><button type="button" class="lc-t" title="Changer d’unité"><b></b><small></small></button><div class="lc-m"><span><b class="bp"></b><small>BPM</small></span><span><b class="sg"></b><small>Mesure</small></span><span><b class="ky"></b><small>Tonalité</small></span></div><div class="lc-b"></div></div>`; this.$('.lc-t').onclick = () => this.put('mode', this.mode === 'bars' ? 'time' : 'bars', 'change'); tick(this, (t, dt) => { if (this.playing) this.beats += dt * this.bpm / 60; }, false); }
  update(k) { const b = this.beats, s = b * 60 / this.bpm; this.$('.lc-t b').textContent = this.mode === 'bars' ? `${two(b / this.signature + 1)}.${Math.floor(b % this.signature) + 1}.${Math.floor(b % 1 * 4) + 1}` : `${two(s / 60)}:${two(s % 60)},${two(s % 1 * 100)}`; const q = Math.floor(b % this.signature); if (q !== this.q || k !== 'beats') { this.q = q; this.$('.lc-b').innerHTML = range(this.signature).map(i => `<i class="${i === q ? 'on' : ''}"></i>`).join(''); } if (k === 'beats') return; this.$('.lc-t small').textContent = this.mode === 'bars' ? 'Mesure.temps.pas' : 'Minutes:secondes'; this.$('.bp').textContent = String(this.bpm).replace('.', ','); this.$('.sg').textContent = this.signature + '/4'; this.$('.ky').textContent = this.key; }
});
def('Transport', class extends Base {
  static p = { playing: false, recording: false, loop: true, metro: false, bpm: 124, beats: 44 };
  build() {
    const b = (n, i, l) => `<button type="button" data-a="${n}" aria-label="${l}" title="${l}">${icon(i)}</button>`;
    this.innerHTML = `<div class="tp glass"><div class="tp-g">${b('start', 'start', 'Retour au début')}${b('back', 'rewind', 'Reculer d’une mesure')}</div><fru-play-orb size="62"></fru-play-orb><div class="tp-g r">${b('fwd', 'forward', 'Avancer d’une mesure')}${b('stop', 'stop', 'Arrêter')}</div><fru-record-button size="42"></fru-record-button><fru-lcd></fru-lcd><div class="tp-g r x">${b('loop', 'loop', 'Boucle')}${b('metro', 'metronome', 'Métronome')}</div></div>`;
    this.l = this.$('fru-lcd'); this.l.beats = this.beats; this.l.bpm = this.bpm; const o = this.$('fru-play-orb'), r = this.$('fru-record-button');
    this.addEventListener('change', e => { if (e.target === this) return; e.stopPropagation(); if (e.target === o) this.put('playing', o.playing, 'change'); if (e.target === r) { this.put('recording', r.state === 'on', 'change'); if (r.state === 'on') this.playing = true; } });
    this.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a, l = this.l; if (!a) return; if (a === 'start') l.beats = 0; if (a === 'back') l.beats = Math.max(0, Math.ceil(l.beats / 4 - 1) * 4); if (a === 'fwd') l.beats = Math.floor(l.beats / 4 + 1) * 4; if (a === 'stop') { this.playing = false; r.state = 'off'; this.recording = false; l.beats = 0; } if (a === 'loop' || a === 'metro') this[a] = !this[a]; this.emit('action', { action: a }); };
    let last; tick(this, () => { const n = Math.floor(l0().beats); if (this.playing && this.metro && n !== last) A.click(n % 4 === 0); last = n; }, false); const l0 = () => this.l;
  }
  update() { this.$('fru-play-orb').playing = this.l.playing = this.playing; this.l.bpm = this.bpm; for (const a of ['loop', 'metro']) this.$(`[data-a=${a}]`).setAttribute('aria-pressed', this[a]); }
});
def('TapTempo', class extends Base {
  static p = { value: 124 };
  build() { this.innerHTML = '<button type="button" class="tap glass"><i></i><b></b><span>Tape le tempo</span></button>'; let T = []; this.firstChild.onpointerdown = () => hit(); this.firstChild.onclick = e => { if (e.detail === 0) hit(); }; const hit = () => { const n = performance.now(); if (n - T.at(-1) > 2000) T = []; T.push(n); T = T.slice(-8); A.click(T.length % 4 === 1); this.$('i').animate([{ transform: 'scale(.3)', opacity: .9 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: rm.matches ? 1 : 480, easing: 'ease-out' }); if (T.length > 1) this.put('value', clamp(Math.round(60000 * (T.length - 1) / (n - T[0])), 30, 300), 'change'); }; }
  update() { this.$('b').textContent = this.value; }
});
def('Metronome', class extends Base {
  static p = { bpm: 96, playing: true, sound: false };
  build() { this.innerHTML = `<div class="me">${svgMetro}</div>`; const a = this.$('.arm'), w = this.$('.wgt'); let ph = 0, side = 0; this.firstChild.onclick = () => { this.put('playing', !this.playing, 'change'); this.sound = this.playing; }; aria(this.firstChild, { role: 'button', tabindex: 0, 'aria-label': 'Métronome, marche ou arrêt' }); this.firstChild.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.firstChild.onclick(); } }; tick(this, (t, dt) => { if (this.playing) { ph += dt * this.bpm / 60 * Math.PI; const s = Math.floor(ph / Math.PI + .5); if (s !== side) { side = s; if (this.sound) A.click(s % 4 === 0); } } a.setAttribute('transform', `rotate(${Math.sin(ph) * 26} 60 128)`); w.setAttribute('y', lerp(38, 88, clamp((this.bpm - 40) / 180, 0, 1))); }); }
});
const svgMetro = `<svg viewBox="0 0 120 150" aria-hidden="true"><defs><linearGradient id="gwm" x2="0" y2="1"><stop stop-color="#dff8ff"/><stop offset=".48" stop-color="#7fdcfb"/><stop offset=".5" stop-color="#2bbcf5"/><stop offset="1" stop-color="#8df0ff"/></linearGradient></defs><ellipse cx="60" cy="143" rx="50" ry="5" fill="#003a5c" opacity=".25"/><path d="M46 8h28q5 0 6 5l22 118q1 8-7 8H25q-8 0-7-8L40 13q1-5 6-5z" fill="url(#gwm)" stroke="#0a7fb8"/><path d="M50 18h20l16 92H34z" fill="#04243a" opacity=".85"/><path d="M60 28v78" stroke="#7fb4cc" stroke-dasharray="1 7"/><g class="arm"><path d="M60 128V20" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect class="wgt" x="50" y="48" width="20" height="14" rx="4" fill="#97de2b" stroke="#4d8a00"/></g><path d="M27 112h66l4 20q0 3-4 3H27q-4 0-4-3z" fill="#e6fbff" opacity=".85"/><path d="M44 11h32l6 30q-24 10-44 0z" fill="#fff" opacity=".35"/></svg>`;
def('CountIn', class extends Base {
  static p = { from: 4, bpm: 110 };
  build() { this.innerHTML = '<div class="ci"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle class="p" cx="50" cy="50" r="44" pathLength="1"/></svg><b aria-live="assertive"></b></div>'; this.$('b').textContent = this.from; }
  /** Lance le décompte ; la promesse se résout sur le premier temps. */
  async start() { const id = this.id_ = {}; const p = this.$('.p'), b = this.$('b'); for (let i = this.from; i > 0; i--) { if (id !== this.id_) return; b.textContent = i; A.click(i === this.from); const d = 60000 / this.bpm; if (!rm.matches) { b.animate([{ transform: 'scale(1.5)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: .25 }, { transform: 'scale(.9)', opacity: .7 }], d); p.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }], d); } await new Promise(r => setTimeout(r, d)); } if (id !== this.id_) return; b.textContent = 'Rec'; this.emit('done', {}); burst(this.firstChild, 9, 'var(--stop-500)'); setTimeout(() => { if (id === this.id_) b.textContent = this.from; }, 1200); }
});

// ================================================================ Séquence
const KIT = ['Kick', 'Snare', 'Charley', 'Ouvert', 'Tom', 'Clap', 'Clave', 'Bloc'];
def('StepSequencer', class extends Base {
  static p = { rows: ['Kick', 'Snare', 'Charley', 'Clap'], steps: 16, bpm: 124, playing: false, pattern: [[1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, .5], [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], [.5, 0, 1, 0, .5, 0, 1, 0, .5, 0, 1, 0, .5, 0, 1, .4], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, .6, 0]] };
  build() {
    this.innerHTML = `<div class="ss" style="--n:${this.steps}">${this.rows.map((r, y) => `<div class="ss-r" style="--c:var(--track-${y % 8 + 1})"><button type="button" class="ss-n" data-y="${y}"><i></i>${esc(r)}</button><div class="ss-s">${range(this.steps).map(x => `<button type="button" class="st" data-x="${x}" data-y="${y}"><i></i></button>`).join('')}</div></div>`).join('')}</div>`;
    let paint, v0, cell, moved; const at = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.st');
    const set = (c, v) => { this.pattern[c.dataset.y][c.dataset.x] = v; this.cell(c); this.emit('input', { row: +c.dataset.y, step: +c.dataset.x, velocity: v }); };
    this.addEventListener('pointerdown', e => { const n = e.target.closest('.ss-n'); if (n) { this.hit(+n.dataset.y, 1); this.emit('preview', { row: +n.dataset.y }); return; } const c = e.target.closest('.st'); if (!c) return; e.preventDefault(); c.focus(); cell = c; v0 = this.pattern[c.dataset.y][c.dataset.x]; moved = 0; paint = v0 ? 0 : 1; if (e.altKey || e.button) paint = -1; else { set(c, paint); if (paint) { this.hit(+c.dataset.y, 1); } }
      const y0 = e.clientY, m = e => { if (paint === -1) return set(cell, clamp((v0 || 1) - (e.clientY - y0) / 80, .15, 1)); const t = at(e); if (t && this.contains(t) && t !== cell) { cell = t; if (!!this.pattern[t.dataset.y][t.dataset.x] !== !!paint) set(t, paint); } }, u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); this.emit('change', { pattern: this.pattern }); }; addEventListener('pointermove', m); addEventListener('pointerup', u); });
    this.addEventListener('contextmenu', e => { if (e.target.closest('.st')) e.preventDefault(); });
    this.addEventListener('click', e => { const c = e.target.closest('.st'); if (c && e.detail === 0) set(c, this.pattern[c.dataset.y][c.dataset.x] ? 0 : 1); });
    this.addEventListener('keydown', e => { const c = e.target.closest?.('.st'), d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key]; if (!c || !d) return; e.preventDefault(); this.$(`.st[data-x="${clamp(+c.dataset.x + d[0], 0, this.steps - 1)}"][data-y="${clamp(+c.dataset.y + d[1], 0, this.rows.length - 1)}"]`).focus(); });
    let pos = 0, last = -1; tick(this, (t, dt) => { if (!this.playing) { if (last >= 0) { this.$$('.now').forEach(c => c.classList.remove('now')); last = -1; pos = 0; } return; } pos += dt * this.bpm / 15; const s = Math.floor(pos) % this.steps; if (s === last) return; last = s; this.$$('.now').forEach(c => c.classList.remove('now')); this.$$(`.st[data-x="${s}"]`).forEach((c, y) => { c.classList.add('now'); const v = this.pattern[y][s]; if (v) { this.hit(y, v); this.emit('trigger', { row: y, step: s, velocity: v }); if (!rm.matches) c.firstChild.animate([{ transform: 'scale(1.28)', filter: 'brightness(1.4)' }, {}], 260); } }); }, false);
  }
  hit(y, v) { const n = this.$$('.ss-n i')[y]; n.animate([{ opacity: 1, transform: 'scale(1.5)' }, { opacity: .8, transform: 'none' }], 220); const k = KIT.indexOf(this.rows[y]); A.drum(k < 0 ? y : k, v); }
  cell(c) { const v = this.pattern[c.dataset.y][c.dataset.x]; c.style.setProperty('--v', v); c.classList.toggle('on', v > 0); aria(c, { 'aria-pressed': v > 0, 'aria-label': `${this.rows[c.dataset.y]}, pas ${+c.dataset.x + 1}` }); }
  update(k) { if (k !== 'playing' && k !== 'bpm') this.$$('.st').forEach(c => this.cell(c)); }
});
def('DrumPads', class extends Base {
  static p = { labels: [...KIT, 'Kick 2', 'Rim', 'Shaker', 'Crash', 'Tom bas', 'Snap', 'Cloche', 'Voix'], bank: 'A' };
  build() { const K = '1234azerqsdfwxcv'; this.innerHTML = `<div class="dp">${this.labels.map((l, i) => `<button type="button" class="pad candy" data-i="${i}" style="--c:var(--track-${i % 8 + 1})"><span>${esc(l)}</span><kbd>${K[i].toUpperCase()}</kbd></button>`).join('')}</div>`; const hit = (i, v = 1) => { const p = this.$$('.pad')[i]; if (!p) return; A.drum(i, v); this.emit('hit', { pad: i, velocity: v }); p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit'); p.style.setProperty('--vel', v); }; this.hit = hit; this.onpointerdown = e => { const p = e.target.closest('.pad'); if (p) { const r = p.getBoundingClientRect(); hit(+p.dataset.i, clamp(1.15 - Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / r.width, .4, 1)); } }; this.onclick = e => { if (e.detail === 0) hit(+e.target.closest('.pad').dataset.i); }; this.addEventListener('keydown', e => { const i = K.indexOf(e.key.toLowerCase()); if (i >= 0 && !e.repeat && !e.ctrlKey && !e.metaKey) hit(i); }); }
});
def('Piano', class extends Base {
  static p = { from: 48, octaves: 2, held: [], scale: [] };
  build() {
    const all = range(this.octaves * 12 + 1).map(i => i + this.from), W = all.filter(m => !isBlack(m)); this.innerHTML = `<div class="pn" tabindex="0" role="group" aria-label="Clavier de piano">${all.map(m => { const b = isBlack(m), i = W.filter(x => x < m).length; return `<i class="${b ? 'bk' : 'wk'}" data-m="${m}" style="left:${pct((b ? i - .3 : i) / W.length)};width:${pct((b ? .6 : 1) / W.length)}">${m % 12 === 0 ? `<s>${noteName(m)}</s>` : ''}</i>`; }).join('')}</div>`; const P = this.firstChild; let cur = null;
    const on = m => { if (m === cur) return; if (cur !== null) this.release(cur); cur = m; if (m !== null) this.press(m); }, at = e => { const k = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-m]'); return k && this.contains(k) ? +k.dataset.m : null; };
    P.addEventListener('pointerdown', e => { P.setPointerCapture(e.pointerId); P.focus(); on(at(e)); }); P.addEventListener('pointermove', e => { if (e.buttons) on(at(e)); }); for (const x of ['pointerup', 'pointercancel']) P.addEventListener(x, () => on(null)); P.classList.add('drag');
    const K = 'qzsedftgyhujkolpm', dn = {}; P.addEventListener('keydown', e => { const i = K.indexOf(e.key.toLowerCase()); if (i >= 0 && !dn[e.key] && !e.ctrlKey && !e.metaKey) { dn[e.key] = this.from + i; this.press(dn[e.key]); } }); P.addEventListener('keyup', e => { if (dn[e.key]) { this.release(dn[e.key]); delete dn[e.key]; } }); P.addEventListener('blur', () => { for (const k in dn) { this.release(dn[k]); delete dn[k]; } });
  }
  press(m) { this.$(`[data-m="${m}"]`)?.classList.add('dn'); A.note(m, .9); this.emit('noteon', { note: m, velocity: .8 }); }
  release(m) { this.$(`[data-m="${m}"]`)?.classList.remove('dn'); this.emit('noteoff', { note: m }); }
  update() { this.$$('[data-m]').forEach(k => { k.classList.toggle('hl', this.held.includes(+k.dataset.m)); k.classList.toggle('sc', this.scale.includes(+k.dataset.m % 12)); }); }
});
def('PianoRoll', class extends Base {
  static p = { low: 57, high: 76, beats: 8, grid: .25, bpm: 112, playing: false, color: 1, notes: [{ n: 69, s: 0, l: .75, v: .9 }, { n: 72, s: 1, l: .5, v: .7 }, { n: 76, s: 1.5, l: 1, v: .8 }, { n: 74, s: 3, l: .5, v: .6 }, { n: 65, s: 4, l: 1.5, v: .9 }, { n: 69, s: 4, l: 1.5, v: .7 }, { n: 72, s: 6, l: .5, v: .8 }, { n: 67, s: 6.5, l: 1.25, v: .9 }] };
  build() {
    const N = this.high - this.low + 1; this.innerHTML = `<div class="pr" style="--rows:${N};--beats:${this.beats};--c:var(--track-${this.color})"><div class="pr-k">${range(N).map(i => { const m = this.high - i; return `<i class="${isBlack(m) ? 'b' : ''}" data-m="${m}">${m % 12 === 0 || m % 12 === 9 ? noteName(m) : ''}</i>`; }).join('')}</div><div class="pr-g" tabindex="0" role="application" aria-label="Rouleau piano. Clic pour écrire, glisser pour déplacer, bord droit pour allonger, Suppr pour effacer.">${range(N).map(i => `<u class="${isBlack(this.high - i) ? 'b' : ''}"></u>`).join('')}<div class="pr-n"></div><div class="ph"></div></div></div>`;
    const g = this.g = this.$('.pr-g'); this.sel = new Set(); g.classList.add('drag');
    this.$('.pr-k').onpointerdown = e => { if (e.target.dataset.m) { A.note(+e.target.dataset.m); e.target.animate([{ background: 'var(--accent-500)' }, {}], 300); } };
    g.addEventListener('pointerdown', e => {
      const r = g.getBoundingClientRect(), bx = e => (e.clientX - r.left) / r.width * this.beats, ny = e => clamp(this.high - Math.floor((e.clientY - r.top) / r.height * N), this.low, this.high), q = v => Math.floor(v / this.grid) * this.grid; g.focus();
      let el = e.target.closest('.nt'), n = el && this.notes[+el.dataset.i], mode = 'move';
      if (n && (e.button === 2 || e.altKey)) { this.notes.splice(this.notes.indexOf(n), 1); this.sel.clear(); this.draw(); return this.emit('change', { notes: this.notes }); }
      if (e.button) return;
      if (!n) { n = { n: ny(e), s: q(bx(e)), l: this.grid * 2, v: .8, born: 1 }; this.notes.push(n); mode = 'size'; A.note(n.n, .3); } else if (e.clientX > el.getBoundingClientRect().right - 9) mode = 'size';
      if (!this.sel.has(n)) { if (!e.shiftKey) this.sel.clear(); this.sel.add(n); } const x0 = bx(e), y0 = ny(e), o = [...this.sel].map(n => ({ n, s: n.s, p: n.n, l: n.l })); this.draw(); delete n.born; g.setPointerCapture(e.pointerId); let lp = n.n;
      const m = e => { const dx = Math.round((bx(e) - x0) / this.grid) * this.grid, dy = ny(e) - y0; for (const k of o) if (mode === 'size') k.n.l = clamp(k.l + dx, this.grid, this.beats - k.s); else { k.n.s = clamp(k.s + dx, 0, this.beats - k.l); k.n.n = clamp(k.p + dy, this.low, this.high); } if (n.n !== lp) A.note(lp = n.n, .2); this.draw(); }, u = () => { g.removeEventListener('pointermove', m); g.removeEventListener('pointerup', u); this.emit('change', { notes: this.notes }); };
      g.addEventListener('pointermove', m); g.addEventListener('pointerup', u);
    });
    g.addEventListener('contextmenu', e => e.preventDefault());
    g.addEventListener('keydown', e => { const S = [...this.sel]; if (e.key === 'Delete' || e.key === 'Backspace') { this._v.notes = this.notes.filter(n => !this.sel.has(n)); this.sel.clear(); } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) this.notes.forEach(n => this.sel.add(n)); else { const d = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]; if (!d || !S.length) return; for (const n of S) { n.s = clamp(n.s + d[0] * this.grid, 0, this.beats - n.l); n.n = clamp(n.n + d[1] * (e.shiftKey ? 12 : 1), this.low, this.high); } if (d[1]) A.note(S[0].n, .2); } e.preventDefault(); this.draw(); this.emit('change', { notes: this.notes }); });
    let p = 0; const ph = this.$('.ph'); tick(this, (t, dt) => { ph.hidden = !this.playing; if (!this.playing) { p = 0; return; } const a = p; p += dt * this.bpm / 60; ph.style.left = pct((p % this.beats) / this.beats); this.notes.forEach((n, i) => { for (const o of [0, this.beats]) if (n.s + o >= a && n.s + o < p) { A.note(n.n, n.l * 60 / this.bpm * .9, 'triangle', n.v * .6); const el = this.$$('.nt')[i]; if (!rm.matches) el?.animate([{ filter: 'brightness(1.6)', transform: 'scale(1.06)' }, {}], 300); } }); if (p >= this.beats) p -= this.beats; }, false);
  }
  draw() { const N = this.high - this.low + 1; this.$('.pr-n').innerHTML = this.notes.map((n, i) => `<b class="nt candy ${this.sel.has(n) ? 'sel' : ''} ${n.born ? 'born' : ''}" data-i="${i}" style="left:${pct(n.s / this.beats)};width:${pct(n.l / this.beats)};top:${pct((this.high - n.n) / N)};height:${pct(1 / N)};--v:${n.v}"><span>${noteName(n.n)}</span></b>`).join(''); }
  update(k) { if (k !== 'playing' && k !== 'bpm') this.draw(); }
});
def('VelocityLane', class extends Base {
  static p = { values: [.9, .5, .7, .4, 1, .5, .65, .35, .9, .45, .7, .5, 1, .6, .8, .95], color: 1, label: 'Vélocité' };
  build() { this.innerHTML = `<div class="vl well" role="group" aria-label="${esc(this.label)}" style="--c:var(--track-${this.color})">${this.values.map((_, i) => `<i tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="127" aria-label="Pas ${i + 1}"><b></b></i>`).join('')}</div>`; const h = this.firstChild; let li; const set = (e, r) => { const i = clamp(Math.floor((e.clientX - r.left) / r.width * this.values.length), 0, this.values.length - 1), v = clamp(1 - (e.clientY - r.top) / r.height, .02, 1), a = li ?? i; for (let j = Math.min(a, i); j <= Math.max(a, i); j++) this.values[j] = v; li = i; this.update(); this.emit('input', { values: this.values }); }; drag(h, { down: (e, r) => { li = null; set(e, r); }, move: set, up: () => this.emit('change', { values: this.values }) }); this.$$('i').forEach((el, i) => el.onkeydown = e => { const d = { ArrowUp: .05, ArrowDown: -.05 }[e.key]; if (d) { e.preventDefault(); this.values[i] = clamp(this.values[i] + d, .02, 1); this.update(); } }); }
  update() { this.$$('i').forEach((el, i) => { el.style.setProperty('--v', this.values[i]); el.setAttribute('aria-valuenow', Math.round(this.values[i] * 127)); }); }
});
def('PatternBank', class extends Base {
  static p = { count: 16, value: 0, queued: -1, filled: [0, 1, 2, 4, 5, 8] };
  build() { this.innerHTML = `<div class="pb" role="group" aria-label="Motifs">${range(this.count).map(i => `<button type="button" data-i="${i}"><b>${'ABCD'[i >> 2]}${i % 4 + 1}</b><svg viewBox="0 0 32 8" aria-hidden="true">${range(8).map(k => `<rect x="${k * 4}" y="${(i * 7 + k * 5) % 3 * 2.500}" width="3" height="2" rx=".6"/>`).join('')}</svg></button>`).join('')}</div>`; this.onclick = e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i; if (i === this.value) return; this.put('queued', i, 'change'); clearTimeout(this.t); this.t = setTimeout(() => { this._v.queued = -1; this.put('value', i, 'change'); }, this.wait ?? 1300); }; }
  update() { this.$$('button').forEach((b, i) => { b.className = i === this.value ? 'candy go on' : i === this.queued ? 'candy warn q' : 'btn-glass'; b.classList.toggle('nil', !this.filled.includes(i)); b.setAttribute('aria-pressed', i === this.value); }); }
});
def('KeyWheel', class extends Base {
  static p = { value: 9, mode: 'mineur' };
  build() { const F = range(12).map(i => i * 7 % 12), P = (r, a) => `${(100 + r * Math.sin(a)).toFixed(1)} ${(100 - r * Math.cos(a)).toFixed(1)}`; this.F = F; this.innerHTML = `<div class="kw"><svg viewBox="0 0 200 200"><defs><radialGradient id="gwk" cy=".3"><stop stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><g class="ro">${F.map((n, i) => { const a = (i - .5) * TAU / 12, b = (i + .5) * TAU / 12, m = i * TAU / 12; return `<g tabindex="0" role="button" data-n="${n}" aria-label="${NOTES[n]}"><path d="M${P(94, a)}A94 94 0 0 1 ${P(94, b)}L${P(54, b)}A54 54 0 0 0 ${P(54, a)}z"/><text x="${P(74, m).split(' ')[0]}" y="${P(74, m).split(' ')[1]}" dy=".35em">${NOTES[n]}</text></g>`; }).join('')}</g><circle cx="100" cy="100" r="93" fill="url(#gwk)" pointer-events="none" opacity=".45"/></svg><button type="button" class="kw-c glass"><b></b><span></span></button></div>`; const pick = e => { const g = e.target.closest('[data-n]'); if (g) { this.put('value', +g.dataset.n, 'change'); const r = 57 + this.value, m = this.mode === 'mineur'; [0, m ? 3 : 4, 7].forEach((k, i) => setTimeout(() => A.note(r + k, .9), i * 70)); } }; this.$('svg').onclick = pick; this.$('svg').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } }; this.$('.kw-c').onclick = () => this.put('mode', this.mode === 'mineur' ? 'majeur' : 'mineur', 'change'); }
  get scale() { return (this.mode === 'mineur' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(k => (k + this.value) % 12); }
  update() { const S = this.scale; this.$$('[data-n]').forEach(g => { const n = +g.dataset.n; g.setAttribute('class', n === this.value ? 'root' : S.includes(n) ? 'in' : ''); g.setAttribute('aria-pressed', n === this.value); }); this.$('.kw-c b').textContent = NOTES[this.value]; this.$('.kw-c span').textContent = this.mode; }
});
def('Arpeggiator', class extends Base {
  static p = { mode: 0, rate: 1, octaves: 2, on: false, chord: [57, 60, 64] };
  build() { this.innerHTML = `<div class="ar glass"><div class="ar-v lcd"></div><div class="ar-c"><fru-segmented label="Sens" value="${this.mode}" options='["Haut","Bas","Va-et-vient","Hasard"]'></fru-segmented><fru-segmented label="Vitesse" value="${this.rate}" options='["1/8","1/16","1/32"]'></fru-segmented><fru-toggle label="Jouer" name="Arpège" icon="play" tone="go"></fru-toggle></div></div>`; const [a, b] = this.$$('fru-segmented'); this.addEventListener('change', e => { if (e.target === this) return; e.stopPropagation(); if (e.target === a) this.mode = a.value; if (e.target === b) this.rate = b.value; if (e.target.tagName === 'FRU-TOGGLE') this.on = e.target.on; this.emit('change', { mode: this.mode, rate: this.rate, on: this.on }); }); let p = 0, l = -1; this.i = 0; const c = canvas(this.$('.ar-v'), (g, w, h) => { const S = this.seq(), n = S.length, lo = Math.min(...S) - 2, hi = Math.max(...S) + 2; grid(g, w, h, n, 4); S.forEach((m, i) => { const x = i / n * w + 4, y = h - (m - lo) / (hi - lo) * h, on = this.on && i === this.i % n; g.fillStyle = on ? col('go-500') : col('accent-500'); if (on) { g.shadowColor = col('go-300'); g.shadowBlur = 14; } rrect(g, x, y - 5, w / n - 8, 10, 4); g.fill(); g.shadowBlur = 0; }); }); this.c = c; tick(this, (t, dt) => { if (!this.on) return; p += dt * [4, 8, 16][this.rate]; const i = Math.floor(p); if (i !== l) { l = this.i = i; const S = this.seq(); A.note(S[i % S.length] + 12, .22); c.paint(); } }, false); }
  seq() { const S = range(this.octaves).flatMap(o => this.chord.map(n => n + o * 12)); return this.mode === 1 ? S.reverse() : this.mode === 2 ? [...S, ...S.slice(1, -1).reverse()] : this.mode === 3 ? S.map((_, i) => S[i * 5 % S.length]).concat(S.map((_, i) => S[(i * 7 + 2) % S.length])) : S; }
  update() { this.$('fru-toggle').on = this.on; this.c.paint(); }
});

// ================================================================ Arrangement
const midiSvg = seed => { const r = rnd(seed + 3); return `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">${range(14).map(i => `<rect x="${i * 7 + 1}" y="${4 + Math.floor(r() * 8) * 4}" width="${3 + r() * 6}" height="3" rx="1"/>`).join('')}</svg>`; };
const waveSvg = seed => { const v = simWave(seed, 90); return `<svg viewBox="0 0 90 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 20${v.map((a, i) => `L${i} ${(20 - a * 18).toFixed(1)}`).join('')}L90 20${v.map((a, i) => `L${89 - i} ${(20 + v[89 - i] * 17).toFixed(1)}`).join('')}z"/></svg>`; };
def('Ruler', class extends Base {
  static p = { bars: 16, position: 5.5, loopFrom: 4, loopTo: 8, loop: true, markers: [{ at: 0, label: 'Intro' }, { at: 4, label: 'Couplet' }, { at: 8, label: 'Refrain' }, { at: 12, label: 'Pont' }] };
  build() { this.innerHTML = `<div class="ru" tabindex="0" role="slider" aria-label="Position"><div class="ru-m"></div><div class="ru-l candy accent"><i data-k="loopFrom"></i><i data-k="loopTo"></i></div><div class="ru-t">${range(this.bars).map(i => `<s style="left:${pct(i / this.bars)}">${i + 1}</s>`).join('')}</div><b class="ru-p"></b></div>`; const r0 = this.firstChild; let k, a, b; const at = (e, r) => clamp((e.clientX - r.left) / r.width * this.bars, 0, this.bars); drag(r0, { down: (e, r) => { k = e.target.dataset.k || (e.target.closest('.ru-l') ? 'both' : 'position'); a = this.loopFrom; b = this.loopTo; if (k === 'position') this.put('position', at(e, r)); }, move: (e, r, dx) => { const v = Math.round(at(e, r)); if (k === 'position') this.put(k, at(e, r)); else if (k === 'loopFrom') this.put(k, Math.min(v, b - 1)); else if (k === 'loopTo') this.put(k, Math.max(v, a + 1)); else { const d = clamp(Math.round(dx / r.width * this.bars), -a, this.bars - b); this.loopFrom = a + d; this.put('loopTo', b + d); } }, up: () => this.emit('change', { position: this.position, loopFrom: this.loopFrom, loopTo: this.loopTo }) }); r0.addEventListener('dblclick', e => { if (e.target.closest('.ru-l')) this.put('loop', !this.loop, 'change'); }); keys(r0, { min: 0, max: this.bars, step: .25, get position() { return self.position; }, set position(v) { self.position = v; }, put: (k, v) => this.put(k, v), emit: (n, d) => this.emit(n, d) }, 'position'); const self = this; }
  update() { const f = v => pct(v / this.bars), l = this.$('.ru-l'); l.style.left = f(this.loopFrom); l.style.width = f(this.loopTo - this.loopFrom); l.classList.toggle('off', !this.loop); this.$('.ru-p').style.left = f(this.position); this.$('.ru-m').innerHTML = this.markers.map(m => `<span style="left:${f(m.at)}">${esc(m.label)}</span>`).join(''); aria(this.firstChild, { 'aria-valuemin': 1, 'aria-valuemax': this.bars + 1, 'aria-valuenow': +(this.position + 1).toFixed(2) }); }
});
def('TrackHeader', class extends Base {
  static p = { name: 'Basse', color: 0, icon: 'wave', mute: false, solo: false, armed: false, volume: 78, demo: false, selected: false };
  build() { this.innerHTML = `<div class="th glass"><span class="th-i candy">${icon(this.icon)}</span><div class="th-m"><input aria-label="Nom de la piste" spellcheck="false"><div class="th-l" role="slider" tabindex="0" aria-label="Volume"><i></i><b></b></div></div><div class="th-b"><fru-toggle label="M" name="Muet"></fru-toggle><fru-toggle label="S" name="Solo" tone="warn"></fru-toggle><fru-toggle label="" icon="record" name="Armer" tone="stop"></fru-toggle></div></div>`; const [m, s, a] = this.$$('fru-toggle'), i = this.$('input'), l = this.$('.th-l'); this.addEventListener('change', e => { if (e.target === this) return; e.stopPropagation(); if (e.target === m) this.mute = m.on; if (e.target === s) this.solo = s.on; if (e.target === a) this.armed = a.on; if (e.target === i) this._v.name = i.value; this.emit('change', { name: this.name, mute: this.mute, solo: this.solo, armed: this.armed }); }); i.oninput = e => e.stopPropagation(); i.onkeydown = e => { if (e.key === 'Enter') i.blur(); }; const set = (e, r) => this.put('volume', clamp((e.clientX - r.left) / r.width, 0, 1) * 100); drag(l, { down: set, move: set }); keys(l, { min: 0, max: 100, get volume() { return self.volume; }, put: (k, v) => this.put(k, v), emit() {} }, 'volume'); const self = this; const f = this.$('.th-l i'); tick(this, t => { if (this.demo) f.style.transform = `scaleX(${this.mute ? 0 : sim(t, this.color) * this.volume / 100})`; }); }
  update() { const h = this.firstChild, [m, s, a] = this.$$('fru-toggle'); h.style.setProperty('--c', `var(--track-${this.color % 8 + 1})`); h.classList.toggle('muted', this.mute); h.classList.toggle('sel', this.selected); m.on = this.mute; s.on = this.solo; a.on = this.armed; if (this.$('input').value !== this.name) this.$('input').value = this.name; this.$('.th-l b').style.left = this.volume + '%'; aria(this.$('.th-l'), { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(this.volume) }); }
});
def('Clip', class extends Base {
  static p = { name: 'Basse ronde', type: 'midi', color: 0, seed: 1, selected: false, muted: false, looped: false };
  build() { this.innerHTML = '<div class="cl candy" tabindex="0" role="button"></div>'; this.firstChild.onclick = () => this.put('selected', !this.selected, 'change'); this.firstChild.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.firstChild.onclick(); } }; }
  update() { const c = this.firstChild; c.className = `cl candy ${this.selected ? 'sel' : ''} ${this.muted ? 'muted' : ''}`; c.style.setProperty('--c', `var(--track-${this.color % 8 + 1})`); c.setAttribute('aria-pressed', this.selected); c.innerHTML = `<header>${icon(this.muted ? 'mute' : this.type === 'midi' ? 'piano' : 'wave')}<span>${esc(this.name)}</span>${this.looped ? icon('loop') : ''}</header>${this.type === 'midi' ? midiSvg(this.seed) : waveSvg(this.seed)}<i class="hl"></i><i class="hr"></i>`; }
});
def('Arrangement', class extends Base {
  static p = { bars: 12, bpm: 124, playing: false, position: 2, tracks: [{ name: 'Batterie', color: 0 }, { name: 'Basse', color: 1 }, { name: 'Nappes', color: 4 }, { name: 'Voix', color: 3 }], clips: [{ t: 0, s: 0, l: 4, name: 'Beat A', type: 'midi' }, { t: 0, s: 4, l: 6, name: 'Beat B', type: 'midi' }, { t: 1, s: 2, l: 4, name: 'Basse ronde', type: 'midi' }, { t: 1, s: 7, l: 4, name: 'Basse haute', type: 'midi' }, { t: 2, s: 0, l: 7, name: 'Prairie', type: 'audio' }, { t: 3, s: 4, l: 3, name: 'Prise 3', type: 'audio' }, { t: 3, s: 8, l: 3, name: 'Chœurs', type: 'audio' }] };
  build() {
    const T = this.tracks.length; this.innerHTML = `<div class="an" style="--bars:${this.bars};--t:${T}"><div class="an-h">${this.tracks.map(t => `<span style="--c:var(--track-${t.color + 1})"><i class="candy"></i>${esc(t.name)}</span>`).join('')}</div><div class="an-b" tabindex="0" role="application" aria-label="Arrangement. Glisser un clip pour le déplacer, son bord pour le rogner, Suppr pour l’effacer, D pour le dupliquer."><div class="an-r">${range(this.bars).map(i => `<s>${i + 1}</s>`).join('')}</div><div class="an-l">${range(T).map(() => '<u></u>').join('')}<div class="an-c"></div><b class="ph"></b></div></div></div>`;
    const L = this.$('.an-l'), B = this.$('.an-b'); this.sel = null; this.draw();
    drag(this.$('.an-r'), { down: (e, r) => this.put('position', (e.clientX - r.left) / r.width * this.bars), move: (e, r) => this.put('position', clamp((e.clientX - r.left) / r.width, 0, .999) * this.bars) });
    L.classList.add('drag'); L.addEventListener('pointerdown', e => { const el = e.target.closest('.cl'), r = L.getBoundingClientRect(); this.sel = el ? this.clips[+el.dataset.i] : null; this.mark(); if (!el || e.button) return; const c = this.sel, o = { ...c }, cr = el.getBoundingClientRect(), k = e.clientX < cr.left + 9 ? 'l' : e.clientX > cr.right - 9 ? 'r' : 'm', x0 = e.clientX, y0 = e.clientY; L.setPointerCapture(e.pointerId); el.classList.add('lift'); const st = e => e.shiftKey ? .25 : 1; const m = e => { const d = Math.round((e.clientX - x0) / r.width * this.bars / st(e)) * st(e); if (k === 'm') { c.s = clamp(o.s + d, 0, this.bars - c.l); c.t = clamp(o.t + Math.round((e.clientY - y0) / r.height * T), 0, T - 1); } if (k === 'r') c.l = clamp(o.l + d, .5, this.bars - c.s); if (k === 'l') { const z = clamp(d, -o.s, o.l - .5); c.s = o.s + z; c.l = o.l - z; } this.place(el, c); }, u = () => { L.removeEventListener('pointermove', m); L.removeEventListener('pointerup', u); el.classList.remove('lift'); this.emit('change', { clips: this.clips }); }; L.addEventListener('pointermove', m); L.addEventListener('pointerup', u); });
    B.addEventListener('keydown', e => { const c = this.sel; if (!c) return; const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { c.s = clamp(c.s + d[0], 0, this.bars - c.l); c.t = clamp(c.t + d[1], 0, T - 1); } else if (e.key === 'Delete' || e.key === 'Backspace') { this.clips.splice(this.clips.indexOf(c), 1); this.sel = null; } else if (e.key.toLowerCase() === 'd') { const n = { ...c, s: clamp(c.s + c.l, 0, this.bars - c.l) }; this.clips.push(n); this.sel = n; } else return; e.preventDefault(); this.draw(); this.emit('change', { clips: this.clips }); });
    tick(this, (t, dt) => { if (!this.playing) return; this.position = (this.position + dt * this.bpm / 240) % this.bars; }, false);
  }
  place(el, c) { el.style.cssText = `left:${pct(c.s / this.bars)};width:${pct(c.l / this.bars)};top:${pct(c.t / this.tracks.length)};height:${pct(1 / this.tracks.length)};--c:var(--track-${this.tracks[c.t].color + 1})`; }
  draw() { this.$('.an-c').innerHTML = this.clips.map((c, i) => `<div class="cl candy" data-i="${i}"><header>${icon(c.type === 'midi' ? 'piano' : 'wave')}<span>${esc(c.name)}</span></header>${c.type === 'midi' ? midiSvg(i + 1) : waveSvg(i + 1)}</div>`).join(''); this.$$('.cl').forEach((el, i) => this.place(el, this.clips[i])); this.mark(); }
  mark() { this.$$('.cl').forEach((el, i) => el.classList.toggle('sel', this.clips[i] === this.sel)); }
  update(k) { this.$('.ph').style.left = pct(this.position / this.bars); if (k === 'clips') this.draw(); }
});
def('AutomationLane', class extends Base {
  static p = { points: [[0, .3], [.2, .3], [.42, .85], [.6, .5], [.8, .7], [1, .25]], label: 'Coupure du filtre', color: 2 };
  build() { this.innerHTML = `<div class="au lcd" tabindex="0" role="application" aria-label="Automation : ${esc(this.label)}. Clic pour ajouter un point, double clic pour l’effacer."><span class="au-l">${esc(this.label)}</span><output></output></div>`; const h = this.firstChild, o = this.$('output'); let i = -1; this.hi = -1; const c = this.c = canvas(h, (g, w, H) => { grid(g, w, H, 16, 4); const P = this.points, C = trackCol(this.color); const f = x => { let k = P.findIndex(p => p[0] >= x); if (k <= 0) return (1 - P[0][1]) * (H - 20) + 10; const a = P[k - 1], b = P[k], t = (x - a[0]) / (b[0] - a[0] || 1); return (1 - lerp(a[1], b[1], t)) * (H - 20) + 10; }; curve(g, w, H, f, C, true, 300); P.forEach((p, k) => { const x = p[0] * w, y = (1 - p[1]) * (H - 20) + 10; g.beginPath(); g.arc(clamp(x, 6, w - 6), y, k === this.hi ? 8 : 5.5, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = C; g.stroke(); }); });
    const near = (e, r) => this.points.findIndex(p => Math.hypot(p[0] * r.width - (e.clientX - r.left), (1 - p[1]) * (r.height - 20) + 10 - (e.clientY - r.top)) < 16), pt = (e, r) => [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top - 10) / (r.height - 20), 0, 1)]; const show = () => { o.textContent = this.hi >= 0 ? Math.round(this.points[this.hi][1] * 100) + ' %' : ''; c.paint(); };
    drag(h, { down: (e, r) => { i = near(e, r); if (i < 0) { const p = pt(e, r); i = this.points.findIndex(q => q[0] > p[0]); if (i < 0) i = this.points.length - 1; this.points.splice(i, 0, p); } this.hi = i; show(); }, move: (e, r) => { const p = pt(e, r), P = this.points, n = P.length - 1; P[i] = [i === 0 ? 0 : i === n ? 1 : clamp(p[0], P[i - 1][0], P[i + 1][0]), p[1]]; show(); this.emit('input', { points: P }); }, up: () => this.emit('change', { points: this.points }) });
    h.addEventListener('pointermove', e => { if (e.buttons) return; const k = near(e, h.getBoundingClientRect()); if (k !== this.hi) { this.hi = k; show(); } }); const rmv = k => { if (k > 0 && k < this.points.length - 1) { this.points.splice(k, 1); this.hi = -1; show(); this.emit('change', { points: this.points }); } }; h.addEventListener('dblclick', e => rmv(near(e, h.getBoundingClientRect()))); h.addEventListener('keydown', e => { const n = this.points.length; if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') this.hi = (this.hi + (e.key === 'ArrowRight' ? 1 : -1) + n) % n; else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.hi >= 0) this.points[this.hi][1] = clamp(this.points[this.hi][1] + (e.key === 'ArrowUp' ? .04 : -.04), 0, 1); else if (e.key === 'Delete') return rmv(this.hi); else return; e.preventDefault(); show(); }); }
  update() { this.c.paint(); }
});
def('Minimap', class extends Base {
  static p = { from: .2, to: .55, position: .32, rows: 6 };
  build() { const r = rnd(5); this.innerHTML = `<div class="mm well" tabindex="0" role="slider" aria-label="Zone visible"><div>${range(this.rows).map(y => range(4).map(k => { const s = k / 4 + r() * .06, l = .1 + r() * .13; return `<i style="left:${pct(s)};width:${pct(l)};top:${pct(y / this.rows)};height:calc(${pct(1 / this.rows)} - 2px);background:var(--track-${y % 8 + 1})"></i>`; }).join('')).join('')}</div><b class="mm-w"><i data-k="from"></i><i data-k="to"></i></b><s></s></div>`; let k, a, b; const h = this.firstChild; drag(h, { down: (e, r) => { a = this.from; b = this.to; k = e.target.dataset.k; if (!k && !e.target.closest('.mm-w')) { const w = b - a; a = clamp((e.clientX - r.left) / r.width - w / 2, 0, 1 - w); b = a + w; this.from = a; this.put('to', b); } }, move: (e, r, dx) => { const d = dx / r.width; if (k === 'from') this.put(k, clamp(a + d, 0, b - .06)); else if (k === 'to') this.put(k, clamp(b + d, a + .06, 1)); else { const z = clamp(d, -a, 1 - b); this.from = a + z; this.put('to', b + z); } }, up: () => this.emit('change', { from: this.from, to: this.to }) }); h.addEventListener('keydown', e => { const d = { ArrowRight: .04, ArrowLeft: -.04 }[e.key]; if (d) { e.preventDefault(); const z = clamp(d, -this.from, 1 - this.to); this.from += z; this.put('to', this.to + z, 'change'); } }); }
  update() { const w = this.$('.mm-w'); w.style.left = pct(this.from); w.style.width = pct(this.to - this.from); this.$('s').style.left = pct(this.position); aria(this.firstChild, { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(this.from * 100) }); }
});
def('Takes', class extends Base {
  static p = { takes: ['Prise 1', 'Prise 2', 'Prise 3'], segments: [[0, .3, 0], [.3, .55, 2], [.55, .8, 1], [.8, 1, 2]] };
  build() { this.innerHTML = `<div class="tk"><div class="tk-r top"><span>Montage</span><div class="tk-w"></div></div>${this.takes.map((t, i) => `<div class="tk-r" style="--c:var(--track-${[4, 1, 7, 6][i % 4]})"><span>${esc(t)}</span><div class="tk-w src" data-i="${i}">${waveSvg(i * 5 + 2)}<div class="tk-s"></div></div></div>`).join('')}</div>`; this.$$('.src').forEach(w => { let s; const at = (e, r) => clamp((e.clientX - r.left) / r.width, 0, 1); drag(w, { down: (e, r) => { s = at(e, r); this.base = structuredClone(this.segments); }, move: (e, r) => { const a = Math.min(s, at(e, r)), b = Math.max(s, at(e, r)); if (b - a < .01) return; this.segments = [...this.base.flatMap(([x, y, t]) => [[x, Math.min(y, a), t], [Math.max(x, b), y, t]]).filter(q => q[1] - q[0] > .004), [a, b, +w.dataset.i]].sort((p, q) => p[0] - q[0]); this.emit('input', { segments: this.segments }); }, up: () => this.emit('change', { segments: this.segments }) }); }); }
  update() { const C = [4, 1, 7, 6]; this.$('.top .tk-w').innerHTML = this.segments.map(([a, b, t]) => `<i class="candy" style="left:${pct(a)};width:${pct(b - a)};--c:var(--track-${C[t % 4]})"><svg viewBox="${a * 90} 0 ${(b - a) * 90} 40" preserveAspectRatio="none" aria-hidden="true">${waveSvg(t * 5 + 2).match(/<path.*\/>/)[0]}</svg></i>`).join(''); this.$$('.src').forEach(w => w.lastChild.innerHTML = this.segments.filter(s => s[2] === +w.dataset.i).map(([a, b]) => `<i style="left:${pct(a)};width:${pct(b - a)}"></i>`).join('')); }
});

// ================================================================ Live
def('ClipLauncher', class extends Base {
  static p = { tracks: ['Beat', 'Basse', 'Nappes', 'Voix'], scenes: ['Intro', 'Couplet', 'Refrain', 'Fin'], bpm: 124, cells: [['Fin', 'Sub', 'Aube', ''], ['Droit', 'Ronde', 'Prairie', 'Murmure'], ['Plein', 'Haute', 'Soleil', 'Chœur'], ['Vide', '', 'Brume', '']] };
  build() { const T = this.tracks.length; this.state = this.tracks.map(() => ({ on: -1, q: -1 })); this.innerHTML = `<div class="la" style="--n:${T}">${this.tracks.map((t, x) => `<b style="--c:var(--track-${x + 1})">${esc(t)}</b>`).join('')}<b>Scène</b>${this.scenes.map((s, y) => this.tracks.map((_, x) => this.cells[y][x] ? `<button type="button" class="lc-c candy" data-x="${x}" data-y="${y}" style="--c:var(--track-${x + 1})"><i></i>${icon('play')}<span>${esc(this.cells[y][x])}</span></button>` : `<button type="button" class="lc-c nil well" data-x="${x}" data-y="${y}" data-nil="1" aria-label="Arrêter ${esc(this.tracks[x])}">${icon('stop')}</button>`).join('') + `<button type="button" class="lc-s btn-glass" data-s="${y}">${icon('play')}<span>${esc(s)}</span></button>`).join('')}</div>`; const q = (x, y) => { this.state[x].q = this.cells[y]?.[x] ? y : -2; this.paint(); }; this.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.s) this.tracks.forEach((_, x) => q(x, +b.dataset.s)); else { const s = this.state[b.dataset.x]; q(+b.dataset.x, b.dataset.nil || s.on === +b.dataset.y ? -1 : +b.dataset.y); } this.emit('queue', { state: this.state }); }; let bar = 0, last = 0; tick(this, (t, dt) => { bar += dt * this.bpm / 240; const n = Math.floor(bar); if (n !== last) { last = n; let ch = 0; this.state.forEach((s, x) => { if (s.q !== -1) { s.on = s.q === -2 ? -1 : s.q; s.q = -1; ch = 1; if (s.on >= 0) this.emit('launch', { track: x, scene: s.on }); } }); if (ch) this.paint(); } this.$$('.lc-c.on i').forEach(i => i.style.transform = `scaleX(${bar % 1})`); }, false); }
  paint() { this.$$('.lc-c').forEach(b => { const s = this.state[b.dataset.x], y = +b.dataset.y; b.classList.toggle('on', s.on === y); b.classList.toggle('q', s.q === y); if (!b.dataset.nil) b.querySelector('svg').innerHTML = I[s.on === y ? 'stop' : 'play']; }); }
});
def('Looper', class extends Base {
  static p = { state: 'empty', bpm: 110, bars: 2 };
  build() { this.innerHTML = `<button type="button" class="lo"><div></div><span></span></button>`; this.lv = []; const N = 96; let p = 0; const c = canvas(this.$('div'), (g, w, h) => { const R = Math.min(w, h) / 2, cx = w / 2, cy = h / 2; g.translate(cx, cy); for (let i = 0; i < N; i++) { const v = this.lv[i] || 0, a = i / N * TAU - Math.PI / 2, on = this.state !== 'empty' && i / N <= p; g.strokeStyle = on ? col(this.state === 'rec' ? 'stop-500' : this.state === 'dub' ? 'warn-500' : 'go-500') : col('lcd-dim'); g.globalAlpha = v || on ? 1 : .4; g.lineWidth = Math.max(2, R * TAU / N * .5); g.lineCap = 'round'; const r = R * .72, l = R * (.02 + v * .2); g.beginPath(); g.moveTo(Math.cos(a) * (r - l), Math.sin(a) * (r - l)); g.lineTo(Math.cos(a) * (r + l), Math.sin(a) * (r + l)); g.stroke(); } g.globalAlpha = 1; g.setTransform(1, 0, 0, 1, 0, 0); }); this.c = c; let hold; const b = this.firstChild; b.onpointerdown = () => { hold = setTimeout(() => { this.lv = []; p = 0; hold = 0; this.put('state', 'empty', 'change'); }, 700); }; b.onclick = e => { if (hold === 0 && e.detail) { hold = null; return; } clearTimeout(hold); if (this.state === 'empty') { this.lv = []; p = 0; } this.put('state', { empty: 'rec', rec: 'play', play: 'dub', dub: 'play' }[this.state], 'change'); }; tick(this, (t, dt) => { if (this.state === 'empty') return; p += dt * this.bpm / 240 / this.bars; if (p >= 1) { p -= 1; if (this.state === 'rec') this.put('state', 'play', 'change'); } if (this.state !== 'play') { const i = Math.floor(p * N); this.lv[i] = Math.max(this.lv[i] || 0, sim(t, this.state === 'dub' ? 3 : 0)); } c.paint(); }, false); }
  update() { this.$('span').innerHTML = { empty: icon('record') + 'Enregistrer', rec: icon('record') + 'Fermer la boucle', play: icon('plus') + 'Superposer', dub: icon('check') + 'Garder' }[this.state]; this.firstChild.dataset.s = this.state; this.c.paint(); }
});
def('Crossfader', class extends Base {
  static p = { value: 0, min: -1, max: 1, step: 0, a: 'A', b: 'B' };
  build() { this.innerHTML = `<div class="xf"><button type="button" class="tg accent">${esc(this.a)}</button><div class="xf-r well" role="slider" tabindex="0" aria-label="Fondu entre A et B" aria-valuemin="-1" aria-valuemax="1"><i></i><b></b></div><button type="button" class="tg warn">${esc(this.b)}</button></div>`; const r = this.r = this.$('.xf-r'), [a, b] = this.$$('button'); const set = (e, q) => { let v = clamp((e.clientX - q.left - 22) / (q.width - 44), 0, 1) * 2 - 1; if (Math.abs(v) < .05) v = 0; this.put('value', v); }; drag(r, { down: set, move: set, up: () => this.emit('change', { value: this.value }) }); keys(r, this); const go = v => { this.classList.add('ease'); this.put('value', v, 'change'); setTimeout(() => this.classList.remove('ease'), 300); }; a.onclick = () => go(-1); b.onclick = () => go(1); r.ondblclick = () => go(0); }
  update() { this.r.style.setProperty('--p', (this.value + 1) / 2); this.r.setAttribute('aria-valuenow', this.value.toFixed(2)); const [a, b] = this.$$('button'); a.classList.toggle('on', this.value < .9); b.classList.toggle('on', this.value > -.9); }
});

// ================================================================ Mixage
def('Meter', class extends Base {
  static p = { left: 0, right: 0, demo: false, seed: 0, gain: 1, horizontal: false, height: 180 };
  build() {
    this.innerHTML = `<div class="mt lcd ${this.horizontal ? 'hz' : ''}" role="meter" aria-label="Niveau" aria-valuemin="0" aria-valuemax="100" style="${this.horizontal ? '' : `height:${this.height}px`}"><div></div><button type="button" title="Effacer l’alerte de saturation" aria-label="Effacer l’alerte de saturation"></button></div>`;
    const s = [{ v: 0, p: 0, h: 0 }, { v: 0, p: 0, h: 0 }], led = this.$('button'), host = this.firstChild; led.onclick = () => led.classList.remove('on');
    const c = canvas(this.$('.mt > div'), (g, w, h) => {
      const H = this.horizontal, L = H ? w : h, W = H ? h : w, n = Math.floor(L / 5), bw = (W - 2) / 2;
      s.forEach((k, ch) => { for (let i = 0; i < n; i++) { const f = i / n, on = f < k.v, pk = Math.abs(f - k.p) < .6 / n && k.p > .02; g.fillStyle = on || pk ? col(f > .9 ? 'stop-500' : f > .72 ? 'warn-500' : 'go-500') : col('lcd-grid'); g.globalAlpha = on ? .75 + .25 * f : 1; H ? g.fillRect(i * 5, ch * (bw + 2), 3.5, bw) : g.fillRect(ch * (bw + 2), L - i * 5 - 4, bw, 3.5); } });
      g.globalAlpha = 1;
    });
    let acc = 0;
    tick(this, (t, dt) => {
      const inp = this.demo ? [sim(t, this.seed), sim(t + .03, this.seed + .4)] : [this.left, this.right]; let mv = 0;
      s.forEach((k, i) => { const x = clamp(inp[i] * this.gain, 0, 1), v = x > k.v ? lerp(k.v, x, dt ? .6 : 1) : Math.max(x, k.v - dt * 1.3); if (Math.abs(v - k.v) > .001 || k.p > v) mv = 1; k.v = v; if (v >= k.p) { k.p = v; k.h = 1; } else if ((k.h -= dt) < 0) k.p = Math.max(v, k.p - dt * .7); if (x > .985) led.classList.add('on'); });
      if (mv || !this.dr) { this.dr = 1; c.paint(); }
      if ((acc += dt) > 1) { acc = 0; host.setAttribute('aria-valuenow', Math.round(s[0].v * 100)); }
    });
  }
});
def('VuMeter', class extends Base {
  static p = { value: 0, demo: false, label: 'VU' };
  build() {
    this.innerHTML = `<div class="vu"><svg viewBox="0 0 200 118" role="img" aria-label="VU-mètre"><path class="vs" transform="translate(100 128)" d="${arc(92, this.ang(-20), this.ang(0), 0)}"/><path class="vr" transform="translate(100 128)" d="${arc(92, this.ang(0), this.ang(3), 0)}"/>${[-20, -10, -5, -3, 0, 3].map(d => { const a = this.ang(d) * Math.PI / 180, x = Math.sin(a), y = Math.cos(a); return `<path class="vt" d="M${100 + x * 92} ${128 - y * 92}L${100 + x * 99} ${128 - y * 99}"/><text x="${100 + x * 109}" y="${132 - y * 109}">${String(d).replace('-', '−')}</text>`; }).join('')}<text x="100" y="82" class="vl">${esc(this.label)}</text><path class="vn" d="M100 128V40"/><circle cx="100" cy="122" r="14" class="vc"/></svg></div>`;
    const n = this.$('.vn'); let x = -46, v = 0;
    tick(this, (t, dt) => { const q = lerp(-48, 46, this.demo ? sim(t) * 1.02 : this.value); if (!dt) { x = q; v = 0; } v += ((q - x) * 130 - v * 17) * dt; x = clamp(x + v * dt, -50, 50); n.setAttribute('transform', `rotate(${x.toFixed(2)} 100 128)`); });
  }
  ang(d) { return lerp(-46, 44, (10 ** (d / 20) - .1) / 1.313); }
});
def('GainReduction', class extends Base {
  static p = { value: 0, max: 24, demo: false, label: 'Réduction' };
  build() {
    this.innerHTML = `<div class="gr"><div class="sl-h"><span>${esc(this.label)}</span><output></output></div><div class="gr-b lcd"><i></i></div><div class="gr-s">${[0, 6, 12, 18, 24].map(x => `<s>${x}</s>`).join('')}</div></div>`;
    let v = 0; const i = this.$('i'), o = this.$('output');
    tick(this, (t, dt) => { const x = this.demo ? sim(t) ** 1.6 * 15 : this.value; v = !dt ? x : x > v ? lerp(v, x, .45) : Math.max(x, v - dt * 26); i.style.transform = `scaleX(${clamp(v / this.max, 0, 1)})`; const s = v < .1 ? '0,0 dB' : '−' + v.toFixed(1).replace('.', ',') + ' dB'; if (o.textContent !== s) o.textContent = s; });
  }
});
def('ChannelStrip', class extends Base {
  static p = { name: 'Batterie', color: 0, icon: 'drum', volume: -4, pan: 0, mute: false, solo: false, armed: false, demo: false, master: false, inserts: ['EQ', 'Comp'], height: 170 };
  build() {
    const m = this.master;
    this.innerHTML = `<div class="ch glass" style="--c:var(--${m ? 'accent-500' : `track-${this.color % 8 + 1}`})"><div class="ch-i">${(m ? ['Limiteur'] : this.inserts).map(x => `<button type="button" aria-pressed="true">${esc(x)}</button>`).join('')}<button type="button" class="add" aria-label="Ajouter un effet">${icon('plus')}</button></div><fru-knob size="42" min="-50" max="50" value="${this.pan}" reset="0" bipolar label="Pan"></fru-knob><div class="ch-f"><fru-fader value="${this.volume}" height="${this.height}" label="Volume ${esc(this.name)}" scale="${m}"></fru-fader><fru-meter height="${this.height}" seed="${this.color * 1.7}" ${this.demo ? 'demo' : ''}></fru-meter></div>${m ? '<div class="ch-b"><span>Sortie 1/2</span></div>' : '<div class="ch-b"><fru-toggle label="M" name="Muet"></fru-toggle><fru-toggle label="S" name="Solo" tone="warn"></fru-toggle><fru-toggle label="" icon="record" name="Armer" tone="stop"></fru-toggle></div>'}<div class="ch-n candy">${icon(m ? 'volume' : this.icon)}<span>${esc(this.name)}</span></div></div>`;
    this.onclick = e => { const b = e.target.closest('.ch-i button:not(.add)'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); if (e.target.closest('.add')) this.emit('addinsert', {}); };
    const T = this.$$('fru-toggle'), f = this.$('fru-fader');
    f.addEventListener('input', e => { e.stopPropagation(); this._v.volume = f.value; this.level(); this.emit('input', { volume: this.volume }); });
    this.addEventListener('change', e => { if (e.target === this) return; e.stopPropagation(); T.forEach((t, i) => { if (e.target === t) this[['mute', 'solo', 'armed'][i]] = t.on; }); if (e.target.tagName === 'FRU-KNOB') this._v.pan = e.target.value; this.emit('change', { mute: this.mute, solo: this.solo, armed: this.armed, volume: this.volume, pan: this.pan }); });
  }
  level() { this.$('fru-meter').gain = this.mute || this.silenced ? 0 : 10 ** (this.volume / 28); this.firstChild.classList.toggle('muted', !!(this.mute || this.silenced)); }
  update() { const T = this.$$('fru-toggle'); if (T.length) { T[0].on = this.mute; T[1].on = this.solo; T[2].on = this.armed; } this.$('fru-fader').value = this.volume; this.level(); }
});
def('Mixer', class extends Base {
  static p = { demo: false, channels: [{ name: 'Batterie', color: 0, icon: 'drum', volume: -3 }, { name: 'Basse', color: 1, icon: 'wave', volume: -7 }, { name: 'Nappes', color: 4, icon: 'piano', volume: -12, pan: -18 }, { name: 'Voix', color: 3, icon: 'mic', volume: -5, pan: 6 }] };
  build() {
    this.innerHTML = '<div class="mx"></div>'; const add = v => { const n = document.createElement('fru-channel-strip'); Object.assign(n._v, v, { demo: this.demo }); this.firstChild.append(n); };
    this.channels.forEach(add); add({ name: 'Master', master: true, volume: 0, color: 6 });
    this.addEventListener('change', () => { const L = this.$$('fru-channel-strip').filter(s => !s.master), any = L.some(s => s.solo); L.forEach(s => { s.silenced = any && !s.solo; s.level(); }); });
  }
});
def('Sends', class extends Base {
  static p = { sends: [{ name: 'Réverb', v: .55 }, { name: 'Délai', v: .3 }, { name: 'Chorus', v: 0 }] };
  build() {
    this.innerHTML = `<div class="sn">${this.sends.map((s, i) => `<div><button type="button" class="led" aria-pressed="true" aria-label="Activer ${esc(s.name)}"></button><div class="sn-b well" role="slider" tabindex="0" aria-label="Envoi ${esc(s.name)}" aria-valuemin="0" aria-valuemax="100"><i class="candy" style="--c:var(--track-${[7, 6, 5][i % 3]})"></i><span>${esc(s.name)}</span><output></output></div></div>`).join('')}</div>`;
    this.$$('.led').forEach((b, i) => b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); this.sends[i].off = !on; this.update(); this.emit('change', { sends: this.sends }); });
    this.$$('.sn-b').forEach((b, i) => { const set = v => { this.sends[i].v = clamp(v, 0, 1); this.update(); this.emit('input', { sends: this.sends }); }; let v0; drag(b, { down: () => { v0 = this.sends[i].v; }, move: (e, r, dx) => set(v0 + dx / r.width), up: () => this.emit('change', { sends: this.sends }) }); b.onkeydown = e => { const d = { ArrowRight: .02, ArrowUp: .02, ArrowLeft: -.02, ArrowDown: -.02 }[e.key]; if (d) { e.preventDefault(); set(this.sends[i].v + d); } }; });
  }
  update() { this.$$('.sn-b').forEach((b, i) => { const s = this.sends[i]; b.firstChild.style.width = pct(s.v); b.classList.toggle('off', !!s.off); b.querySelector('output').textContent = s.v < .005 ? '−∞ dB' : (20 * Math.log10(s.v)).toFixed(1).replace('.', ',').replace('-', '−') + ' dB'; b.setAttribute('aria-valuenow', Math.round(s.v * 100)); }); }
});
def('RoutingMatrix', class extends Base {
  static p = { inputs: ['Micro 1', 'Micro 2', 'Ligne G', 'Ligne D'], outputs: ['Voix', 'Guitare', 'Synthé', 'Casque'], links: [[0, 0], [1, 1], [2, 2], [3, 2], [0, 3]] };
  build() {
    this.innerHTML = `<div class="rm" style="--n:${this.outputs.length}"><i></i>${this.outputs.map(o => `<b>${esc(o)}</b>`).join('')}${this.inputs.map((n, y) => `<span>${esc(n)}</span>${this.outputs.map((o, x) => `<button type="button" class="well" data-x="${x}" data-y="${y}" aria-label="${esc(n)} vers ${esc(o)}"><i></i></button>`).join('')}`).join('')}</div>`;
    this.onclick = e => { const b = e.target.closest('button'); if (!b) return; const x = +b.dataset.x, y = +b.dataset.y, i = this.links.findIndex(l => l[0] === y && l[1] === x); i < 0 ? this.links.push([y, x]) : this.links.splice(i, 1); if (i < 0) burst(b, 5); this.update(); this.emit('change', { links: this.links }); };
    this.onpointerover = e => { const b = e.target.closest('button'); this.$$('button').forEach(q => q.classList.toggle('x', !!b && (q.dataset.x === b.dataset.x || q.dataset.y === b.dataset.y))); }; this.onpointerleave = () => this.$$('.x').forEach(q => q.classList.remove('x'));
  }
  update() { this.$$('button').forEach(b => b.setAttribute('aria-pressed', this.links.some(l => l[0] === +b.dataset.y && l[1] === +b.dataset.x))); }
});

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

// ================================================================ Structure et navigation
def('TitleBar', class extends Base {
  static p = { label: 'Nouveau morceau', app: '', icon: 'note', dirty: false, active: true };
  build() { this.innerHTML = `<div class="tb"><span class="tb-t">${icon(this.icon)}<b></b></span><div class="tb-b"><button type="button" data-a="minimize" aria-label="Réduire">${icon('minus')}</button><button type="button" data-a="maximize" aria-label="Agrandir">${icon('max')}</button><button type="button" data-a="close" class="x" aria-label="Fermer">${icon('close')}</button></div></div>`; this.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) this.emit(a, {}); }; this.$('.tb-t').ondblclick = () => this.emit('maximize', {}); }
  update() { this.$('b').textContent = (this.dirty ? '• ' : '') + this.label + (this.app ? ' – ' + this.app : ''); this.firstChild.classList.toggle('off', !this.active); }
});
def('MenuBar', class extends Base {
  static p = { menus: [
    { label: 'Fichier', items: [{ label: 'Nouveau', icon: 'file', keys: 'Ctrl N' }, { label: 'Ouvrir…', icon: 'folder', keys: 'Ctrl O' }, { label: 'Enregistrer', icon: 'save', keys: 'Ctrl S' }, '-', { label: 'Exporter…', icon: 'download', keys: 'Ctrl E' }] },
    { label: 'Édition', items: [{ label: 'Annuler', icon: 'undo', keys: 'Ctrl Z' }, { label: 'Rétablir', icon: 'redo', keys: 'Ctrl Y' }, '-', { label: 'Dupliquer', icon: 'copy', keys: 'Ctrl D' }, { label: 'Supprimer', icon: 'trash', keys: 'Suppr', danger: true }] },
    { label: 'Affichage', items: [{ label: 'Table de mixage', checked: true, keys: 'F3' }, { label: 'Navigateur', checked: true, keys: 'F4' }, { label: 'Rouleau piano', checked: false, keys: 'F5' }] }] };
  build() { this.innerHTML = `<div class="mb" role="menubar">${this.menus.map((m, i) => `<button type="button" role="menuitem" aria-haspopup="menu" data-i="${i}">${esc(m.label)}</button>`).join('')}</div>`; let open = -1; const B = this.$$('button'), show = (i, k) => { if (open === i) return; open = i; B.forEach((b, j) => b.setAttribute('aria-expanded', j === i)); G.menu(this.menus[i].items.map(m => m === '-' ? m : { ...m, run: () => { if ('checked' in m) m.checked = !m.checked; this.emit('select', { menu: this.menus[i].label, item: m.label }); } }), B[i], k).then(() => { if (open === i) { open = -1; B[i].setAttribute('aria-expanded', false); } }); }; B.forEach((b, i) => { b.onclick = e => { if (open === i) G.closeMenu(); else show(i, e.detail === 0); }; b.onpointerenter = () => { if (open >= 0) show(i); }; b.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) B[(i + d + B.length) % B.length].focus(); if (e.key === 'ArrowDown') { e.preventDefault(); show(i, true); } }; }); }
});
def('Tabs', class extends Base {
  static p = { tabs: [{ label: 'Arrangement', icon: 'tracks' }, { label: 'Mixage', icon: 'mixer' }, { label: 'Rouleau piano', icon: 'piano' }], value: 0, closable: false };
  build() { this.innerHTML = '<div class="tabs" role="tablist"></div>'; const L = this.firstChild; this.onclick = e => { const t = e.target.closest('[data-i]'); if (!t) return; const i = +t.dataset.i; if (e.target.closest('.tc')) { if (this.tabs.length < 2) return; this.tabs.splice(i, 1); this._v.value = clamp(this.value - (i < this.value ? 1 : 0), 0, this.tabs.length - 1); this.draw(); this.emit('close', { index: i }); } else this.put('value', i, 'change'); }; rove(L, '[role=tab]'); this.draw(); new ResizeObserver(() => this.place()).observe(this); }
  draw() { this.firstChild.innerHTML = '<i class="tabs-p"></i>' + this.tabs.map((t, i) => `<span data-i="${i}" class="tab"><button type="button" role="tab">${t.icon ? icon(t.icon) : ''}${esc(t.label)}</button>${this.closable ? `<button type="button" class="tc" tabindex="-1" aria-label="Fermer ${esc(t.label)}">${icon('close')}</button>` : ''}</span>`).join(''); this.place(); }
  place() { const t = this.$$('.tab')[this.value]; if (t) this.$('.tabs-p').style.cssText = `width:${t.offsetWidth}px;transform:translateX(${t.offsetLeft}px)`; this.$$('[role=tab]').forEach((b, i) => { b.setAttribute('aria-selected', i === this.value); b.tabIndex = i === this.value ? 0 : -1; }); }
  update(k) { k === 'tabs' ? this.draw() : this.place(); }
});
def('Dock', class extends Base {
  static p = { items: [{ label: 'Navigateur', icon: 'folder' }, { label: 'Arrangement', icon: 'tracks' }, { label: 'Table de mixage', icon: 'mixer' }, { label: 'Pads', icon: 'grid' }, { label: 'Instruments', icon: 'piano' }, { label: 'Réglages', icon: 'settings' }], value: 1 };
  build() { this.innerHTML = `<div class="dk glass" role="toolbar" aria-label="Espaces">${this.items.map((t, i) => `<button type="button" data-i="${i}" aria-label="${esc(t.label)}"><span class="candy" style="--c:var(--track-${i % 8 + 1})">${icon(t.icon)}</span><em>${esc(t.label)}</em></button>`).join('')}</div>`; const D = this.firstChild, B = this.$$('button'); const mag = x => B.forEach(b => { const r = b.getBoundingClientRect(), d = x === null || rm.matches ? 0 : Math.max(0, 1 - Math.abs(x - r.left - r.width / 2) / 110); b.style.setProperty('--m', (1 + d * d * .42).toFixed(3)); }); D.onpointermove = e => { if (e.pointerType === 'mouse') mag(e.clientX); }; D.onpointerleave = () => mag(null); this.onclick = e => { const b = e.target.closest('button'); if (!b) return; this.put('value', +b.dataset.i, 'change'); if (!rm.matches) b.firstChild.animate([{}, { transform: 'translateY(-16px)' }, {}], { duration: 420, easing: 'ease-in-out' }); }; D.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const i = B.indexOf(document.activeElement); B[(i + d + B.length) % B.length].focus(); } }); }
  update() { this.$$('button').forEach((b, i) => b.setAttribute('aria-pressed', i === this.value)); }
});
def('Panel', class extends Base {
  static p = { label: 'Inspecteur', icon: '', open: true, collapsible: true };
  build() { const k = [...this.childNodes], s = document.createElement('section'); s.className = 'pa glass'; s.innerHTML = `<header>${this.collapsible ? `<button type="button">${icon('chevron')}${this.icon ? icon(this.icon) : ''}<span>${esc(this.label)}</span></button>` : `<div>${this.icon ? icon(this.icon) : ''}<span>${esc(this.label)}</span></div>`}</header><div class="fold"><div><div class="pa-b"></div></div></div>`; this.replaceChildren(s); this.$('.pa-b').append(...k); const b = this.$('header button'); if (b) b.onclick = () => this.put('open', !this.open, 'change'); }
  update() { this.firstChild.classList.toggle('shut', !this.open); this.$('header button')?.setAttribute('aria-expanded', this.open); this.$('.fold > div').inert = !this.open; }
});
def('SplitView', class extends Base {
  static p = { ratio: .38, vertical: false, min: .15, label: 'Taille des panneaux' };
  build() { const k = [...this.children]; this.innerHTML = `<div class="sv ${this.vertical ? 'v' : ''}"><div></div><b role="separator" tabindex="0" aria-label="${esc(this.label)}" aria-orientation="${this.vertical ? 'horizontal' : 'vertical'}"><i></i></b><div></div></div>`; const s = this.firstChild, [a, h, b] = s.children; if (k[0]) a.append(k[0]); b.append(...k.slice(1)); const at = e => { const r = s.getBoundingClientRect(); this.put('ratio', clamp(this.vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width, this.min, 1 - this.min)); }; drag(h, { move: at, up: () => this.emit('change', { ratio: this.ratio }) }); const r0 = this.ratio; h.ondblclick = () => { s.classList.add('ease'); this.put('ratio', r0, 'change'); setTimeout(() => s.classList.remove('ease'), 260); }; h.onkeydown = e => { const d = { ArrowLeft: -.03, ArrowUp: -.03, ArrowRight: .03, ArrowDown: .03 }[e.key]; if (d) { e.preventDefault(); this.put('ratio', clamp(this.ratio + d, this.min, 1 - this.min), 'change'); } }; }
  update() { this.firstChild.style.setProperty('--r', this.ratio); const h = this.$('[role=separator]'); aria(h, { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(this.ratio * 100) }); }
});
def('Tree', class extends Base {
  static p = { nodes: [{ label: 'Sons', icon: 'drum', open: true, children: [{ label: 'Batteries', icon: 'folder', open: true, children: [{ label: 'Kick rond.wav', icon: 'wave' }, { label: 'Snare sèche.wav', icon: 'wave' }] }, { label: 'Textures', icon: 'folder', children: [{ label: 'Pluie fine.wav', icon: 'wave' }] }] }, { label: 'Instruments', icon: 'piano', children: [{ label: 'Orgue de verre', icon: 'knob' }, { label: 'Cloches d’eau', icon: 'knob' }] }, { label: 'Projets', icon: 'file', children: [{ label: 'Été 09', icon: 'file' }] }] };
  build() { const row = (n, l) => { const k = n.children; return `<li role="treeitem" ${k ? `aria-expanded="${!!n.open}"` : ''} aria-level="${l}"><button type="button" tabindex="-1" style="--l:${l - 1}">${k ? icon('right', 'ar') : '<i></i>'}${icon(n.icon || 'file')}<span>${esc(n.label)}</span></button>${k ? `<div class="fold"><ul role="group">${k.map(c => row(c, l + 1)).join('')}</ul></div>` : ''}</li>`; }; this.innerHTML = `<ul class="tr" role="tree">${this.nodes.map(n => row(n, 1)).join('')}</ul>`; const T = this.firstChild, vis = () => this.$$('button').filter(b => !b.parentElement.parentElement.closest('[aria-expanded=false]')), tog = (li, v) => { if (li.hasAttribute('aria-expanded')) li.setAttribute('aria-expanded', v ?? li.getAttribute('aria-expanded') !== 'true'); }, sel = b => { this.$$('.on').forEach(x => x.classList.remove('on')); b.classList.add('on'); this.$$('button').forEach(x => x.tabIndex = -1); b.tabIndex = 0; b.focus(); this.emit('select', { label: b.textContent }); }; this.$('button').tabIndex = 0; T.onclick = e => { const b = e.target.closest('button'); if (b) { sel(b); tog(b.parentElement); } }; T.onkeydown = e => { const V = vis(), i = V.indexOf(document.activeElement), li = V[i]?.parentElement; if (!li) return; if (e.key === 'ArrowDown') sel(V[Math.min(i + 1, V.length - 1)]); else if (e.key === 'ArrowUp') sel(V[Math.max(i - 1, 0)]); else if (e.key === 'ArrowRight') tog(li, true); else if (e.key === 'ArrowLeft') { if (li.getAttribute('aria-expanded') === 'true') tog(li, false); else { const p = li.parentElement.closest('li'); if (p) sel(p.firstChild); } } else return; e.preventDefault(); }; }
});
def('SoundList', class extends Base {
  static p = { sounds: [{ name: 'Kick rond', tag: 'Batterie', dur: '0,4 s', bpm: '' }, { name: 'Boucle terrasse', tag: 'Boucle', dur: '7,7 s', bpm: 124 }, { name: 'Goutte claire', tag: 'Texture', dur: '1,2 s', bpm: '', fav: true }, { name: 'Basse galet', tag: 'Basse', dur: '2,0 s', bpm: 124 }, { name: 'Voix lointaine', tag: 'Voix', dur: '5,1 s', bpm: 96 }], filter: '' };
  build() { this.innerHTML = '<div class="li" role="list"></div>'; this.pl = -1; const L = this.firstChild; L.onclick = e => { const r = e.target.closest('[data-i]'); if (!r) return; const i = +r.dataset.i; if (e.target.closest('.fv')) { this.sounds[i].fav = !this.sounds[i].fav; const b = e.target.closest('.fv'); b.setAttribute('aria-pressed', this.sounds[i].fav); if (this.sounds[i].fav) burst(b, 7, 'var(--warn-500)'); return; } const on = this.pl !== i; clearTimeout(this.t); this.pl = on ? i : -1; this.draw(); if (on) { i === 0 ? A.drum(0) : i === 3 ? A.note(40, .9, 'sawtooth', .3) : A.note(64 + i * 3, 1.1, 'sine'); this.emit('preview', { sound: this.sounds[i] }); this.t = setTimeout(() => { this.pl = -1; this.draw(); }, 1500); } }; }
  get matches_() { const q = this.filter.toLowerCase(); return this.sounds.map((s, i) => ({ ...s, i })).filter(s => (s.name + ' ' + s.tag).toLowerCase().includes(q)); }
  draw() { const M = this.matches_, q = this.filter; this.firstChild.innerHTML = M.map(s => { const k = q ? s.name.toLowerCase().indexOf(q.toLowerCase()) : -1, n = k < 0 ? esc(s.name) : esc(s.name.slice(0, k)) + '<mark>' + esc(s.name.slice(k, k + q.length)) + '</mark>' + esc(s.name.slice(k + q.length)); return `<div role="listitem" data-i="${s.i}" class="${this.pl === s.i ? 'on' : ''}"><button type="button" class="pl" aria-label="Écouter ${esc(s.name)}">${icon(this.pl === s.i ? 'stop' : 'play')}</button><b>${n}</b>${waveSvg(s.i + 2)}<span>${esc(s.tag)}</span><span>${s.bpm ? s.bpm + ' BPM' : ''}</span><span>${esc(s.dur)}</span><button type="button" class="fv" aria-pressed="${!!s.fav}" aria-label="Favori">${icon('star')}</button></div>`; }).join('') || `<p>Aucun son ne correspond à « ${esc(q)} ».</p>`; }
  update() { this.draw(); }
});
def('Toolbar', class extends Base {
  static p = { tools: [{ label: 'Sélection', icon: 'pointer', key: 'V' }, { label: 'Crayon', icon: 'pencil', key: 'B' }, { label: 'Ciseaux', icon: 'scissors', key: 'C' }, { label: 'Gomme', icon: 'eraser', key: 'E' }, { label: 'Muet', icon: 'mute', key: 'M' }], value: 0, snap: true };
  build() { this.innerHTML = `<div class="to glass" role="radiogroup" aria-label="Outils"><i class="to-p candy"></i>${this.tools.map((t, i) => `<button type="button" role="radio" data-i="${i}" aria-label="${esc(t.label)}" title="${esc(t.label)} (${t.key})">${icon(t.icon)}<kbd>${t.key}</kbd></button>`).join('')}<hr><button type="button" class="sn-t" aria-label="Aimanter" title="Aimanter à la grille">${icon('magnet')}</button></div>`; this.onclick = e => { const b = e.target.closest('button'); if (!b) return; b.dataset.i ? this.put('value', +b.dataset.i, 'change') : this.put('snap', !this.snap, 'change'); }; rove(this, '[role=radio]'); }
  update() { this.$$('[role=radio]').forEach((b, i) => { b.setAttribute('aria-checked', i === this.value); b.tabIndex = i === this.value ? 0 : -1; if (i === this.value) this.$('.to-p').style.transform = `translateX(${b.offsetLeft}px)`; }); this.$('.sn-t').setAttribute('aria-pressed', this.snap); }
});
def('Zoom', class extends Base {
  static p = { value: 100, min: 25, max: 400 };
  build() { this.innerHTML = `<div class="zo glass"><button type="button" aria-label="Dézoomer">${icon('zoomout')}</button><input type="range" min="0" max="100" aria-label="Zoom"><button type="button" aria-label="Zoomer">${icon('zoomin')}</button><button type="button" class="v" title="Revenir à 100 %"></button></div>`; const [a, b, v] = this.$$('button'), i = this.$('input'), L = Math.log(this.max / this.min); const set = z => this.put('value', clamp(Math.round(z), this.min, this.max)); a.onclick = () => set(this.value / 1.25); b.onclick = () => set(this.value * 1.25); v.onclick = () => set(100); i.oninput = e => { e.stopPropagation(); set(this.min * Math.exp(L * i.value / 100)); }; i.onchange = e => e.stopPropagation(); }
  update() { const p = Math.log(this.value / this.min) / Math.log(this.max / this.min) * 100, i = this.$('input'); if (Math.abs(i.value - p) > 1) i.value = p; i.style.setProperty('--p', p + '%'); i.setAttribute('aria-valuetext', this.value + ' %'); this.$('.v').textContent = this.value + ' %'; }
});
def('Breadcrumb', class extends Base {
  static p = { path: ['Sons', 'Batteries', 'Kicks'] };
  build() { this.onclick = e => { const b = e.target.closest('button'); if (b) { this.path = this.path.slice(0, +b.dataset.i + 1); this.emit('change', { path: this.path }); } }; }
  update() { this.innerHTML = `<nav class="bc glass" aria-label="Emplacement">${icon('folder')}${this.path.map((p, i) => `<button type="button" data-i="${i}" ${i === this.path.length - 1 ? 'aria-current="page"' : ''}>${esc(p)}</button>`).join(icon('right'))}</nav>`; }
});
def('StatusBar', class extends Base {
  static p = { state: 'ok', message: 'Projet enregistré', items: ['48 kHz', '128 échantillons', '5,3 ms'] };
  build() { this.innerHTML = '<div class="sb glass" role="status"><i></i><span></span><div></div></div>'; }
  update() { this.firstChild.dataset.s = this.state; this.$('span').textContent = this.message; this.$('.sb > div').innerHTML = this.items.map(x => `<b>${esc(x)}</b>`).join(''); }
});

// ================================================================ Surcouches
let menuEl = null, menuEnd = null;
G.closeMenu = () => { if (!menuEl) return; const m = menuEl; menuEl = null; removeEventListener('pointerdown', menuOut, true); m.classList.add('bye'); setTimeout(() => m.remove(), rm.matches ? 0 : 130); menuEnd?.(); };
const menuOut = e => { if (menuEl && !menuEl.contains(e.target) && !menuEl.anchor?.contains(e.target)) G.closeMenu(); };
/** Ouvre un menu sous un élément ou aux coordonnées {x, y}. items : {label, icon, keys, checked, danger, disabled, run} ou '-'. */
G.menu = (items, at, focus) => {
  const same = menuEl && menuEl.anchor === at; G.closeMenu(); if (same) return Promise.resolve();
  return new Promise(done => {
    menuEnd = done; const m = menuEl = document.createElement('div'), back = document.activeElement; m.anchor = at instanceof Element ? at : null; m.className = 'menu'; m.setAttribute('role', 'menu');
    m.innerHTML = items.map((x, i) => x === '-' ? '<hr>' : `<button type="button" role="menuitem" data-i="${i}" class="${x.danger ? 'danger' : ''}" ${x.disabled ? 'disabled' : ''}>${'checked' in x ? (x.checked ? icon('check') : '<i></i>') : x.icon ? icon(x.icon) : '<i></i>'}<span>${esc(x.label)}</span>${x.keys ? `<kbd>${esc(x.keys)}</kbd>` : ''}</button>`).join('');
    document.body.append(m); const r = m.anchor ? m.anchor.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y, width: 0 }, w = Math.max(m.offsetWidth, Math.min(r.width, 340)), h = m.offsetHeight, up = r.bottom + h + 10 > innerHeight && r.top > h + 10;
    m.style.cssText = `width:${w}px;left:${clamp(r.left, 6, Math.max(6, innerWidth - w - 6))}px;top:${up ? r.top - h - 5 : clamp(r.bottom + (m.anchor ? 5 : 0), 6, Math.max(6, innerHeight - h - 6))}px;transform-origin:${up ? 'bottom' : 'top'} left`;
    const B = [...m.querySelectorAll('button:not(:disabled)')]; m.onclick = e => { const b = e.target.closest('button'); if (!b) return; const x = items[b.dataset.i]; G.closeMenu(); back?.focus?.(); x.run?.(); };
    m.onkeydown = e => { const i = B.indexOf(document.activeElement); if (e.key === 'ArrowDown') B[(i + 1) % B.length].focus(); else if (e.key === 'ArrowUp') B[(i - 1 + B.length) % B.length].focus(); else if (e.key === 'Escape' || e.key === 'Tab') { G.closeMenu(); back?.focus?.(); } else return; e.preventDefault(); };
    m.tabIndex = -1; (focus ? B[0] : m).focus({ preventScroll: true }); addEventListener('pointerdown', menuOut, true);
  });
};
def('ContextArea', class extends Base {
  static p = { items: [{ label: 'Couper', icon: 'scissors', keys: 'Ctrl X' }, { label: 'Copier', icon: 'copy', keys: 'Ctrl C' }, '-', { label: 'Mettre en boucle', icon: 'loop' }, { label: 'Séparer les pistes', icon: 'tracks', disabled: true }, '-', { label: 'Supprimer', icon: 'trash', keys: 'Suppr', danger: true }] };
  build() { this.addEventListener('contextmenu', e => { e.preventDefault(); G.menu(this.items.map(i => i === '-' ? i : { ...i, run: () => this.emit('select', i) }), { x: e.clientX || this.getBoundingClientRect().left + 20, y: e.clientY || this.getBoundingClientRect().top + 20 }, !e.clientX); }); }
});
def('Dialog', class extends Base {
  static p = { label: 'Enregistrer les changements ?', text: 'Les réglages de « Nouveau morceau » ont changé depuis la dernière sauvegarde.', icon: 'save', actions: [{ label: 'Enregistrer', variant: 'accent', value: 'save' }, { label: 'Ne pas enregistrer', value: 'drop' }, { label: 'Annuler', variant: 'quiet', value: 'cancel' }], inline: false };
  build() { const k = [...this.childNodes]; this.innerHTML = `<dialog class="dg${this.inline ? ' in' : ''}"${this.inline ? ' open' : ''}><div class="dg-w"><header><span class="orb">${icon(this.icon)}</span><h2>${esc(this.label)}</h2></header><p>${esc(this.text)}</p><div class="dg-c"></div><footer>${this.actions.map(a => `<button type="button" class="btn ${a.variant && a.variant !== 'quiet' ? 'candy ' + a.variant : a.variant === 'quiet' ? 'btn-quiet' : 'btn-glass'} md" data-v="${esc(a.value)}">${esc(a.label)}</button>`).join('')}</footer></div></dialog>`; this.$('.dg-c').append(...k); const d = this.d = this.firstChild; d.addEventListener('cancel', e => { e.preventDefault(); this.close('cancel'); }); d.onclick = e => { const b = e.target.closest('[data-v]'); if (b) this.inline ? this.emit('close', { value: b.dataset.v }) : this.close(b.dataset.v); else if (e.target === d && !this.inline) this.close('cancel'); }; }
  /** Ouvre le dialogue ; la promesse donne la valeur du bouton choisi. */
  open() { this.d.classList.remove('bye'); this.d.showModal(); return new Promise(r => this.res = r); }
  close(v) { this.d.classList.add('bye'); setTimeout(() => { this.d.close(); this.d.classList.remove('bye'); this.res?.(v); this.emit('close', { value: v }); }, rm.matches ? 0 : 200); }
});
/** Notification. Renvoie une fonction qui la ferme. */
G.toast = (text, { tone = 'accent', icon: ic = { go: 'check', warn: 'warn', stop: 'warn' }[tone] || 'info', action, run, time = 5000 } = {}) => {
  let z = document.querySelector('.toasts'); if (!z) { z = document.createElement('div'); z.className = 'toasts'; z.setAttribute('role', 'status'); document.body.append(z); }
  const t = document.createElement('div'); t.className = 'toast ' + tone; t.innerHTML = `<span class="orb">${icon(ic)}</span><p>${esc(text)}</p>${action ? `<button type="button" class="btn btn-glass sm">${esc(action)}</button>` : ''}<button type="button" class="ib btn-quiet sm" aria-label="Fermer">${icon('close')}</button><i style="animation-duration:${time}ms"></i>`;
  z.append(t); let id; const end = () => { clearTimeout(id); t.classList.add('bye'); setTimeout(() => t.remove(), rm.matches ? 0 : 260); }, go = () => id = setTimeout(end, time); go(); t.onpointerenter = () => clearTimeout(id); t.onpointerleave = go; const B = t.querySelectorAll('button'); B[B.length - 1].onclick = end; if (action) B[0].onclick = () => { run?.(); end(); }; return end;
};
def('Tooltip', class extends Base {
  static p = { text: 'Repasse à 0 dB d’un double clic', keys: '', side: 'top' };
  build() { const id = 'frt' + ++uid, s = document.createElement('span'); s.className = 'tip ' + this.side; s.id = id; s.setAttribute('role', 'tooltip'); s.innerHTML = esc(this.text) + (this.keys ? ` <kbd>${esc(this.keys)}</kbd>` : ''); (this.querySelector('button,[tabindex]') || this).setAttribute('aria-describedby', id); this.append(s); let t; const on = v => { clearTimeout(t); t = setTimeout(() => s.classList.toggle('on', v), v ? 280 : 60); }; this.onpointerenter = () => on(true); this.onpointerleave = () => on(false); this.addEventListener('focusin', () => on(true)); this.addEventListener('focusout', () => on(false)); this.addEventListener('keydown', e => { if (e.key === 'Escape') on(false); }); }
});
def('Popover', class extends Base {
  static p = { label: 'Quantifier', icon: 'magnet' };
  build() { const k = [...this.childNodes]; this.innerHTML = `<div class="pv"><button type="button" class="btn btn-glass md" aria-expanded="false">${icon(this.icon)}<span>${esc(this.label)}</span></button><div class="pv-b" hidden></div></div>`; const b = this.$('.btn'), p = this.$('.pv-b'); p.append(...k); const set = v => { b.setAttribute('aria-expanded', v); p.hidden = !v; this.emit(v ? 'open' : 'close', {}); }; b.onclick = () => set(p.hidden); addEventListener('pointerdown', e => { if (!p.hidden && !this.contains(e.target) && !menuEl?.contains(e.target)) set(false); }); this.addEventListener('keydown', e => { if (e.key === 'Escape' && !p.hidden) { set(false); b.focus(); } }); }
});
def('CommandPalette', class extends Base {
  static p = { commands: [{ label: 'Lancer la lecture', icon: 'play', keys: 'Espace' }, { label: 'Ajouter une piste audio', icon: 'mic', keys: 'Ctrl T' }, { label: 'Ajouter une piste MIDI', icon: 'piano', keys: 'Ctrl Maj T' }, { label: 'Ouvrir la table de mixage', icon: 'mixer', keys: 'F3' }, { label: 'Exporter le morceau', icon: 'download', keys: 'Ctrl E' }, { label: 'Activer le métronome', icon: 'metronome', keys: 'C' }, { label: 'Changer de style', icon: 'leaf' }], inline: false };
  build() { this.innerHTML = `<dialog class="cmd"><label>${icon('search')}<input type="text" placeholder="Tape une action" aria-label="Chercher une action" role="combobox" aria-expanded="true" autocomplete="off"></label><div role="listbox"></div></dialog>`; const d = this.d = this.firstChild, i = this.i = this.$('input'); if (this.inline) { d.classList.add('in'); d.setAttribute('open', ''); } i.oninput = e => { e.stopPropagation(); this.s = 0; this.draw(); }; d.onkeydown = e => { const n = this.m.length; if (e.key === 'ArrowDown') this.s = (this.s + 1) % n; else if (e.key === 'ArrowUp') this.s = (this.s - 1 + n) % n; else if (e.key === 'Enter') return this.go(this.s); else return; e.preventDefault(); this.draw(); }; this.$('[role=listbox]').onclick = e => { const o = e.target.closest('[data-i]'); if (o) this.go(+o.dataset.i); }; d.onclick = e => { if (e.target === d && !this.inline) d.close(); }; this.s = 0; this.draw(); }
  go(i) { const c = this.m[i]; if (!c) return; if (!this.inline) this.d.close(); this.emit('run', c); }
  open() { this.i.value = ''; this.s = 0; this.draw(); this.d.showModal(); this.i.focus(); }
  draw() { const n = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), q = n(this.i.value); this.m = this.commands.filter(c => { let k = 0; for (const ch of n(c.label)) if (ch === q[k]) k++; return k >= q.length; }).sort((a, b) => n(b.label).includes(q) - n(a.label).includes(q)); this.$('[role=listbox]').innerHTML = this.m.map((c, i) => `<div role="option" data-i="${i}" aria-selected="${i === this.s}">${icon(c.icon)}<span>${esc(c.label)}</span>${c.keys ? `<kbd>${esc(c.keys)}</kbd>` : ''}</div>`).join('') || '<p>Aucune action trouvée.</p>'; this.$('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }
});

// ================================================================ États
def('Progress', class extends Base {
  static p = { value: .6, label: 'Export', state: 'run', indeterminate: false };
  build() { this.innerHTML = `<div class="sl-h"><span>${esc(this.label)}</span><output></output></div><div class="pg" role="progressbar" aria-label="${esc(this.label)}" aria-valuemin="0" aria-valuemax="100"><i><b></b></i></div>`; }
  update() { const p = this.$('.pg'), v = Math.round(clamp(this.value, 0, 1) * 100); p.className = `pg ${this.state} ${this.indeterminate ? 'ind' : ''}`; if (!this.indeterminate) { p.setAttribute('aria-valuenow', v); p.firstChild.style.width = v + '%'; } else { p.removeAttribute('aria-valuenow'); p.firstChild.style.width = ''; } this.$('output').textContent = { pause: 'En pause', error: 'Échec', done: 'Terminé' }[this.state] || (this.indeterminate ? 'Analyse…' : v + ' %'); }
});
def('Spinner', class extends Base { static p = { size: 40, label: 'Chargement' }; build() { this.innerHTML = `<span class="spin" role="status" aria-label="${esc(this.label)}" style="width:${this.size}px;height:${this.size}px"><i></i></span>`; } });
def('Badge', class extends Base { static p = { label: 'Nouveau', tone: 'accent', icon: '', live: false }; build() { this.innerHTML = '<span></span>'; } update() { const s = this.firstChild; s.className = `bd candy ${this.tone} ${this.live ? 'live' : ''}`; s.innerHTML = (this.icon ? icon(this.icon) : '') + esc(this.label); } });
def('Alert', class extends Base {
  static p = { tone: 'warn', label: 'Latence élevée', text: 'Passe le tampon à 128 échantillons pour jouer sans décalage.', action: 'Régler' };
  build() { this.innerHTML = `<div class="al ${this.tone}" role="alert"><span class="orb">${icon({ go: 'check', accent: 'info' }[this.tone] || 'warn')}</span><div><b>${esc(this.label)}</b><p>${esc(this.text)}</p></div>${this.action ? `<button type="button" class="btn btn-glass sm">${esc(this.action)}</button>` : ''}<button type="button" class="ib btn-quiet sm" aria-label="Fermer">${icon('close')}</button></div>`; const B = this.$$('button'); if (this.action) B[0].onclick = () => this.emit('action', {}); B.at(-1).onclick = () => { const end = () => { this.hidden = true; this.emit('close', {}); }; rm.matches ? end() : this.firstChild.animate([{}, { opacity: 0, transform: 'translateY(-6px)' }], 180).onfinish = end; }; }
});
def('EmptyState', class extends Base {
  static p = { icon: 'wave', label: 'Aucune piste pour l’instant', text: 'Ajoute une piste ou dépose un fichier audio ici.', action: 'Ajouter une piste' };
  build() { this.innerHTML = `<div class="em"><div class="em-o"><i></i><i></i><i></i><span class="orb">${icon(this.icon)}</span></div><h3>${esc(this.label)}</h3><p>${esc(this.text)}</p><button type="button" class="btn candy accent md">${icon('plus')}<span>${esc(this.action)}</span></button></div>`; this.$('button').onclick = () => { burst(this.$('button')); this.emit('action', {}); }; }
});
def('Skeleton', class extends Base { static p = { rows: 3 }; build() { this.innerHTML = `<div class="sk" aria-busy="true" aria-label="Chargement">${range(this.rows).map(i => `<div><i></i><span style="width:${[62, 44, 74, 53][i % 4]}%"></span><b></b></div>`).join('')}</div>`; } });
def('DropZone', class extends Base {
  static p = { label: 'Dépose tes sons ici', text: 'WAV, AIFF, FLAC ou MP3', accept: 'audio/*' };
  build() { this.innerHTML = `<label class="dz"><input type="file" multiple accept="${esc(this.accept)}"><span class="orb">${icon('upload')}</span><b>${esc(this.label)}</b><small>${esc(this.text)}</small></label>`; const z = this.firstChild; let n = 0; const got = f => { if (!f.length) return; const L = [...f]; this.$('b').textContent = L.length === 1 ? L[0].name : L.length + ' fichiers prêts'; burst(this.$('.orb'), 9); this.emit('files', { files: L }); }; z.ondragenter = e => { e.preventDefault(); n++; z.classList.add('over'); }; z.ondragleave = () => { if (--n <= 0) { n = 0; z.classList.remove('over'); } }; z.ondragover = e => e.preventDefault(); z.ondrop = e => { e.preventDefault(); n = 0; z.classList.remove('over'); got(e.dataTransfer.files); }; this.$('input').onchange = e => { e.stopPropagation(); got(e.target.files); }; }
});
def('Kbd', class extends Base { static p = { keys: 'Ctrl+S' }; update() { this.innerHTML = `<span class="kb">${this.keys.split('+').map(k => `<kbd>${esc(k)}</kbd>`).join('')}</span>`; } });

// ================================================================ Décor
const SCENE = { aero: 'prairie', aurora: 'aurora', noir: 'studio', eco: 'foret', aqua: 'lagon', metro: 'rubans', zen: 'galets' };
/** Bulle de savon dessinée une fois, puis recopiée : paroi irisée, fenêtre reflétée, contre-reflet. */
let soap; const bubbleImg = () => {
  if (soap) return soap; const c = soap = document.createElement('canvas'), g = c.getContext('2d'), n = c.width = c.height = 256, x = n / 2, r = x - 2, w = a => `rgba(255,255,255,${a})`;
  const q = g.createRadialGradient(x, x, 0, x, x, r); [[0, 0], [.62, .03], [.86, .16], [1, .66]].forEach(([o, a]) => q.addColorStop(o, w(a))); g.fillStyle = q; g.beginPath(); g.arc(x, x, r, 0, TAU); g.fill();
  g.save(); g.clip(); const k = g.createConicGradient(1.1, x, x); ['#ff7ad9', '#ffe06a', '#6affc8', '#54c8ff', '#b48cff', '#ff7ad9'].forEach((v, i) => k.addColorStop(i / 5, v)); g.strokeStyle = k; for (let i = 0; i < 12; i++) { g.globalAlpha = .06; g.lineWidth = 4 + i * 4; g.beginPath(); g.arc(x, x, r, 0, TAU); g.stroke(); } g.restore();
  const oval = (ox, oy, a, b, t, al) => { g.save(); g.translate(x + ox * r, x + oy * r); g.rotate(t); g.scale(a * r, b * r); const z = g.createRadialGradient(0, 0, 0, 0, 0, 1); z.addColorStop(0, w(al)); z.addColorStop(.75, w(al * .9)); z.addColorStop(1, w(0)); g.fillStyle = z; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); };
  oval(-.42, -.5, .3, .15, -.75, .95); oval(-.68, -.13, .06, .11, .35, .6); g.strokeStyle = w(.6); g.lineCap = 'round'; g.lineWidth = r * .05; g.beginPath(); g.arc(x, x, r * .8, .45, 1.25); g.stroke(); g.strokeStyle = w(.6); g.lineWidth = 1.5; g.beginPath(); g.arc(x, x, r - 1, 0, TAU); g.stroke(); return c;
};
/** Décor plein cadre : image calculée du style, puis bulles, lumière et poussières animées. scene vide : suit le style actif. */
def('Wallpaper', class extends Base {
  static p = { scene: '', bubbles: true };
  build() {
    this.innerHTML = '<div class="wp" aria-hidden="true"><div class="wp-i"></div></div>'; let T = 3; const bg = this.$('.wp-i');
    const B = range(22).map(i => ({ x: (i * .7549 + .08) % 1, y: (i * .5698 + .3) % 1, r: i % 7 === 2 ? 46 + i % 3 * 14 : 5 + i * 29 % 22, s: .010 + i % 5 * .005 }));
    const glow = (g, x, y, r, c, a) => { g.save(); g.globalAlpha = a; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c); q.addColorStop(1, fade(c)); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); };
    const motes = (g, w, h, cs, y0) => { g.save(); g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 26; i++) { const x = ((i * .618 + T * .004 * (1 + i % 3)) % 1.1 - .05) * w, y = h * (y0 + (1 - y0) * ((i * .377) % 1)) + Math.sin(T * .4 + i) * 9; glow(g, x, y, 3 + i * 13 % 11, cs[i % cs.length], .22 + .2 * Math.sin(T * .9 + i * 2)); } g.restore(); };
    const rays = (g, x, y, L, a) => { g.save(); g.globalCompositeOperation = 'lighter'; g.translate(x, y); for (let i = 0; i < 9; i++) { const t = i / 9 * TAU + T * .02, k = .5 + .5 * Math.sin(T * .35 + i * 2.1), q = g.createLinearGradient(0, 0, Math.cos(t) * L, Math.sin(t) * L); q.addColorStop(0, `rgba(255,252,225,${a * k})`); q.addColorStop(1, 'rgba(255,252,225,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(t - .06) * L, Math.sin(t - .06) * L); g.lineTo(Math.cos(t + .06) * L, Math.sin(t + .06) * L); g.fill(); } g.restore(); };
    const S = {
      prairie(g, w, h) { const k = Math.max(w / 1600, h / 900); rays(g, w / 2 + 587 * k, h / 2 - 383 * k, h * 1.3, .2); motes(g, w, h, ['#fffbd0', '#d9ff8a'], .55); },
      foret(g, w, h) { rays(g, w * .16, 0, h * 1.4, .18); motes(g, w, h, ['#ffffd8', '#e6ff9a'], .1); },
      lagon(g, w, h) { rays(g, w * .66, -h * .06, h * 1.5, .22); motes(g, w, h, ['#d8fffa'], .2); },
      aurora(g, w, h) { motes(g, w, h, ['#ffffff', '#a8fff0', '#a9c8ff'], 0); },
      studio(g, w, h) { glow(g, w * .5, h, w * .4, col('accent-500'), .16 + .1 * Math.sin(T * .8)); motes(g, w, h, ['#28cdff', '#9a7aff'], .35); },
      galets() { },
      rubans(g, w, h) { ['track-1', 'go-500', 'warn-500', 'stop-500', 'track-6', 'ink'].forEach((c, k) => { g.beginPath(); const y = i => h * (.95 - k * .07) - (i / 50) ** 1.7 * h * (.75 - k * .1) + Math.sin(i * .12 + k * .7 + T * .25) * h * .07; for (let i = 0; i <= 50; i++) g.lineTo(i / 50 * w, y(i)); for (let i = 50; i >= 0; i--) g.lineTo(i / 50 * w, y(i) + h * .055); g.fillStyle = col(c); g.fill(); }); [[.2, .3, .16], [.38, .2, .07], [.1, .55, .05]].forEach(([x, y, r], k) => { for (let j = 3; j > 0; j--) { g.beginPath(); g.arc(x * w, y * h, r * h * j / 3 * (1 + .03 * Math.sin(T + k)), 0, TAU); g.fillStyle = j % 2 ? col(['stop-500', 'track-1', 'go-500'][k]) : '#fff'; g.fill(); } }); },
    };
    const c = canvas(this.firstChild, (g, w, h) => {
      const n = S[this.scene] ? this.scene : SCENE[document.documentElement.dataset.theme] || 'prairie'; if (bg.dataset.n !== n) { bg.dataset.n = n; bg.className = 'wp-i ' + n; }
      S[n](g, w, h); if (this.bubbles && n !== 'rubans') { const im = bubbleImg(), z = clamp(h / 420, .45, 1.7); B.slice(0, n === 'galets' ? 5 : n === 'studio' || n === 'aurora' ? 0 : 22).forEach(b => { const r = b.r * z; g.drawImage(im, (b.x + Math.sin(T * .3 + b.y * 9) * .02) * w - r, ((b.y - T * b.s) % 1 + 1) % 1 * (h + r * 4) - r * 3, r * 2, r * 2); }); }
    });
    let last = -1; tick(this, t => { if (t - last < .03 && t >= last) return; last = t; T = t + 3; c.paint(); });
  }
});
def('Splash', class extends Base {
  static p = { name: 'Mon studio', version: '1.0', steps: ['Moteur audio', 'Interfaces MIDI', 'Banque de sons', 'Prêt'], auto: false };
  build() { this.innerHTML = `<div class="spl"><fru-wallpaper></fru-wallpaper><div class="spl-c"><b>${esc(this.name)}</b><span>Version ${esc(this.version)}</span></div><fru-progress value="0" label="${esc(this.steps[0])}"></fru-progress></div>`; if (this.auto) this.start(); else this.show(this.steps.length - 2); }
  show(i) { const p = this.$('fru-progress'); p.value = (i + 1) / this.steps.length; p.$('span').textContent = this.steps[i]; }
  async start() { for (let i = 0; i < this.steps.length; i++) { this.show(i); await new Promise(r => setTimeout(r, 700)); } this.emit('ready', {}); }
});
def('Avatar', class extends Base { static p = { name: 'Lou Marin', color: 0, status: '', size: 48 }; build() { this.innerHTML = `<span class="av candy" role="img" aria-label="${esc(this.name)}" style="--c:var(--track-${this.color % 8 + 1});width:${this.size}px;height:${this.size}px;font-size:${this.size * .36}px"><b>${esc(this.name.split(' ').map(x => x[0]).slice(0, 2).join(''))}</b>${this.status ? `<i class="${esc(this.status)}"></i>` : ''}</span>`; } });

// ================================================================ Messagerie
// L'esprit des messageries des années 2000, avec nos propres dessins : persos, cadres, contacts, chat, wizz.
const STATUS = { on: 'En ligne', busy: 'Occupé', away: 'Absent', off: 'Hors ligne' }, STC = { on: 'var(--go-500)', busy: 'var(--stop-500)', away: 'var(--warn-500)', off: '#8a9ca8' };
const trk = i => `var(--track-${((i % 8) + 8) % 8 + 1})`;
const gem = s => `<svg class="m-gem" viewBox="0 0 20 20" aria-hidden="true" style="--c:${STC[s] || STC.off}"><circle cx="10" cy="10" r="8.6"/>${{ on: '<path d="m6 10.300 2.800 2.800L14 7.500"/>', busy: '<path d="M6 10h8" stroke-width="3"/>', away: '<path d="M10 5.500V10l3 2"/>' }[s] || '<path d="m7 7 6 6M13 7l-6 6"/>'}<ellipse class="m-gl" cx="10" cy="5.600" rx="5.600" ry="3"/></svg>`;
const played = () => navigator.userActivation?.hasBeenActive;
const chime = (ns, gap = 90) => { if (played()) ns.forEach((n, i) => setTimeout(() => A.note(n, .7, 'sine', .32), i * gap)); };

// ---------------------------------------------------------------- Persos
const GEAR = {
  headphones: '<path d="M31 37a29 30 0 0 1 58 0" fill="none" stroke="#1b2a36" stroke-width="7"/><path d="M34 30a27 27 0 0 1 40-16" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="2.200" stroke-linecap="round"/><g fill="#1b2a36" stroke="#0b141b"><rect x="22" y="28" width="13" height="24" rx="6"/><rect x="85" y="28" width="13" height="24" rx="6"/></g><g fill="var(--c)"><rect x="24.500" y="32" width="5" height="16" rx="2.500"/><rect x="90.500" y="32" width="5" height="16" rx="2.500"/></g><g fill="#fff" fill-opacity=".6"><rect x="25" y="30" width="7" height="5" rx="2.500"/><rect x="88" y="30" width="7" height="5" rx="2.500"/></g>',
  sprout: '<g class="m-sp"><path d="M60 15C60 8 60 4 59-1" fill="none" stroke="#3f8f1d" stroke-width="3.500" stroke-linecap="round"/><path d="M59 1C50-12 38-11 34-7c4 9 15 13 25 8zM59 2c5-13 17-15 23-11-2 10-12 16-23 11z" fill="#7ed321" stroke="#2f7a12" stroke-width="1.300"/><path d="M40-6c5 0 10 2 14 5M77-6c-5 0-9 2-13 5" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.800" stroke-linecap="round"/></g>',
  cap: '<path d="M33 31C32 11 46 5 60 5s28 6 27 26c-18-6-36-6-54 0z" fill="var(--stop-500)" stroke="#5c0f0a" stroke-width="1.300"/><path d="M80 27c12-2 24 1 28 7-8 4-20 4-31 0z" fill="var(--stop-500)" stroke="#5c0f0a" stroke-width="1.300"/><path d="M40 19c4-8 14-10 24-9" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3.500" stroke-linecap="round"/><circle cx="60" cy="5" r="3" fill="#fff" stroke="#5c0f0a"/>',
  crown: '<path d="M38 20 34-3l13 10L60-9 73 7 86-3l-4 23c-14-5-30-5-44 0z" fill="#ffc928" stroke="#8a5200" stroke-width="1.400" stroke-linejoin="round"/><path d="M39 6l3 9M60-3v12" stroke="#fff" stroke-opacity=".8" stroke-width="2.500" stroke-linecap="round"/><circle cx="60" cy="12" r="3.200" fill="#e8402e" stroke="#7c1206" stroke-width=".8"/>',
  none: '',
};
const buddyMarks = { dance: `<g class="m-fx"><g>${I.note}</g><g>${I.note}</g></g>`, sleep: '<g class="m-fx"><g><path d="M3 3h12L3 17h12"/></g><g><path d="M3 3h12L3 17h12"/></g></g>', love: '<g class="m-fx m-ht"><g><path d="M12 21C2 13 3 5 8 5c2 0 3 1 4 3 1-2 2-3 4-3 5 0 6 8-4 16z"/></g><g><path d="M12 21C2 13 3 5 8 5c2 0 3 1 4 3 1-2 2-3 4-3 5 0 6 8-4 16z"/></g></g>' };
const buddySVG = ({ color = 0, status = 'on', mood = 'idle', gear = 'none', size = 96, bpm = 120, label = '', still = false } = {}) => {
  const u = 'fb' + ++uid, off = status === 'off', nap = status === 'away' || off || mood === 'sleep', m = nap && mood === 'idle' ? 'nap' : mood;
  const eye = x => nap ? `<path d="M${x - 5} 38q5 5 10 0" fill="none" stroke="#12222d" stroke-width="2.600" stroke-linecap="round"/>` : mood === 'love' ? `<path transform="translate(${x - 7.200} 30) scale(.6)" d="M12 21C2 13 3 5 8 5c2 0 3 1 4 3 1-2 2-3 4-3 5 0 6 8-4 16z" fill="#e8203a" stroke="#7c0616"/>` : `<g class="m-ey"><ellipse cx="${x}" cy="37" rx="4.200" ry="6.200" fill="#12222d"/><circle cx="${x + 1.300}" cy="34.300" r="1.700" fill="#fff"/><circle cx="${x - 1.200}" cy="40" r=".9" fill="#fff" fill-opacity=".7"/></g>`;
  const mouth = nap ? '<ellipse cx="60" cy="50" rx="3" ry="2.400" fill="#12222d"/>' : status === 'busy' && mood === 'idle' ? '<path d="M53 50.500q7-3 14 0" fill="none"/>' : mood === 'dance' || mood === 'wave' || mood === 'love' ? '<path d="M50 46q10 3 20 0-2 11-10 11t-10-11z" fill="#7c1020"/><path d="M55 54q5-3 10 0-2 3-5 3t-5-3z" fill="#ff7a8a" stroke="none"/>' : '<path d="M51 47q9 8.500 18 0" fill="none"/>';
  return `<svg class="m-bu" viewBox="-6 -20 132 164" data-m="${esc(m)}" ${still ? 'data-still' : ''} role="img" aria-label="${esc(label || 'Perso, ' + (STATUS[status] || '').toLowerCase())}" style="--c:${off ? '#a9b8c2' : trk(color)};--beat:${(60 / bpm).toFixed(3)}s;height:${size}px"><defs>
<radialGradient id="${u}a" cx=".42" cy=".28" r=".85"><stop offset="0" style="stop-color:color-mix(in oklab,var(--c),#fff 48%)"/><stop offset=".42" style="stop-color:var(--c)"/><stop offset="1" style="stop-color:var(--d)"/></radialGradient>
<radialGradient id="${u}b" cx=".5" cy="1.050" r=".6"><stop offset="0" style="stop-color:color-mix(in oklab,var(--c),#fff 72%)" stop-opacity=".95"/><stop offset="1" style="stop-color:var(--c)" stop-opacity="0"/></radialGradient>
<linearGradient id="${u}c" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".06"/></linearGradient></defs>
<ellipse class="m-sh" cx="60" cy="136" rx="37" ry="5"/><g class="m-al"><g class="m-bo"><path d="M60 61c23 0 37 29 37 51 0 17-17 22-37 22s-37-5-37-22c0-22 14-51 37-51z" fill="url(#${u}a)" class="m-ou"/><path d="M60 61c23 0 37 29 37 51 0 17-17 22-37 22s-37-5-37-22c0-22 14-51 37-51z" fill="url(#${u}b)"/><path d="M57 67c-16 2-27 23-28 40 8 3 13-3 17-14 4-12 10-19 19-24-2-1-5-2-8-2z" fill="url(#${u}c)" opacity=".8"/></g>
<g class="m-ha m-l"><ellipse cx="17" cy="101" rx="9.500" ry="11.500" fill="url(#${u}a)" class="m-ou"/><ellipse cx="15.500" cy="95.500" rx="5" ry="4" fill="url(#${u}c)"/></g><g class="m-ha m-r"><ellipse cx="103" cy="101" rx="9.500" ry="11.500" fill="url(#${u}a)" class="m-ou"/><ellipse cx="101.500" cy="95.500" rx="5" ry="4" fill="url(#${u}c)"/></g>
<g class="m-he"><ellipse cx="60" cy="38" rx="29" ry="26.500" fill="url(#${u}a)" class="m-ou"/><ellipse cx="60" cy="38" rx="29" ry="26.500" fill="url(#${u}b)"/><g class="m-fa">${eye(49.5)}${eye(70.5)}<g stroke="#12222d" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round">${mouth}</g><g fill="#ff6f8f" fill-opacity=".5"><ellipse cx="41" cy="46" rx="4.500" ry="2.800"/><ellipse cx="79" cy="46" rx="4.500" ry="2.800"/></g></g><path d="M36 30c2-11 13-16 24-16s22 5 24 16c-13-7-35-7-48 0z" fill="url(#${u}c)" opacity=".86"/>${GEAR[gear] || ''}</g></g>${buddyMarks[mood] || (nap && !off ? buddyMarks.sleep : '')}</svg>`;
};
G.buddy = buddySVG;
// Les yeux suivent le pointeur.
const watchers = new Set(); let eyeEv = null;
addEventListener('pointermove', e => { if (rm.matches || !watchers.size) return; if (!eyeEv) requestAnimationFrame(() => { const { clientX: x, clientY: y } = eyeEv; eyeEv = null; for (const w of watchers) { if (!w.isConnected) { watchers.delete(w); continue; } const r = w.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) continue; const dx = x - r.left - r.width / 2, dy = y - r.top - r.height * .35, k = Math.min(1, Math.hypot(dx, dy) / 160) / (Math.hypot(dx, dy) || 1); w.style.setProperty('--ex', (dx * k * 4.5).toFixed(2) + 'px'); w.style.setProperty('--ey', (dy * k * 3).toFixed(2) + 'px'); } }); eyeEv = e; }, { passive: true });

def('Buddy', class extends Base {
  static p = { color: 0, status: 'on', mood: 'idle', gear: 'none', size: 120, bpm: 120, label: '', still: false };
  build() { this.addEventListener('click', () => { this.hop(); this.emit('poke', {}); }); if (!this.still) watchers.add(this); }
  update() { this.innerHTML = buddySVG(this._v); }
  /** Petit saut de joie. */
  hop() { if (rm.matches) return; this.firstChild.animate([{ transform: 'none' }, { transform: 'scale(1.12,.84)', offset: .15 }, { transform: 'translateY(-26%) scale(.93,1.1)', offset: .45 }, { transform: 'scale(1.1,.88)', offset: .78 }, { transform: 'none' }], { duration: 620, easing: 'ease-out' }); burst(this, 9, trk(this.color)); }
});

// ---------------------------------------------------------------- Images et cadres
const svg100 = s => `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`;
const lg = (id, a, b, c) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/>${c ? `<stop offset=".55" stop-color="${c}"/>` : ''}<stop offset="1" stop-color="${b}"/></linearGradient>`, rg = (id, a, b, c, y = .3) => `<radialGradient id="${id}" cx=".4" cy="${y}" r=".8"><stop stop-color="${a}"/><stop offset=".45" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>`;
const PIC = {
  vinyle: u => `<defs>${lg(u + 'a', '#ffd66b', '#e8551f', '#ff9a2e')}${rg(u + 'b', '#5a6672', '#1b2229', '#06090c')}${rg(u + 'c', '#fff', '#35c8ff', '#0668b8')}</defs><rect width="100" height="100" fill="url(#${u}a)"/><path d="M0 70 100 20v80H0z" fill="#fff" fill-opacity=".14"/><ellipse cx="50" cy="88" rx="34" ry="5" fill="#5c1a00" fill-opacity=".35"/><g class="m-spin"><circle cx="50" cy="50" r="36" fill="url(#${u}b)"/><g fill="none" stroke="#fff" stroke-opacity=".12"><circle cx="50" cy="50" r="31"/><circle cx="50" cy="50" r="26"/><circle cx="50" cy="50" r="21"/></g><path d="M50 50 22 27a36 36 0 0 1 14-11zM50 50l28 23a36 36 0 0 1-14 11z" fill="#fff" fill-opacity=".28"/><circle cx="50" cy="50" r="13" fill="url(#${u}c)"/><circle cx="50" cy="50" r="2.500" fill="#fff"/></g>`,
  fleur: u => `<defs>${lg(u + 'a', '#bdf0ff', '#8edb3c', '#dff9e0')}${rg(u + 'b', '#fff', '#ff8fc4', '#d81f7a')}${rg(u + 'c', '#fffbc0', '#ffd21f', '#e08a00')}</defs><rect width="100" height="100" fill="url(#${u}a)"/><path d="M50 55c-2 18-2 30 2 47" stroke="#3c8c17" stroke-width="4" fill="none"/><path d="M51 84c10-14 24-14 30-10-4 12-18 16-30 10z" fill="#6cc52a" stroke="#2f7a12"/><g stroke="#a80f58" stroke-width=".8">${range(7).map(i => `<ellipse cx="50" cy="25" rx="10.500" ry="17" fill="url(#${u}b)" transform="rotate(${i * 360 / 7} 50 45)"/>`).join('')}</g><circle cx="50" cy="45" r="11" fill="url(#${u}c)" stroke="#a86400" stroke-width=".8"/><circle cx="72" cy="80" r="2.600" fill="#fff" fill-opacity=".85"/>`,
  poisson: u => `<defs>${lg(u + 'a', '#7fe8f5', '#02506e', '#12a6c4')}${rg(u + 'b', '#fff3a8', '#ff9a1f', '#d84a08')}</defs><rect width="100" height="100" fill="url(#${u}a)"/><path d="M20 0 8 100h22L34 0zM60 0l6 100h20L70 0z" fill="#fff" fill-opacity=".12"/><path d="M0 92c20-8 34 2 52-3s34-4 48 1v10H0z" fill="#f2dfa0"/><g class="m-swim"><path d="M70 50c10-12 18-14 22-13-3 8-3 18 0 27-5 1-13-2-22-14z" fill="url(#${u}b)" stroke="#9c3203"/><path d="M14 51c8-19 44-24 60-1-16 21-51 21-60 1z" fill="url(#${u}b)" stroke="#9c3203"/><path d="M42 33c6-8 16-8 20-4-2 4-6 7-10 7zM36 35c6 10 6 22 0 32M52 34c5 10 5 21 0 31" fill="#fff" fill-opacity=".75" stroke="#9c3203" stroke-width=".8"/><path d="M22 43c8-9 26-11 38-5-12-1-26 0-38 5z" fill="#fff" fill-opacity=".7"/><circle cx="25" cy="48" r="4.500" fill="#fff"/><circle cx="24.500" cy="48.500" r="2.700" fill="#10202b"/></g><g fill="#fff" fill-opacity=".25" stroke="#fff" stroke-opacity=".8"><circle cx="12" cy="30" r="4"/><circle cx="18" cy="17" r="2.500"/><circle cx="9" cy="10" r="1.800"/></g>`,
  ballon: u => `<defs>${lg(u + 'a', '#1c8fe8', '#d8f4ff', '#7fd0fb')}${rg(u + 'b', '#ffd0c4', '#ff4a2e', '#a80f0a')}</defs><rect width="100" height="100" fill="url(#${u}a)"/><path d="M0 88c10-10 22-6 26-2 8-10 24-8 30 0 10-8 26-6 44 2v12H0z" fill="#fff" fill-opacity=".9"/><g class="m-swim"><path d="M50 10c18 0 28 13 28 27 0 15-14 24-20 33H42c-6-9-20-18-20-33 0-14 10-27 28-27z" fill="url(#${u}b)" stroke="#7c0a06" stroke-width=".8"/><path d="M50 10c8 0 12 13 12 27 0 15-4 24-6 33H44c-2-9-6-18-6-33 0-14 4-27 12-27z" fill="#ffd21f" fill-opacity=".92"/><path d="M29 26c4-9 12-13 20-13-8 5-13 13-15 23-4-1-6-4-5-10z" fill="#fff" fill-opacity=".7"/><path d="M44 70v8M56 70v8" stroke="#5a3a1a"/><rect x="42.500" y="77" width="15" height="10" rx="2.500" fill="#b87a3a" stroke="#5a3a1a"/></g>`,
  lune: u => `<defs>${lg(u + 'a', '#0a1440', '#5a4fc4', '#22307f')}${rg(u + 'b', '#fffef0', '#ffe9a0', '#d8a23c')}</defs><rect width="100" height="100" fill="url(#${u}a)"/><path d="M63 16a36 36 0 1 0 22 52A31 31 0 0 1 63 16z" fill="url(#${u}b)" stroke="#a87a20" stroke-width=".6"/><g fill="#fff">${[[74, 26, 3], [86, 44, 2], [20, 18, 2.2], [66, 48, 1.6], [90, 14, 1.6], [12, 80, 1.8]].map(([x, y, r]) => `<path d="M${x} ${y - r * 2}q0 ${r * 2} ${r * 2} ${r * 2}q${-r * 2} 0 ${-r * 2} ${r * 2}q0 ${-r * 2} ${-r * 2} ${-r * 2}q${r * 2} 0 ${r * 2} ${-r * 2}z"/>`).join('')}</g><path d="M0 92c18-8 30-2 44-6s34-6 56 2v12H0z" fill="#0a1238" fill-opacity=".8"/>`,
  cactus: u => `<defs>${lg(u + 'a', '#ffdf8f', '#ff7f5c', '#ffb86b')}${lg(u + 'b', '#b4f05a', '#1f7a1a', '#5cc02a')}${lg(u + 'c', '#ff9a5c', '#a83a10')}</defs><rect width="100" height="100" fill="url(#${u}a)"/><circle cx="78" cy="24" r="12" fill="#fff8d0" fill-opacity=".9"/><path d="M0 84h100v16H0z" fill="#e8a860"/><g fill="url(#${u}b)" stroke="#14560f"><path d="M20 38a6 6 0 0 1 12 0v10h8v12H29c-6 0-9-4-9-9zM80 32a6 6 0 0 0-12 0v14h-8v12h11c6 0 9-4 9-9z"/><rect x="38" y="16" width="24" height="58" rx="12"/></g><path d="M44 24v42" stroke="#fff" stroke-opacity=".65" stroke-width="4" stroke-linecap="round"/><path d="M34 70h32l-4 20H38z" fill="url(#${u}c)" stroke="#7c2606"/><path d="M50 17c-6-3-6-10-2-11 1-4 6-4 7 0 5 1 4 8-1 10z" fill="#ff5fa8" stroke="#a80f58" stroke-width=".8"/>`,
};
const picture = o => { if (o.src) return `<img src="${esc(o.src)}" alt="" draggable="false">`; const u = 'fp' + ++uid; return PIC[o.picture] ? svg100(PIC[o.picture](u)) : `<span class="m-pb">${buddySVG({ ...o, size: Math.round(o.size * 1.02), label: ' ' })}</span>`; };
const frameHTML = o => `<span class="m-fr candy ${esc(o.frame || 'verre')}" role="img" aria-label="${esc((o.name ? o.name + ', ' : '') + (STATUS[o.status] || '').toLowerCase())}" style="--s:${o.size}px;--c:${STC[o.status] || STC.off}"><span class="m-fi">${picture(o)}</span>${o.badge === false ? '' : gem(o.status)}</span>`;
def('DisplayPicture', class extends Base {
  static p = { name: 'Lou', status: 'on', picture: 'perso', src: '', color: 0, gear: 'none', mood: 'idle', frame: 'verre', size: 120, badge: true };
  update(k) {
    const f = this.firstChild; if (k === 'status' && f) { f.style.setProperty('--c', STC[this.status] || STC.off); const g = this.$('.m-gem'); if (g) g.outerHTML = gem(this.status); f.setAttribute('aria-label', `${this.name}, ${STATUS[this.status].toLowerCase()}`); if (this.picture === 'perso' && !this.src) this.$('.m-fi').innerHTML = picture(this._v); if (!rm.matches) f.animate([{ filter: 'brightness(1.7) saturate(1.4)' }, { filter: 'none' }], 500); return; }
    if ((k === 'picture' || k === 'src') && f && !rm.matches) { const i = this.$('.m-fi'); i.animate([{ transform: 'perspective(500px) rotateY(0)' }, { transform: 'perspective(500px) rotateY(90deg)' }], 150).onfinish = () => { i.innerHTML = picture(this._v); i.animate([{ transform: 'perspective(500px) rotateY(-90deg)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,1.5,.5,1)' }); }; return; }
    this.innerHTML = frameHTML(this._v);
  }
});

// ---------------------------------------------------------------- Émoticônes
const EH = 'M12 21C2 13 3 5 8 5c2 0 3 1 4 3 1-2 2-3 4-3 5 0 6 8-4 16z', eyes = (y = 13, r = 2.7) => `<g fill="#3a1e00"><ellipse cx="11.500" cy="${y}" rx="${r * .74}" ry="${r}"/><ellipse cx="20.500" cy="${y}" rx="${r * .74}" ry="${r}"/></g><g fill="#fff"><circle cx="12" cy="${y - 1}" r=".8"/><circle cx="21" cy="${y - 1}" r=".8"/></g>`, ln = d => `<path d="${d}" fill="none" stroke="#3a1e00" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/>`, tear = (x, y) => `<path class="m-tear" d="M${x} ${y}c2 3 3 4.500 3 6a3 3 0 0 1-6 0c0-1.500 1-3 3-6z" fill="#4cc4ff" stroke="#0668b8" stroke-width=".7"/>`;
const EMO = {
  sourire: [':)', 'Sourire', eyes() + ln('M9.500 19q6.500 6 13 0')], rire: [':D', 'Rire', eyes(12) + '<path d="M8.500 17.500q7.500 2.500 15 0-1 8.500-7.500 8.500t-7.500-8.500z" fill="#8a1020" stroke="#3a1e00" stroke-width="1.300" stroke-linejoin="round"/><path d="M10 18.800q6 1.600 12 0l-.6 1.900q-5.400 1.200-10.800 0z" fill="#fff"/>'],
  clin: [';)', 'Clin d’œil', '<ellipse cx="11.500" cy="13" rx="2" ry="2.700" fill="#3a1e00"/><circle cx="12" cy="12" r=".8" fill="#fff"/>' + ln('M18 13.500q2.500-2.500 5 0M9.500 19q6.500 6 13 0')], langue: [':P', 'Langue tirée', eyes() + ln('M9 18.500q7 4 14 0') + '<path d="M14 20.500h7v3.500a3.500 3.500 0 0 1-7 0z" fill="#ff5f7a" stroke="#8a1020" stroke-width="1"/>'],
  cool: ['8)', 'Cool', '<path d="M5.500 11h21l-1 4.500q-1 3-4.500 3t-4.500-3.500h-1q-.8 3.500-4.500 3.500t-4.500-3z" fill="#10181f" stroke="#000" stroke-width=".8"/><path d="M8 12.500l4 0-3 3.500zM18.500 12.500l4 0-3 3.500z" fill="#fff" fill-opacity=".65"/>' + ln('M11 22q5 3.500 10 0')], bisou: [':*', 'Bisou', eyes() + '<path transform="translate(11.500 17.500) scale(.38)" d="' + EH + '" fill="#e8203a" stroke="#7c0616" stroke-width="1.500"/>'],
  amour: [':x', 'Amoureux', `<g fill="#e8203a" stroke="#7c0616" stroke-width="1.500"><path transform="translate(5.500 6.500) scale(.46)" d="${EH}"/><path transform="translate(15.500 6.500) scale(.46)" d="${EH}"/></g>` + ln('M9.500 20q6.500 5.500 13 0')], triste: [':(', 'Triste', eyes(14) + ln('M10 23q6-5.500 12 0M8.500 9.500l4-1.500M23.500 9.500l-4-1.500')],
  pleure: [':\'(', 'En larmes', eyes(14) + ln('M11 23.500q5-4.500 10 0') + tear(8.5, 16)], colere: [':@', 'En colère', eyes(14.5) + ln('M10.500 23q5.500-4 11 0M8 9.500l5 2.500M24 9.500l-5 2.500'), 'r'], surpris: [':O', 'Surpris', eyes(12, 3.2) + '<ellipse cx="16" cy="21.500" rx="3.200" ry="4" fill="#8a1020" stroke="#3a1e00" stroke-width="1.200"/>'],
  gene: [':$', 'Gêné', eyes() + '<g fill="#ff5f5f" fill-opacity=".55"><ellipse cx="8" cy="18" rx="3" ry="2"/><ellipse cx="24" cy="18" rx="3" ry="2"/></g>' + ln('M12 21q2-1.500 4 0t4 0')], doute: [':S', 'Dubitatif', eyes() + ln('M10 22q3-3 6-1t6-1.500')], dodo: ['|-)', 'Endormi', ln('M8.500 14q2.800 2.500 5.600 0M18 14q2.800 2.500 5.600 0') + '<ellipse cx="16" cy="21" rx="2.300" ry="1.800" fill="#8a1020"/>'],
};
const THING = {
  coeur: ['(l)', 'Cœur', u => `<defs>${rg(u, '#ffb0ba', '#f0283f', '#8a0418')}</defs><path d="M16 28C3 18 2 7 9 5c4-1 6 2 7 4 1-2 3-5 7-4 7 2 6 13-7 23z" fill="url(#${u})" stroke="#6c0212"/><path d="M6.500 11c0-4 4-5.500 7-2-3 0-5 1.500-7 2z" fill="#fff" fill-opacity=".85"/>`],
  etoile: ['(*)', 'Étoile', u => `<defs>${rg(u, '#fffbd0', '#ffd21f', '#d87a00')}</defs><path d="m16 3 3.900 8.300 9.100 1.200-6.600 6.300 1.700 9L16 23.400 7.900 27.800l1.700-9L3 12.500l9.100-1.200z" fill="url(#${u})" stroke="#8a4a00" stroke-linejoin="round"/><path d="m15.500 6-2.700 6.500-6.500 1c4 .5 9 0 10-1z" fill="#fff" fill-opacity=".8"/>`],
  note: ['(8)', 'Note de musique', u => `<defs>${rg(u, '#c8f0ff', '#1c9cf0', '#04407c')}</defs><path d="M11 8.500 27 4v16.500a4.500 3.800 0 1 1-3-3.500V10.500l-10 2.800V24a4.500 3.800 0 1 1-3-3.500z" fill="url(#${u})" stroke="#032f5c"/><path d="M12.500 9.500 25.500 6v2l-13 3.500z" fill="#fff" fill-opacity=".7"/>`],
  soleil: ['(#)', 'Soleil', u => `<defs>${rg(u, '#fffbd0', '#ffc61f', '#f07800')}</defs><g fill="#ff9a1f" stroke="#a85200" stroke-width=".7">${range(8).map(i => `<path d="M13.500 6 16 .8 18.500 6z" transform="rotate(${i * 45} 16 16)"/>`).join('')}</g><circle cx="16" cy="16" r="9" fill="url(#${u})" stroke="#a85200"/><ellipse cx="14.500" cy="11.500" rx="5" ry="3" fill="#fff" fill-opacity=".7"/>`],
  fleur: ['(f)', 'Fleur', u => `<defs>${rg(u, '#ffe0f0', '#ff6fb4', '#b80f64')}</defs><path d="M16 17v13M16 27c3-4 7-4 9-3-2 4-6 5-9 3z" stroke="#2f7a12" stroke-width="1.800" fill="#6cc52a"/><g fill="url(#${u})" stroke="#8a0c4a" stroke-width=".6">${range(6).map(i => `<ellipse cx="16" cy="6.500" rx="4" ry="5.500" transform="rotate(${i * 60} 16 12.500)"/>`).join('')}</g><circle cx="16" cy="12.500" r="3.600" fill="#ffd21f" stroke="#a86400" stroke-width=".7"/>`],
  cafe: ['(c)', 'Café', u => `<defs>${lg(u, '#fff', '#a8c4d8')}</defs><path d="M23 14h2.500a4 4 0 0 1 0 8H22" fill="none" stroke="#5a7a90" stroke-width="2.400"/><path d="M6 11h18v9q0 7-9 7t-9-7z" fill="url(#${u})" stroke="#4a6a80"/><ellipse cx="15" cy="11" rx="9" ry="2.600" fill="#6b3a12" stroke="#4a6a80"/><path d="M9 15v5" stroke="#fff" stroke-width="2.200" stroke-linecap="round"/><path class="m-tear" d="M12 7q-2-2 0-4M17 7q-2-2 0-4" stroke="#fff" stroke-width="1.600" fill="none" stroke-linecap="round"/>`],
  cadeau: ['(g)', 'Cadeau', u => `<defs>${lg(u, '#8fe0ff', '#0668b8', '#1c9cf0')}</defs><rect x="5" y="14" width="22" height="14" rx="2" fill="url(#${u})" stroke="#033a6c"/><rect x="3.500" y="9.500" width="25" height="6" rx="1.800" fill="url(#${u})" stroke="#033a6c"/><path d="M13.500 9.500h5V28h-5z" fill="#f0283f" stroke="#7c0616" stroke-width=".8"/><path d="M16 9.500C8 9 8 3 11.500 3S16 6 16 9.500C16 6 17 3 20.500 3S24 9 16 9.500z" fill="#ff5f6f" stroke="#7c0616"/><path d="M6 11h7M6.500 16.500v6" stroke="#fff" stroke-opacity=".7" stroke-width="1.800" stroke-linecap="round"/>`],
  arc: ['(r)', 'Arc-en-ciel', () => `<g fill="none" stroke-width="2.600">${['#f0283f', '#ff9a1f', '#ffe01f', '#4cc42a', '#1c9cf0', '#8a4fe0'].map((c, i) => `<path d="M${3.500 + i * 2.200} 25a${12.500 - i * 2.200} ${15 - i * 2.200} 0 0 1 ${25 - i * 4.400} 0" stroke="${c}"/>`).join('')}</g><g fill="#fff" stroke="#8ab4d0" stroke-width=".8"><path d="M3 28a3.500 3.500 0 0 1 1-6.500 4.500 4.500 0 0 1 8 1 3 3 0 0 1 0 5.500zM20 28a3.200 3.200 0 0 1 .5-6 4.500 4.500 0 0 1 8 .5 3 3 0 0 1 0 5.500z"/></g>`],
};
const emoSVG = (n, size = 24) => { const u = 'fe' + ++uid, f = EMO[n], t = THING[n] || (f ? null : THING.coeur), r = f?.[3]; return `<svg class="m-em" viewBox="0 0 32 32" width="${size}" height="${size}" role="img" aria-label="${esc((f || t)[1])}">${t ? t[2](u) : `<defs>${rg(u, r ? '#ffd0b0' : '#fffbc8', r ? '#ff5a2a' : '#ffd21f', r ? '#a00f04' : '#e08200')}<linearGradient id="${u}g" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient></defs><circle cx="16" cy="16" r="14" fill="url(#${u})" stroke="${r ? '#6c0a02' : '#8a4e00'}"/><ellipse cx="16" cy="26" rx="8" ry="3" fill="#fff" fill-opacity=".28"/>${f[2]}<path d="M5 12C6 5 11 3.200 16 3.200S26 5 27 12c-5-4.500-17-4.500-22 0z" fill="url(#${u}g)"/>`}</svg>`; };
const CODES = new Map(Object.entries({ ...EMO, ...Object.fromEntries(Object.entries(THING).map(([k, v]) => [k === 'fleur' ? 'fleur' : k, v])) }).map(([k, v]) => [v[0].toLowerCase(), k]));
const CRE = new RegExp('(^|\\s)(' + [...CODES.keys()].sort((a, b) => b.length - a.length).map(c => c.replace(/[^\w\s]/g, '\\$&')).join('|') + ')(?=$|[\\s.,!?])', 'gi');
/** Texte brut vers HTML sûr, codes remplacés par les émoticônes. */
G.emoticons = (text, size = 22) => { let o = '', i = 0; for (const m of String(text).matchAll(CRE)) { o += esc(text.slice(i, m.index) + m[1]) + emoSVG(CODES.get(m[2].toLowerCase()), size); i = m.index + m[0].length; } return o + esc(String(text).slice(i)); };
def('Emoticon', class extends Base { static p = { name: 'sourire', size: 32 }; update() { this.innerHTML = emoSVG(this.name, this.size); } });
const pickHTML = () => `<div class="m-ep" role="group" aria-label="Émoticônes">${[...CODES].map(([c, n]) => `<button type="button" data-n="${n}" data-c="${esc((EMO[n] || THING[n])[0])}" title="${esc((EMO[n] || THING[n])[1] + '  ' + (EMO[n] || THING[n])[0])}">${emoSVG(n, 28)}</button>`).join('')}</div>`;
def('EmoticonPicker', class extends Base {
  static p = {};
  build() { this.innerHTML = pickHTML(); rove(this, 'button', true); this.addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.emit('pick', { name: b.dataset.n, code: b.dataset.c }); }); }
});

// ---------------------------------------------------------------- Wizz et clins d'œil
/** Secoue un élément, comme un coup de coude. */
G.nudge = el => { if (played()) { A.noise(.09, 300, .5, 'lowpass'); [0, 90, 180].forEach((d, i) => setTimeout(() => A.note(45 - i * 2, .12, 'square', .12), d)); } if (rm.matches) { el.animate([{ outline: '3px solid var(--warn-500)' }, { outline: '3px solid transparent' }], 900); return; } const r = rnd(7); el.animate([...range(16).map(i => ({ transform: `translate(${(r() - .5) * 18 * (1 - i / 18)}px,${(r() - .5) * 13 * (1 - i / 18)}px) rotate(${(r() - .5) * 1.4}deg)` })), { transform: 'none' }], { duration: 620 }); };
def('Nudge', class extends Base {
  static p = { label: 'Envoyer un wizz', target: '' };
  build() { this.innerHTML = `<button type="button" class="btn candy warn md m-nb">${icon('bell')}<span>${esc(this.label)}</span></button>`; let until = 0; this.firstChild.onclick = () => { const t = performance.now(); if (t < until) return; until = t + 900; G.nudge(this.target ? document.querySelector(this.target) || this : this); this.emit('nudge', {}); }; }
});
const WINKS = { bisous: { n: 'coeur', mood: 'love', gear: 'none', color: 3, notes: [72, 76, 79, 84] }, concert: { n: 'note', mood: 'dance', gear: 'headphones', color: 0, notes: [60, 67, 72, 67, 76] }, fete: { n: 'etoile', mood: 'wave', gear: 'crown', color: 1, notes: [67, 72, 76, 79, 84] } };
def('Wink', class extends Base {
  static p = { kind: 'concert', size: 190 };
  build() { this.classList.add('m-wk'); this.setAttribute('aria-hidden', 'true'); }
  /** Joue le clin d'œil par-dessus le parent ; la promesse finit avec lui. */
  play(kind = this.kind) {
    const w = WINKS[kind] || WINKS.concert; this.innerHTML = `<span class="m-wb">${buddySVG({ ...w, size: this.size, bpm: 140 })}</span>`; const b = this.firstChild, H = this.clientHeight || 300, W = this.clientWidth || 300; chime(w.notes, 110); this.emit('play', { kind });
    if (rm.matches) return new Promise(r => setTimeout(() => { this.innerHTML = ''; r(); }, 1400));
    for (const i of range(22)) { const p = document.createElement('i'), r = rnd(i * 31 + 5), a = r() * TAU, d = (.3 + r() * .5) * Math.min(W, H), s = 16 + r() * 26; p.innerHTML = emoSVG(w.n, s); this.prepend(p); p.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d * .7}px)) scale(1) rotate(${(r() - .5) * 70}deg)`, opacity: 1, offset: .5 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d * 1.3}px),calc(-50% + ${Math.sin(a) * d * .7 + H * .45}px)) scale(.8) rotate(${(r() - .5) * 240}deg)`, opacity: 0 }], { duration: 1500 + r() * 900, delay: 420 + r() * 700, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'both' }); }
    return b.animate([{ transform: `translate(-50%,${H * .6}px) scale(.5)` }, { transform: 'translate(-50%,-56%) scale(1.12,1.05)', offset: .14 }, { transform: 'translate(-50%,-50%) scale(1)', offset: .22 }, { transform: 'translate(-50%,-50%) scale(1)', offset: .84 }, { transform: `translate(-50%,${H * .6}px) scale(.6)` }], { duration: 2900, easing: 'ease-in-out', fill: 'both' }).finished.then(() => { this.innerHTML = ''; this.emit('end', { kind }); }).catch(() => {});
  }
});

// ---------------------------------------------------------------- Présence
const presenceHTML = o => `<div class="m-pz toast"><span class="m-pf">${frameHTML({ ...o, size: 58, badge: false })}</span><p><b>${esc(o.name)}</b><span>${esc(o.text || { on: 'vient de se connecter', off: 'vient de se déconnecter', busy: 'est occupé en ce moment', away: 'sera bientôt de retour' }[o.status])}</span></p><button type="button" class="ib btn-quiet sm" aria-label="Fermer">${icon('close')}</button></div>`;
def('Presence', class extends Base {
  static p = { name: 'Lou Marin', status: 'on', text: '', color: 0, gear: 'none', picture: 'perso', mood: 'wave' };
  update() { this.innerHTML = presenceHTML(this._v); this.$('button').onclick = () => { this.emit('close', {}); this.remove(); }; this.$('p').onclick = () => this.emit('open', { name: this.name }); }
});
/** Fait glisser une alerte de présence en bas à droite. Renvoie une fonction qui la ferme. */
G.presence = (o = {}) => { let z = document.querySelector('.toasts'); if (!z) { z = document.createElement('div'); z.className = 'toasts'; z.setAttribute('role', 'status'); document.body.append(z); } const d = document.createElement('div'); d.innerHTML = presenceHTML({ name: 'Lou', status: 'on', color: 0, mood: 'wave', ...o }); const t = d.firstChild; t.classList.add('up'); z.append(t); if (o.sound !== false) chime(o.status === 'off' ? [79, 72] : [72, 79, 88]); let id; const end = () => { clearTimeout(id); t.classList.add('bye'); setTimeout(() => t.remove(), rm.matches ? 0 : 260); }, go = () => id = setTimeout(end, o.time || 5000); go(); t.onpointerenter = () => clearTimeout(id); t.onpointerleave = go; t.querySelector('button').onclick = end; t.querySelector('p').onclick = () => { o.run?.(); end(); }; return end; };

const statusMenu = (at, now, done) => G.menu(Object.entries(STATUS).map(([k, l]) => ({ label: l, checked: k === now, run: () => done(k) })), at, true);
/** Texte qui se modifie sur place. */
const inline = (el, max, done) => { el.contentEditable = 'plaintext-only'; el.spellcheck = false; el.setAttribute('role', 'textbox'); let was; el.onfocus = () => { was = el.textContent; }; el.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); el.blur(); } else if (e.key === 'Escape') { el.textContent = was; el.blur(); } }; el.oninput = e => e.stopPropagation(); el.onblur = () => { const v = el.textContent.trim().slice(0, max); if (v !== was) done(v); }; };
def('Profile', class extends Base {
  static p = { name: 'Lou Marin', status: 'on', message: 'en studio jusqu’à minuit', playing: 'Marée haute', color: 1, gear: 'headphones', picture: 'perso', frame: 'verre' };
  build() {
    this.innerHTML = `<div class="m-pr glass"><fru-display-picture size="92"></fru-display-picture><div><div class="m-pn"><b aria-label="Nom affiché"></b><button type="button" class="m-ps" aria-haspopup="menu"></button></div><p aria-label="Message personnel"></p><small>${icon('note')}<span></span></small></div></div>`;
    const f = this.f = this.$('fru-display-picture'); for (const k of ['status', 'color', 'gear', 'picture', 'frame', 'name']) f[k] = this[k];
    inline(this.$('b'), 40, v => { if (v) this.put('name', v, 'change'); else this.update(); }); inline(this.$('p'), 120, v => this.put('message', v, 'change')); this.$('.m-ps').onclick = e => statusMenu(e.currentTarget, this.status, s => this.put('status', s, 'change'));
  }
  update(k) { if (k in { status: 1, color: 1, gear: 1, picture: 1, frame: 1, name: 1 }) this.f[k] = this[k]; this.$('b').textContent = this.name; this.$('p').textContent = this.message; this.$('p').dataset.e = 'Partage un message perso'; this.$('small').hidden = !this.playing; this.$('small span').textContent = this.playing; this.$('.m-ps').innerHTML = `${gem(this.status)}<span>${STATUS[this.status]}</span>${icon('chevron')}`; }
});
const PALS = [{ name: 'Ari Noé', status: 'on', color: 3, message: 'cherche une ligne de basse', gear: 'headphones' }, { name: 'Sam Kali', status: 'on', color: 1, playing: 'Lagon, version 3', gear: 'sprout' }, { name: 'Max', status: 'busy', color: 4, message: 'en répétition', gear: 'cap' }, { name: 'Inès R.', status: 'away', color: 5, message: 'je reviens dans 10 min' }, { name: 'Théo', status: 'off', color: 0, message: '' }, { name: 'Jo', status: 'off', color: 2, message: 'en vacances' }];
def('ContactList', class extends Base {
  static p = { contacts: PALS, selected: -1 };
  build() {
    this.innerHTML = '<div class="m-cl"></div>'; this.shut = {}; const L = this.firstChild;
    L.onclick = e => { const g = e.target.closest('[data-g]'), r = e.target.closest('[data-i]'); if (g) { this.shut[g.dataset.g] = !this.shut[g.dataset.g]; this.update(); } else if (r) { this.put('selected', +r.dataset.i, 'change'); } };
    L.ondblclick = e => { const r = e.target.closest('[data-i]'); if (r) this.emit('open', this.contacts[r.dataset.i]); }; L.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.i) { e.preventDefault(); this.emit('open', this.contacts[e.target.dataset.i]); } }); rove(L, 'button', true);
  }
  update() { const a = document.activeElement, back = this.contains(a) && (a.dataset.i ? `[data-i="${a.dataset.i}"]` : `[data-g=${a.dataset.g}]`), row = (c, i) => `<button type="button" class="m-ct" data-i="${i}" ${i === this.selected ? 'aria-current="true"' : ''}>${buddySVG({ ...c, size: 38, still: true, label: STATUS[c.status] })}<span><b>${esc(c.name)}</b><small>${c.playing ? icon('note') + esc(c.playing) : esc(c.message || STATUS[c.status])}</small></span>${gem(c.status)}</button>`;
    this.firstChild.innerHTML = [['on', 'En ligne', c => c.status !== 'off'], ['off', 'Hors ligne', c => c.status === 'off']].map(([k, l, f]) => { const x = this.contacts.map((c, i) => [c, i]).filter(([c]) => f(c)); return `<button type="button" class="m-gr" data-g="${k}" aria-expanded="${!this.shut[k]}">${icon('chevron')}<b>${l}</b><span>${x.length}</span></button>${this.shut[k] ? '' : x.map(a => row(...a)).join('')}`; }).join(''); if (back) this.$(back)?.focus({ preventScroll: true }); }
  /** Change l'état d'un contact et fait clignoter sa ligne. */
  setStatus(i, s) { this.contacts[i].status = s; this.update(); const r = this.$(`[data-i="${i}"]`); if (r && !rm.matches) r.animate([{ background: 'var(--hover)', transform: 'scale(1.03)' }, { background: 'transparent', transform: 'none' }], { duration: 900 }); }
});
def('SignIn', class extends Base {
  static p = { label: 'Entre dans le studio', name: 'Lou', status: 'on', color: 1, gear: 'headphones', busy: false };
  build() {
    this.innerHTML = `<form class="m-si glass"><fru-display-picture size="148" badge="false" status="${esc(this.status)}" color="${this.color}" gear="${esc(this.gear)}"></fru-display-picture><h2>${esc(this.label)}</h2><label class="well"><span>Ton nom</span><input type="text" maxlength="40" autocomplete="off" value="${esc(this.name)}"></label><div class="m-sr"><button type="button" class="btn btn-quiet sm m-ps" aria-haspopup="menu"></button><div class="m-sw" role="group" aria-label="Couleur du perso">${range(8).map(i => `<button type="button" data-c="${i}" aria-label="Couleur ${i + 1}" style="--c:${trk(i)}"></button>`).join('')}</div></div><button type="submit" class="btn candy accent md"><span></span></button></form>`;
    const f = this.firstChild, d = this.d = this.$('fru-display-picture'); this.$('.m-ps').onclick = e => statusMenu(e.currentTarget, this.status, s => { this.put('status', s); d.status = s; }); this.$('.m-sw').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { this.put('color', +b.dataset.c); d.color = this.color; } };
    this.$('input').oninput = e => { e.stopPropagation(); this._v.name = e.target.value; }; f.onsubmit = e => { e.preventDefault(); if (!this.name.trim()) { G.nudge(this.$('label')); this.$('input').focus(); return; } this.busy = true; this.emit('connect', { name: this.name.trim(), status: this.status, color: this.color }); };
  }
  update() { this.$('.m-ps').innerHTML = `${gem(this.status)}<span>${STATUS[this.status]}</span>${icon('chevron')}`; this.$$('[data-c]').forEach((b, i) => b.setAttribute('aria-pressed', i === this.color)); const b = this.$('[type=submit]'); b.disabled = this.busy; b.firstChild.textContent = this.busy ? 'Connexion…' : 'Se connecter'; this.firstChild.classList.toggle('busy', this.busy); this.d.mood = this.busy ? 'dance' : 'idle'; }
});

// ---------------------------------------------------------------- Conversation
def('Chat', class extends Base {
  static p = { contact: { name: 'Ari Noé', status: 'on', color: 3, gear: 'headphones', message: 'cherche une ligne de basse' }, me: { name: 'Lou', status: 'on', color: 1, gear: 'sprout' }, messages: [{ from: 'them', text: 'coucou :) t’as écouté le nouveau beat ?', time: '21:04' }, { from: 'me', text: 'ouiii la basse est énorme :D', time: '21:05' }, { from: 'them', text: 'je t’envoie les pistes (8)', time: '21:05' }], typing: false, height: 400 };
  build() {
    const c = this.contact; this.innerHTML = `<section class="m-ch glass" style="height:${this.height}px" aria-label="Conversation avec ${esc(c.name)}"><header>${buddySVG({ ...c, size: 34, still: true, label: ' ' })}<div><b>${esc(c.name)}</b><small>${esc(c.message || STATUS[c.status])}</small></div>${gem(c.status)}</header><div class="m-lg" role="log" tabindex="0" aria-label="Messages"></div><aside><fru-display-picture size="96"></fru-display-picture><fru-display-picture size="96"></fru-display-picture></aside><p class="m-ty" aria-live="polite"></p><form><div class="m-tl"><button type="button" class="ib btn-quiet sm" data-a="emo" aria-label="Émoticônes" aria-expanded="false">${emoSVG('sourire', 22)}</button><button type="button" class="ib btn-quiet sm" data-a="wink" aria-label="Clin d’œil animé">${buddySVG({ color: 0, size: 24, still: true, label: ' ' })}</button><button type="button" class="ib btn-quiet sm" data-a="nudge" aria-label="Envoyer un wizz">${icon('bell')}</button></div><input type="text" aria-label="Ton message" placeholder="Écris un message" autocomplete="off" maxlength="500"><button type="submit" class="btn candy accent md">Envoyer</button><div class="m-ec" hidden>${pickHTML()}</div></form><fru-wink></fru-wink></section>`;
    const F = this.$$('fru-display-picture'); [c, this.me].forEach((p, i) => { for (const k of ['name', 'status', 'color', 'gear', 'picture', 'src', 'frame']) if (p[k] != null) F[i][k] = p[k]; });
    const inp = this.$('input'), box = this.$('.m-ec'), eb = this.$('[data-a=emo]'), show = v => { box.hidden = !v; eb.setAttribute('aria-expanded', v); }; let until = 0;
    inp.oninput = e => e.stopPropagation(); this.addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { show(false); eb.focus(); } }); box.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const v = inp.value; inp.value = v + (v && !v.endsWith(' ') ? ' ' : '') + b.dataset.c + ' '; show(false); inp.focus(); };
    this.$('.m-tl').onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'emo') show(box.hidden); else if (a === 'wink') G.menu([['Bisous', 'bisous', 'heart'], ['Concert', 'concert', 'headphones'], ['Fête', 'fete', 'star']].map(([label, k, ic]) => ({ label, icon: I[ic] ? ic : 'note', run: () => { this.wink(k, 'me'); this.emit('wink', { kind: k }); } })), e.target.closest('button'), true); else if (a === 'nudge') { const t = performance.now(); if (t < until) return; until = t + 1200; this.nudge('me'); this.emit('nudge', {}); } };
    this.$('form').onsubmit = e => { e.preventDefault(); const text = inp.value.trim(); if (!text) return; inp.value = ''; show(false); this.push({ from: 'me', text }); this.emit('send', { text }); };
  }
  line(m, p) { const who = m.from === 'me' ? this.me : this.contact; if (m.sys) return `<p class="m-sy">${icon(m.icon || 'bell')}${esc(m.text)}</p>`; return `${p && p.from === m.from && !p.sys ? '' : `<p class="m-wh m-${m.from}"><b>${esc(who.name)}</b> dit :<time>${esc(m.time || '')}</time></p>`}<p class="m-tx">${G.emoticons(m.text)}</p>`; }
  update() { const L = this.$('.m-lg'); L.innerHTML = this.messages.map((m, i) => this.line(m, this.messages[i - 1])).join(''); L.scrollTop = 1e6; this.$('.m-ty').innerHTML = this.typing ? `<i></i><i></i><i></i>${esc(this.contact.name)} écrit un message` : ''; }
  /** Ajoute un message : { from: 'me' | 'them', text, time }. */
  push(m) { m.time ??= new Date().toTimeString().slice(0, 5); this.messages = [...this.messages, m]; if (m.from === 'them') { this.typing = false; chime([84, 79], 70); } const l = this.$('.m-lg').lastElementChild; if (l && !rm.matches) l.animate([{ opacity: 0, transform: 'translateY(10px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3,1.4,.5,1)' }); }
  nudge(from = 'them') { this.push({ sys: 1, from, text: from === 'me' ? 'Tu as envoyé un wizz.' : `${this.contact.name} t’envoie un wizz !` }); G.nudge(this.firstChild); }
  wink(kind = 'concert', from = 'them') { this.push({ sys: 1, from, icon: 'star', text: `${from === 'me' ? 'Tu as' : this.contact.name + ' a'} envoyé un clin d’œil.` }); return this.$('fru-wink').play(kind); }
});

// ================================================================ Changement de style
G.styles = [['aero', 'Aero'], ['aurora', 'Aurora'], ['noir', 'Aero Noir'], ['eco', 'Eco'], ['aqua', 'Aqua'], ['metro', 'Metro'], ['zen', 'Technozen']];
def('StylePicker', class extends Base {
  static p = { value: '', label: 'Style' };
  build() {
    this.innerHTML = `<div class="stp" role="radiogroup" aria-label="${esc(this.label)}">${G.styles.map(([id, n]) => `<button type="button" role="radio" class="stp-${id}" data-id="${id}"><i></i><span>${n}</span></button>`).join('')}</div>`;
    if (!this.value) this._v.value = document.documentElement.dataset.theme || 'aero';
    this.onclick = e => { const b = e.target.closest('button'); if (!b) return; const go = () => { document.documentElement.dataset.theme = b.dataset.id; this.put('value', b.dataset.id, 'change'); }; if (document.startViewTransition && !rm.matches) { const v = document.startViewTransition(go); v.ready.catch(() => {}); v.finished.catch(() => {}); } else go(); };
    rove(this, 'button');
  }
  update() { this.$$('button').forEach(b => { const on = b.dataset.id === this.value; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }); }
});

})();
