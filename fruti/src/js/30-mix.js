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
