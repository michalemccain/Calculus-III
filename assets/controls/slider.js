/* slider: a number on a track, with a live readout and an optional editable number box.
   { type:'slider', name, label, init, min=0, max=1, step=(max-min)/100, pageStep=10*step, editable=false, format?(v, state) }
   Keys: ←/↓ −step, →/↑ +step, PageDown/PageUp ∓pageStep, Home/End min/max (Shift multiplies arrows by 10). */
import { TB, h, clamp, snap, decimals } from './_core.js';

export function stepKeys(e, v, { min, max, step, pageStep }) {
  const big = e.shiftKey ? 10 : 1;
  switch (e.key) {
    case 'ArrowRight': case 'ArrowUp': return v + step * big;
    case 'ArrowLeft': case 'ArrowDown': return v - step * big;
    case 'PageUp': return v + pageStep;
    case 'PageDown': return v - pageStep;
    case 'Home': return min;
    case 'End': return max;
    default: return null;
  }
}

TB.registerControl('slider', {
  create(el, o, api) {
    const min = +(o.min ?? 0), max = +(o.max ?? 1);
    const step = +(o.step || (max - min) / 100), pageStep = +(o.pageStep || step * 10);
    this.cfg = { min, max, step, pageStep };
    this.v = clamp(+(o.init ?? min), min, max);
    const id = api.uid('range'), outId = api.uid('out');
    this.range = h('input', { type: 'range', id, class: 'tb-range tb-target', min, max, step: o.continuous ? 'any' : step, value: this.v, 'aria-describedby': outId });
    this.out = h('output', { class: 'tb-readout', id: outId, for: id, 'aria-live': 'off' });
    const head = h('div', { class: 'tb-ctrl__head' }, h('label', { class: 'tb-ctrl__label', for: id, text: o.label }), this.out);
    el.append(head, this.range);
    const commit = (v) => { v = clamp(snap(+v, step, min), min, max); if (v === this.v) return; this.v = v; this.sync(); api.emit(v); };
    this.range.addEventListener('input', () => commit(this.range.value));
    this.range.addEventListener('keydown', (e) => { const n = stepKeys(e, this.v, this.cfg); if (n == null) return; e.preventDefault(); commit(n); });
    if (o.editable) {
      const nid = api.uid('num');
      this.num = h('input', { type: 'number', id: nid, class: 'tb-number tb-target', min, max, step: 'any', inputmode: 'decimal', value: this.v, 'aria-label': `${o.label} (exact value)` });
      this.num.addEventListener('change', () => { const v = parseFloat(this.num.value); if (isFinite(v)) commit(v); else this.sync(); });
      this.num.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.num.dispatchEvent(new Event('change')); } if (e.key === 'Escape') this.sync(); });
      el.append(h('div', { class: 'tb-ctrl__row' }, this.num));
    }
    this.api = api; this.sync();
  },
  sync() {
    const f0 = this.api.format(this.v), t = TB.utils.readoutText(f0);
    this.range.value = this.v; this.range.setAttribute('aria-valuetext', t); TB.utils.setReadout(this.out, f0);
    const f = (this.v - this.cfg.min) / ((this.cfg.max - this.cfg.min) || 1);
    this.range.style.setProperty('--tb-fill', (f * 100).toFixed(2) + '%');
    if (this.num && document.activeElement !== this.num) this.num.value = +this.v.toFixed(Math.max(4, decimals(this.cfg.step)));
  },
  refresh() { this.sync(); },
  get() { return this.v; },
  set(v) { this.v = clamp(+v, this.cfg.min, this.cfg.max); this.sync(); }
});
