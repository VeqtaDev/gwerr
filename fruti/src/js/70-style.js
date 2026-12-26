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
