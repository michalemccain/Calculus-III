/* input: a typed number or text, committed on Enter or when the field loses focus; Escape reverts.
   { type:'input', name, label, init, kind:'number'|'text' (default from init), min?, max?, step?, placeholder?,
     validate?(value, state) -> true | false | 'message' }
   Invalid entries are not applied: the field gets aria-invalid and a message. */
import { TB, h, fmtNumber } from './_core.js';

TB.registerControl('input', {
  create(el, o, api) {
    this.kind = o.kind || (typeof o.init === 'number' ? 'number' : 'text');
    this.v = o.init ?? (this.kind === 'number' ? 0 : '');
    const id = api.uid('in'), errId = api.uid('err');
    this.inp = h('input', { id, class: `tb-input tb-input--${this.kind} tb-target`, type: this.kind === 'number' ? 'text' : 'text',
      inputmode: this.kind === 'number' ? 'decimal' : null, autocomplete: 'off', spellcheck: false, placeholder: o.placeholder || null,
      'aria-describedby': errId, enterkeyhint: 'done' });
    this.err = h('p', { class: 'tb-input__error', id: errId, 'aria-live': 'polite' });
    el.append(h('label', { class: 'tb-ctrl__label', for: id, text: o.label }), this.inp, this.err);
    this.o = o; this.api = api;
    const commit = () => {
      const res = this.parse(this.inp.value);
      if (res.error) { this.inp.setAttribute('aria-invalid', 'true'); this.err.textContent = res.error; return; }
      this.inp.removeAttribute('aria-invalid'); this.err.textContent = '';
      if (res.value === this.v) { this.sync(); return; }
      this.v = res.value; this.sync(); api.emit(this.v);
    };
    this.inp.addEventListener('change', commit);
    this.inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { this.inp.removeAttribute('aria-invalid'); this.err.textContent = ''; this.sync(); }
    });
    this.sync();
  },
  parse(text) {
    const o = this.o; let v = text.trim();
    if (this.kind === 'number') {
      if (v === '') return { error: 'Enter a number.' };
      v = Number(v.replace('\u2212', '-'));
      if (!isFinite(v)) return { error: 'Enter a number.' };
      if (o.min != null && v < o.min) return { error: `Use a number of at least ${fmtNumber(o.min)}.` };
      if (o.max != null && v > o.max) return { error: `Use a number of at most ${fmtNumber(o.max)}.` };
      if (o.integer && !Number.isInteger(v)) return { error: 'Use a whole number.' };
    }
    if (typeof o.validate === 'function') {
      const r = o.validate(v, this.api.state());
      if (r === false) return { error: 'That value is not allowed.' };
      if (typeof r === 'string') return { error: r };
    }
    return { value: v };
  },
  sync() { if (document.activeElement !== this.inp || !this.inp.hasAttribute('aria-invalid')) this.inp.value = String(this.v); },
  get() { return this.v; },
  set(v) { this.v = v; this.inp.removeAttribute('aria-invalid'); this.err.textContent = ''; this.inp.value = String(v); }
});
