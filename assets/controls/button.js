/* button: a press puts the control's name in state.changed (no stored value).
   { type:'button', name, label, title? }  Used by figlib for view buttons (zoom, reset view). */
import { TB, h } from './_core.js';

TB.registerControl('button', {
  valueless: true,
  create(el, o, api) {
    const b = h('button', { type: 'button', class: 'tb-button tb-target', text: o.label, title: o.title || null });
    b.addEventListener('click', () => api.pulse());
    el.append(b);
  }
});
