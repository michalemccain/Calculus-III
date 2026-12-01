/* fig-13-1-4: Components from two points (13.1.4 Vector Components). Original figure, drawn from code. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, vecmath as M } from '../../../figlib/index.js';

const W = 6, O = [0, 0];
TB.defineFigure('fig-13-1-4', vectorFigure({
  alt: 'Points P at (-3, 2) and Q at (2, -1) with the arrow from P to Q, dashed horizontal and vertical legs labeled x2 - x1 = 5 and y2 - y1 = -3, and a faint copy of the vector from the origin ending at (5, -3). Both points can be dragged, and a button swaps them.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-4.png', import.meta.url).href, alt: 'The vector from P to Q with its horizontal and vertical legs and its copy at the origin.', exists: true },
  panels: [{ name: 'plane', label: 'Vector from P to Q and its components', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'P', label: 'Point P (tail)', init: [-3, 2], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1, color: '--fig-vector-u',
      format: (p) => ({ tex: `P = (${M.fmtTex(p[0])}, ${M.fmtTex(p[1])})`, text: `P = (${M.fmt(p[0])}, ${M.fmt(p[1])})` }) },
    { type: 'locator', name: 'Q', label: 'Point Q (head)', init: [2, -1], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1, color: '--fig-vector-v',
      format: (p) => ({ tex: `Q = (${M.fmtTex(p[0])}, ${M.fmtTex(p[1])})`, text: `Q = (${M.fmt(p[0])}, ${M.fmt(p[1])})` }) },
    { type: 'checkbox', name: 'std', label: 'Show standard-position copy', init: true },
    { type: 'button', name: 'swap', label: 'Swap P and Q' }
  ],
  model(state, I, ctx) {
    if (state.changed && state.changed.has('swap')) { const P = state.P, Q = state.Q; ctx.setControl('P', Q); ctx.setControl('Q', P); I.model = { P: Q, Q: P }; }
    else I.model = { P: state.P, Q: state.Q };
  },
  draw(D, state, I) {
    const { P, Q } = I.model, v = M.sub(Q, P), C = [Q[0], P[1]];
    if (state.std && M.mag(v) > 0) {
      D.vec(O, v, { color: 'curve1', opacity: D.ghost() });
      D.dot(v, { color: 'curve1' }); D.text(v, `(${M.fmt(v[0])}, ${M.fmt(v[1])})`, { color: 'curve1', dy: v[1] >= 0 ? -D.S.label : D.S.label, size: D.S.tickLabel });
    }
    if (v[0] !== 0) { D.line(P, C, { color: 'curve2', dash: true, width: D.S.line });
      D.text([(P[0] + Q[0]) / 2, P[1]], `x~2 − x~1 = ${M.fmt(v[0])}`, { color: 'curve2', dy: v[1] > 0 ? D.S.label : -D.S.label, size: D.S.tickLabel }); }
    if (v[1] !== 0) { D.line(C, Q, { color: 'curve3', dash: true, width: D.S.line });
      D.text([Q[0], (P[1] + Q[1]) / 2], `y~2 − y~1 = ${M.fmt(v[1])}`, { color: 'curve3', anchor: v[0] >= 0 ? 'start' : 'end', dx: (v[0] >= 0 ? 1 : -1) * D.S.label * 0.6, size: D.S.tickLabel }); }
    D.vec(P, Q, { color: 'curve1', width: D.S.line * 1.5, label: '^^PQ^^', side: v[0] * v[1] < 0 ? -1 : 1 });
    D.dot(P, { color: 'ink' }); D.dot(Q, { color: 'ink' });
    const off = (p, q) => { const d = M.unit(M.sub(p, q)) || [0, 1]; return { dx: d[0] * D.S.label * 1.1, dy: -d[1] * D.S.label * 1.1 }; };
    D.text(P, '_P_', Object.assign({ color: 'ink' }, off(P, Q))); D.text(Q, '_Q_', Object.assign({ color: 'ink' }, off(Q, P)));
  },
  readout(state, I) {
    const { P, Q } = I.model, v = M.sub(Q, P);
    return H.row(`${H.over('PQ', 'curve1')} = ⟨${H.i('x')}<sub>2</sub> − ${H.i('x')}<sub>1</sub>, ${H.i('y')}<sub>2</sub> − ${H.i('y')}<sub>1</sub>⟩`)
      + H.row(`= ⟨${M.fmt(Q[0])} − ${M.paren(P[0])}, ${M.fmt(Q[1])} − ${M.paren(P[1])}⟩ = <b>${H.comp(v)}</b>`);
  }
}));
