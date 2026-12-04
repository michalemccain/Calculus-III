/* fig-0-0-3: LIBRARY FEATURE TEST (chapter 0 = demos; not a textbook figure). Exercises the options added for the
   ch13 figures: tapToInteract per panel ('corner' default, 'center', false), ctx.setControlEnabled, locator handle
   colors from token names, format() called only with a populated state, {tex} readouts, and the quiet fallback.
   Also defines 'fig-0-0-3-broken' (init throws) to show the fallback with a missing PNG, and
   'fig-0-0-3-fallback' (init throws) whose fallback PNG is confirmed with exists:true. */
import { TB } from '../../../assets/tb-controls.js';

const G = globalThis;
G.__fmtCalls = G.__fmtCalls || [];
const NS = 'http://www.w3.org/2000/svg';

TB.defineFigure('fig-0-0-3', {
  alt: 'Test figure: two vectors u and v drawn from the origin, with a slider for their length.',
  panels: [
    { name: 'left', kind: 'svg', label: 'left' },                               // default corner pill
    { name: 'right', kind: 'svg', label: 'right', tapToInteract: false }          // no pill
  ],
  controls: [
    // format reads a control defined LATER (len) - must never see undefined
    { type: 'slider', name: 'k', label: 'Scale k', min: 0, max: 2, step: 0.5, init: 1,
      format: (v, st) => { G.__fmtCalls.push({ name: 'k', len: st.len }); return { tex: `k = ${v},\\ \\norm{\\vecb u} = ${(st.len * v).toFixed(1)}`, text: `k = ${v}, length ${(st.len * v).toFixed(1)}` }; } },
    { type: 'checkbox', name: 'lock', label: 'Lock u', init: false },
    { type: 'locator', name: 'u', label: 'Head of u', panel: 'left', init: [1, 1], min: [-2, -2], max: [2, 2], snap: 0.5, step: 0.5, color: '--fig-vector-u',
      format: (p, st) => { G.__fmtCalls.push({ name: 'u', len: st.len }); return `u = ⟨${p[0]}, ${p[1]}⟩`; } },
    { type: 'locator', name: 'pq', label: 'P and Q', panel: 'right', init: [[-1, 0], [1, 0]], min: [-2, -2], max: [2, 2], snap: 0.5, color: ['--fig-vector-v', 'fig-vector-result'] },
    { type: 'slider', name: 'len', label: 'Length', min: 1, max: 3, step: 1, init: 2, disabled: false }
  ],
  init(ctx) {
    for (const n of ['left', 'right']) {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'demo-svg'); svg.setAttribute('aria-hidden', 'true');
      ctx.panels[n].el.appendChild(svg);
    }
    const proj = (n) => ({
      project: (p) => { const P = ctx.panels[n].el; return [(p[0] + 2) / 4 * P.clientWidth, (2 - p[1]) / 4 * P.clientHeight]; },
      unproject: (x, y) => { const P = ctx.panels[n].el; return [x / P.clientWidth * 4 - 2, 2 - y / P.clientHeight * 4]; }
    });
    const rec = () => { G.__ctxSizes = { width: ctx.width, height: ctx.height, left: [ctx.panels.left.width, ctx.panels.left.height], right: [ctx.panels.right.width, ctx.panels.right.height] }; };
    ctx.onResize(rec); rec();
    ctx.registerProjection('left', proj('left'));
    ctx.registerProjection('right', proj('right'));
  },
  render(st, ctx) {
    if (st.changed.has('lock')) ctx.setControlEnabled('u', !st.lock);
  }
});

TB.defineFigure('fig-0-0-3-broken', {
  alt: 'Test figure whose interactive version always fails; its fallback PNG does not exist.',
  fallback: { src: new URL('../../static/ch0/does-not-exist.png', import.meta.url).href, alt: 'Static fallback text for the broken test figure.' },
  panels: [{ name: 'main', kind: 'svg' }],
  controls: [],
  init() { throw new Error('fig-0-0-3-broken: intentional failure (test)'); },
  render() {}
});

TB.defineFigure('fig-0-0-3-fallback', {
  alt: 'Test figure whose interactive version always fails; its fallback PNG exists.',
  fallback: { src: new URL('../../static/ch0/fig-0-0-1.png', import.meta.url).href, alt: 'Static fallback image (chapter 0 test figure).', exists: true },
  panels: [{ name: 'main', kind: 'svg' }],
  controls: [],
  init() { throw new Error('fig-0-0-3-fallback: intentional failure (test)'); },
  render() {}
});
