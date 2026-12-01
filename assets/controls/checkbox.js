/* checkbox: on/off.  { type:'checkbox', name, label, init=false, title? }   Keys: Space. (alias: 'toggle') */
import { TB, h } from './_core.js';

TB.registerControl('checkbox', {
  create(el, o, api) {
    this.input = h('input', { type: 'checkbox', class: 'tb-check__box', checked: !!o.init });
    const lab = h('label', { class: 'tb-check tb-target', title: o.title || null }, this.input, h('span', { class: 'tb-ctrl__label', text: o.label }));
    el.append(lab);
    this.input.addEventListener('change', () => api.emit(this.input.checked));
  },
  get() { return this.input.checked; },
  set(v) { this.input.checked = !!v; }
});
