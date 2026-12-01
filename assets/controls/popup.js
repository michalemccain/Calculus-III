/* popup: a menu.  { type:'popup', name, label, init, options:[{value,label}] | [values] }   Keys: native select (arrows, Home/End, typeahead). */
import { TB, h, same } from './_core.js';

export const normOptions = (opts) => (opts || []).map((o) => (o && typeof o === 'object' && 'value' in o ? o : { value: o, label: String(o) }));

TB.registerControl('popup', {
  create(el, o, api) {
    this.options = normOptions(o.options);
    const id = api.uid('sel');
    this.sel = h('select', { id, class: 'tb-select tb-target' }, this.options.map((op, i) => h('option', { value: String(i), text: op.label ?? String(op.value) })));
    el.append(h('label', { class: 'tb-ctrl__label', for: id, text: o.label }), this.sel);
    this.set(o.init !== undefined ? o.init : this.options[0] && this.options[0].value);
    this.sel.addEventListener('change', () => api.emit(this.get()));
  },
  get() { const op = this.options[+this.sel.value]; return op ? op.value : undefined; },
  set(v) { const i = this.options.findIndex((op) => same(op.value, v)); this.sel.value = String(i < 0 ? 0 : i); }
});
