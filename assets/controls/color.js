/* color: a themed native color picker plus a hex readout.
   { type:'color', name, label, init:'#rrggbb' | '--fig-curve-1' | 'var(--fig-curve-1)' }
   A token init is read from theme.css when the figure mounts, so no color is hard-coded in a figure. */
import { TB, h, resolveToken, cssColorToHex } from './_core.js';

TB.registerControl('color', {
  create(el, o, api) {
    const id = api.uid('color'), outId = api.uid('hex');
    this.inp = h('input', { type: 'color', id, class: 'tb-color tb-target', 'aria-describedby': outId });
    this.out = h('output', { class: 'tb-readout', id: outId, for: id });
    el.append(h('div', { class: 'tb-ctrl__row' }, this.inp, h('div', { class: 'tb-ctrl__stack' }, h('label', { class: 'tb-ctrl__label', for: id, text: o.label }), this.out)));
    this.set(cssColorToHex(resolveToken(o.init, api.host)) || cssColorToHex(getComputedStyle(api.host).color));
    this.inp.addEventListener('input', () => { this.sync(); api.emit(this.get()); });
  },
  sync() { this.out.textContent = this.inp.value.toUpperCase(); },
  get() { return this.inp.value.toLowerCase(); },
  set(v) { const hex = cssColorToHex(resolveToken(v, this.api.host)); if (hex) this.inp.value = hex; this.sync(); }
});
