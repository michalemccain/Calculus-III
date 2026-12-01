/* fig-13-1-3: Sum and difference (13.1.3 Vector Addition and Subtraction). Original figure, drawn from code. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, setControlEnabled, vecmath as M } from '../../../figlib/index.js';

const W = 6, O = [0, 0];
TB.defineFigure('fig-13-1-3', vectorFigure({
  alt: 'Vectors u and v drawn from the origin, initially to (3, 1) and (1, 2). A three-way switch shows u + v tip to tail, the parallelogram with u + v as its diagonal, or u - v drawn from the head of v to the head of u.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-3.png', import.meta.url).href, alt: 'Vectors u and v placed tip to tail, with their sum u + v from the origin.', exists: true },
  panels: [{ name: 'plane', label: 'Vectors u and v and their sum or difference', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'u', label: 'Head of u', init: [3, 1], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1, color: '--fig-vector-u', format: (p) => ({ tex: `\\vecb{u} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `u = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'locator', name: 'v', label: 'Head of v', init: [1, 2], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1, color: '--fig-vector-v', format: (p) => ({ tex: `\\vecb{v} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `v = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'setter', name: 'mode', label: 'Show', init: 'tip', options: [{ value: 'tip', label: 'Tip-to-tail' }, { value: 'para', label: 'Parallelogram' }, { value: 'diff', label: 'Difference' }] },
    { type: 'checkbox', name: 'route', label: 'Show v + u route too', init: false }
  ],
  model(state, I, ctx) { if (I.modeShown !== state.mode) { setControlEnabled(ctx, 'route', state.mode === 'tip'); I.modeShown = state.mode; } I.model = {}; },
  draw(D, state) {
    const u = state.u, v = state.v, s = M.add(u, v), d = M.sub(u, v), k = M.det(u, s) >= 0 ? 1 : -1;   // k: labels go outside the u, v triangle
    if (state.mode === 'tip') {
      if (state.route) { D.vec(v, s, { color: 'curve1', dash: true, label: '**u**', side: -k }); }
      D.vec(u, s, { color: 'curve2', label: '**v**', side: k });
      D.vec(O, s, { color: 'highlight', width: D.S.line * 1.5, label: '**u** + **v**', side: state.route ? k : -k, at: 0.6 });
    } else if (state.mode === 'para') {
      D.poly([O, u, s, v], { fill: 'region_fill', fillOpacity: D.ghost() * 0.6 });
      D.vec(u, s, { color: 'curve2', dash: true }); D.vec(v, s, { color: 'curve1', dash: true });
      D.vec(O, s, { color: 'highlight', width: D.S.line * 1.5, label: '**u** + **v**', side: -k, at: 0.5 });
    } else {
      D.vec(u, d, { color: 'curve2', dash: true, opacity: D.ghost(), label: '−**v**', side: 1, labelOpacity: 0.9 });
      D.vec(O, d, { color: 'highlight', opacity: D.ghost(), dash: true });
      D.vec(v, u, { color: 'highlight', width: D.S.line * 1.5, label: '**u** − **v**', side: -k });
    }
    D.vec(O, u, { color: 'curve1', label: '**u**', side: k });
    D.vec(O, v, { color: 'curve2', label: '**v**', side: -k });
  },
  readout(state) {
    const u = state.u, v = state.v;
    const base = `${H.v('u', 'curve1')} = ${H.comp(u)} &nbsp; ${H.v('v', 'curve2')} = ${H.comp(v)}`;
    if (state.mode === 'diff') return H.row(base) + H.row(`${H.v('u', 'highlight')} − ${H.v('v', 'highlight')} = ${H.comp(M.sub(u, v))} &nbsp; (${H.v('v', 'curve2')} + (${H.v('u', 'highlight')} − ${H.v('v', 'highlight')}) = ${H.v('u', 'curve1')})`);
    return H.row(base) + H.row(`${H.v('u', 'highlight')} + ${H.v('v', 'highlight')} = ${H.comp(M.add(u, v))}${state.mode === 'tip' && state.route ? ` = ${H.v('v', 'highlight')} + ${H.v('u', 'highlight')}` : ''}`);
  }
}));
