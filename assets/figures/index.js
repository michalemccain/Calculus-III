/* assets/figures: one-line interactive figure components.

   Content writes one line (see docs/STYLE-SETTINGS.md, "Interactive figures"):
     \interactive{surface}{z = x^2 - y^2}{x: -2..2, y: -2..2}
     \interactive[Caption]{slider}{y = a sin(b x)}{x: -2pi..2pi, y: -3..3, a: 0..3 = 1, b: 1..4 = 2}

   The build turns that into <figure data-tb-figure=ID data-tb-module=".../assets/figures/index.js"
   data-tb-component="surface" data-tb-params="{...}">. tb-controls imports this module once per page; on import it
   defines every component figure on the page with TB.defineFigure, then tb-controls mounts them lazily as they scroll
   near. All colors, line widths and fonts come from the theme tokens (assets/tokens.css -> theme.css), so changing a
   setting restyles every figure. No CDN: three.js is vendored in figlib/vendor. */
import { TB } from '../tb-controls.js';
import { surface } from './surface.js';
import { sliderGraph } from './slider-graph.js';

export const COMPONENTS = { surface, slider: sliderGraph };

export function defineAll(root = document) {
  for (const host of root.querySelectorAll('[data-tb-component]')) {
    const id = host.dataset.tbFigure, kind = host.dataset.tbComponent;
    if (!id || TB.hasFigure?.(id) || host.__tbDefined) continue;
    const make = COMPONENTS[kind];
    if (!make) { console.error(`[figures] unknown component "${kind}" on ${id}`); continue; }
    let params;
    try { params = JSON.parse(host.dataset.tbParams || '{}'); } catch (e) { console.error(`[figures] bad params on ${id}`, e); continue; }
    try { TB.defineFigure(id, make(params)); host.__tbDefined = true; }
    catch (e) { console.error(`[figures] ${id}: ${e.message}`); }
  }
}

if (typeof document !== 'undefined') defineAll(document);
