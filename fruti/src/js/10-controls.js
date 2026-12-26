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
  build() { this.innerHTML = `<div class="sel"><span class="sel-l">${esc(this.label)}</span><button type="button" class="btn-glass" aria-haspopup="menu">${this.icon ? icon(this.icon) : ''}<span></span>${icon('chevron', 'cv-i')}</button></div>`; const b = this.$('button'); b.onclick = e => { b.setAttribute('aria-expanded', true); G.menu(this.options.map((o, i) => ({ label: o, checked: i === this.value, run: () => this.put('value', i, 'change') })), b, e.detail === 0).then(() => b.setAttribute('aria-expanded', false)); }; b.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); this.put('value', clamp(this.value + d, 0, this.options.length - 1), 'change'); } }; }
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
  static p = { playing: false, recording: false, loop: true, click: false, bpm: 124, beats: 44 };
  build() {
    const b = (n, i, l) => `<button type="button" data-a="${n}" aria-label="${l}" title="${l}">${icon(i)}</button>`;
    this.innerHTML = `<div class="tp glass"><div class="tp-g">${b('start', 'start', 'Retour au début')}${b('back', 'rewind', 'Reculer d’une mesure')}</div><fru-play-orb size="62"></fru-play-orb><div class="tp-g r">${b('fwd', 'forward', 'Avancer d’une mesure')}${b('stop', 'stop', 'Arrêter')}</div><fru-record-button size="42"></fru-record-button><fru-lcd></fru-lcd><div class="tp-g r x">${b('loop', 'loop', 'Boucle')}${b('click', 'metronome', 'Métronome')}</div></div>`;
    this.l = this.$('fru-lcd'); this.l.beats = this.beats; this.l.bpm = this.bpm; const o = this.$('fru-play-orb'), r = this.$('fru-record-button');
    this.addEventListener('change', e => { if (e.target === this) return; e.stopPropagation(); if (e.target === o) this.put('playing', o.playing, 'change'); if (e.target === r) { this.put('recording', r.state === 'on', 'change'); if (r.state === 'on') this.playing = true; } });
    this.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a, l = this.l; if (!a) return; if (a === 'start') l.beats = 0; if (a === 'back') l.beats = Math.max(0, Math.ceil(l.beats / 4 - 1) * 4); if (a === 'fwd') l.beats = Math.floor(l.beats / 4 + 1) * 4; if (a === 'stop') { this.playing = false; r.state = 'off'; this.recording = false; l.beats = 0; } if (a === 'loop' || a === 'click') this[a] = !this[a]; this.emit('action', { action: a }); };
    let last; tick(this, () => { const n = Math.floor(l0().beats); if (this.playing && this.click && n !== last) A.click(n % 4 === 0); last = n; }, false); const l0 = () => this.l;
  }
  update() { this.$('fru-play-orb').playing = this.l.playing = this.playing; this.l.bpm = this.bpm; for (const a of ['loop', 'click']) this.$(`[data-a=${a}]`).setAttribute('aria-pressed', this[a]); }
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
