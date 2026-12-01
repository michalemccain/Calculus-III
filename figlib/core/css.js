/* Panel-internal CSS (labels, readouts, small dots). Every visual value is a var(--fig-*) token from the site's
   theme.css; tokens theme.css lacks fall back by NAME to tokens it has (same chains as ALIASES in theme.js).
   No literal colours or sizes. Layout/controls belong to the controls library. */
import { ALIASES } from '../theme.js';
let done = false;
const COLOR_KEYS = ['vector-3d', 'vector-u', 'vector-v', 'vector-w', 'vector-result', 'normal', 'curl', 'field', 'tangent', 'position', 'point', 'highlight',
  'curve1', 'curve2', 'curve3', 'curve4', 'curve5', 'curve6'];
const tok = (name) => { const chain = [name, ...(ALIASES[name] || [])]; return chain.reduceRight((acc, n) => (acc ? `var(${n}, ${acc})` : `var(${n})`), ''); };
export function ensureCSS() {
  if (done || typeof document === 'undefined') return; done = true;
  const st = document.createElement('style'); st.id = 'figlib-css';
  const bg = tok('--fig-bg'), ink = tok('--fig-ink'), muted = tok('--fig-muted');
  const halo = `0 0 .2em ${bg},0 0 .2em ${bg},0 0 .1em ${bg}`, halo2 = `0 0 .12em ${bg},0 0 .12em ${bg},0 0 .25em ${bg},0 0 .25em ${bg},0 0 .35em ${bg}`;   // halo2: stronger, for vector/point names over surfaces
  st.textContent = `
.fl-panel{position:relative;overflow:hidden;background:${bg};}
.fl-canvas,.fl-svg{display:block;position:absolute;inset:0;width:100%;height:100%;touch-action:none;-webkit-user-select:none;user-select:none;outline:none;}
.fl-canvas{cursor:grab;} .fl-canvas:active{cursor:grabbing;}
.fl-canvas:focus-visible,.fl-svg:focus-visible{box-shadow:inset 0 0 0 var(--focus-outline-width, calc(${tok('--fig-axes-width')} * 3)) var(--ctrl-focus-color, ${tok('--fig-highlight')});}   /* site focus tokens; inset so overflow:hidden cannot clip it */
.fl-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;}
.fl-label{position:absolute;left:0;top:0;white-space:nowrap;line-height:1;font-family:${tok('--fig-font-family')};font-size:${tok('--fig-tick-label-size')};color:${muted};text-shadow:${halo};will-change:transform;}
.fl-label.math{font-family:${tok('--fig-font-math')};font-style:italic;font-size:${tok('--fig-label-size')};color:${ink};}
.fl-label.axis-x{color:${tok('--fig-axis-x')};} .fl-label.axis-y{color:${tok('--fig-axis-y')};} .fl-label.axis-z{color:${tok('--fig-axis-z')};}
.fl-dot{position:absolute;left:0;top:0;width:${tok('--fig-point-size')};height:${tok('--fig-point-size')};border-radius:50%;background:${tok('--fig-point')};box-sizing:border-box;border:${tok('--fig-line-width-thin')} solid ${bg};}
.fl-dot.ghost{opacity:${tok('--fig-wireframe-opacity')};}
.fl-readout{position:absolute;left:0;top:0;max-width:100%;box-sizing:border-box;padding:.3em .6em;background:${bg};
  font-family:${tok('--fig-font-family')};font-size:${tok('--fig-label-size')};line-height:1.35;pointer-events:none;color:${ink};}
.fl-readout:empty{display:none;}
.fl-readout{padding-right:calc(.6em + var(--fl-readout-reserve, 0px));}   /* reserve: measured library toggle footprint (scene3d) */
.fl-readout .fl-ro-seg{display:inline-block;max-width:100%;}   /* wraps between segments first, inside one only if it must */
.fl-readout .fl-ro-sep{white-space:nowrap;}
.fl-readout .fl-ro-seg + .fl-ro-seg{margin-left:.35em;}
.fl-readout i,.fl-math{font-family:${tok('--fig-font-math')};font-style:italic;}
.fl-readout b{font-weight:bold;font-style:normal;}
.fl-label.fl-octant{font-size:${tok('--fig-tick-label-size')};}
.fl-label.fl-vec{font-family:${tok('--fig-font-math')};font-size:${tok('--fig-label-size')};color:${ink};text-shadow:${halo2};}
.fl-label.fl-pt{text-shadow:${halo2};}
@media (max-width: 480px){.fl-label.fl-neg{display:none;}}   /* phones: negative tick labels crowd the origin */
.fl-label.fl-vec b{font-weight:${tok('--fig-vector-font-weight')};}
${COLOR_KEYS.map((k) => `.fl-label.fl-c-${k}{color:${tok('--fig-' + k.replace(/^curve(\d)$/, 'curve-$1'))};}`).join('\n')}
`;
  document.head.appendChild(st);
}
