/* setter: pick one of a few values.  (alias: 'choice')
   { type:'setter', name, label, init, options:[{value,label,title?}] | [values], appearance:'bar'|'radio' (default 'bar') }
   Bar: a radiogroup of toggle buttons with a roving tab stop. Keys: ←/→/↑/↓ move and select, Home/End, Space/Enter.
   Radio: native radio buttons (the whole label is the tap target). */
import { TB, h, same } from './_core.js';
import { normOptions } from './popup.js';

TB.registerControl('setter', {
  create(el, o, api) {
    this.options = normOptions(o.options);
    this.mode = o.appearance === 'radio' ? 'radio' : 'bar';
    const labId = api.uid('lab');
    el.classList.add(`tb-ctrl--setter-${this.mode}`);
    el.append(h('div', { class: 'tb-ctrl__label', id: labId, text: o.label }));
    const group = h('div', { class: `tb-setter tb-setter--${this.mode}`, role: 'radiogroup', 'aria-labelledby': labId });
    el.append(group);
    this.v = o.init !== undefined ? o.init : this.options[0] && this.options[0].value;
    const choose = (i, focus) => {
      const op = this.options[i]; if (!op) return;
      if (focus && this.items[i].btn) this.items[i].btn.focus();
      if (same(op.value, this.v)) return;
      this.v = op.value; this.sync(); api.emit(op.value);
    };
    if (this.mode === 'bar') {
      this.items = this.options.map((op, i) => {
        const btn = h('button', { type: 'button', role: 'radio', class: 'tb-setter__btn tb-target', title: op.title || null, text: op.label ?? String(op.value) });
        btn.addEventListener('click', () => choose(i));
        btn.addEventListener('keydown', (e) => {
          const n = this.options.length;
          const j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key];
          if (j === undefined) return;
          e.preventDefault(); choose((j + n) % n, true);
        });
        group.append(btn); return { btn };
      });
    } else {
      const nm = api.uid('radio');
      this.items = this.options.map((op, i) => {
        const input = h('input', { type: 'radio', name: nm, class: 'tb-radio__input', value: String(i) });
        input.addEventListener('change', () => { if (input.checked) choose(i); });
        group.append(h('label', { class: 'tb-radio tb-target', title: op.title || null }, input, h('span', { text: op.label ?? String(op.value) })));
        return { input };
      });
    }
    this.sync();
  },
  sync() {
    const k = this.options.findIndex((op) => same(op.value, this.v));
    this.items.forEach((it, i) => {
      if (it.btn) { it.btn.setAttribute('aria-checked', String(i === k)); it.btn.tabIndex = i === k || (k < 0 && i === 0) ? 0 : -1; }
      else it.input.checked = i === k;
    });
  },
  get() { return this.v; },
  set(v) { this.v = v; this.sync(); }
});
