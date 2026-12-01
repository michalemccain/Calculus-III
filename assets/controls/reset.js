/* reset: one button that returns every control in the figure to its init value.
   state.changed then holds the reset control's name plus every control whose value changed.
   { type:'reset', name='reset', label='Reset' } */
import { TB, h } from './_core.js';

TB.registerControl('reset', {
  valueless: true,
  create(el, o, api) {
    const b = h('button', { type: 'button', class: 'tb-button tb-button--reset tb-target', text: o.label && o.label !== o.name ? o.label : 'Reset',
      title: o.title || 'Return every control to its starting value' });
    b.addEventListener('click', () => api.resetAll());
    el.append(b);
  }
});
