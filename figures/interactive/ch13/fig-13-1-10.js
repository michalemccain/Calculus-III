/* fig-13-1-10: Sign hanging from two cables (13.1.10 Applications, forces). Original figure, drawn from code.
   Equilibrium: T1 = W cos(beta) / sin(alpha + beta), T2 = W cos(alpha) / sin(alpha + beta). */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, vecmath as M } from '../../../figlib/index.js';

const O = [0, 0], BEAM = 2.5, LMAX = 2.8;
const N = (x) => `${M.fmt(x, 1)} N`;
const degFmt = (x) => ({ tex: `${M.fmtTex(x)}^\\circ`, text: `${M.fmt(x)}°` });
const nFmt = (x) => ({ tex: `${M.fmtTex(x, 1)}\\,\\mathrm{N}`, text: N(x) });
TB.defineFigure('fig-13-1-10', vectorFigure({
  alt: 'Left: a sign hanging from two cables anchored to a beam, at 30 degrees on the left and 60 degrees on the right above the horizontal, with the tension forces T1 and T2 along the cables and the weight W = 200 N straight down, drawn to scale. Right: T1, T2 and W placed tip to tail close into a triangle, so their sum is zero. Readouts: T1 = 100 N and T2 = 173.2 N.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-10.png', import.meta.url).href, alt: 'A sign held by two cables, and the closed force triangle of the two tensions and the weight.', exists: true },
  panels: [
    { name: 'scene', label: 'Sign, cables and forces', x: [-6, 6], y: [-3.1, 3.1], axes: false, grid: false },
    { name: 'triangle', label: 'Force triangle (newtons)', x: [-250, 250], y: [-250, 50], grid: 50, axisLabels: ['x (N)', 'y (N)'],
      fit: (s) => { const t = M.signTensions(s.W, s.alpha, s.beta), xs = [0, t.T1v[0], 0], ys = [0, -s.W, -s.W + t.T1v[1]];
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 0.18 * Math.max(x1 - x0, y1 - y0);
        const q = (v, f) => f(v / 50) * 50; return { x: [q(x0 - pad, Math.floor), q(x1 + pad, Math.ceil)], y: [q(y0 - pad, Math.floor), q(y1 + pad, Math.ceil)] }; } }
  ],
  controls: [
    { type: 'slider', name: 'alpha', label: 'α (left cable)', min: 20, max: 80, step: 1, init: 30, format: degFmt },
    { type: 'slider', name: 'beta', label: 'β (right cable)', min: 20, max: 80, step: 1, init: 60, format: degFmt },
    { type: 'slider', name: 'W', label: 'weight W (N)', min: 50, max: 400, step: 5, init: 200, format: nFmt },
    { type: 'checkbox', name: 'comps', label: 'Show components', init: false }
  ],
  draw(D, state, I, panel) {
    const { alpha: a, beta: b, W } = state, t = M.signTensions(W, a, b);
    if (panel === 'scene') {
      const A = [-BEAM / Math.tan(a * Math.PI / 180), BEAM], B = [BEAM / Math.tan(b * Math.PI / 180), BEAM];
      D.poly([[-30, BEAM], [30, BEAM], [30, BEAM + 0.35], [-30, BEAM + 0.35]], { fill: 'muted', fillOpacity: D.ghost() * 0.6 });
      D.line([-30, BEAM], [30, BEAM], { color: 'ink', width: D.S.line });
      D.line(O, A, { color: 'ink', width: D.S.line }); D.line(O, B, { color: 'ink', width: D.S.line });
      D.poly([[-1.2, -0.45], [1.2, -0.45], [1.2, -1.45], [-1.2, -1.45]], { fill: 'region_fill', stroke: 'muted' });
      D.line(O, [0, -0.45], { color: 'ink' }); D.text([0, -0.95], 'SIGN', { color: 'muted', size: D.S.tickLabel });
      D.line([-1.6, 0], [1.6, 0], { color: 'muted', dash: true });
      const r = D.S.label * 2.6;
      D.arc(O, r, 180 - a, 180, { color: 'ink', label: 'α' }); D.arc(O, r * 1.15, 0, b, { color: 'ink', label: 'β' });
      const k = LMAX / Math.max(t.T1, t.T2, W), T1 = M.scale(k, t.T1v), T2 = M.scale(k, t.T2v), Wv = M.scale(k, t.Wv);
      if (state.comps) {
        D.line(O, [T1[0], 0], { color: 'curve1', dash: true, width: D.S.line }); D.line([T1[0], 0], T1, { color: 'curve1', dash: true, width: D.S.line });
        D.line(O, [T2[0], 0], { color: 'curve2', dash: true, width: D.S.line }); D.line([T2[0], 0], T2, { color: 'curve2', dash: true, width: D.S.line });
        D.text([T1[0] / 2, 0], `${M.fmt(-t.T1v[0], 1)}`, { color: 'curve1', dy: D.S.label, size: D.S.tickLabel });
        D.text([T2[0] / 2, 0], `${M.fmt(t.T2v[0], 1)}`, { color: 'curve2', dy: D.S.label, size: D.S.tickLabel });
      }
      D.vec(O, Wv, { color: 'curve3', width: D.S.line * 1.5, label: '**W**', side: 1, at: 0.85 });
      D.vec(O, T1, { color: 'curve1', width: D.S.line * 1.5, label: '**T**~1', side: 1, at: 0.8 });
      D.vec(O, T2, { color: 'curve2', width: D.S.line * 1.5, label: '**T**~2', side: -1, at: 0.8 });
      D.dot(O, { color: 'ink' });
    } else {     // tip to tail: W from the origin, then T1, then T2 back to the start
      const p1 = t.Wv, p2 = M.add(p1, t.T1v), p3 = M.add(p2, t.T2v);
      D.poly([O, p1, p2], { fill: 'region_fill', fillOpacity: D.ghost() * 0.5 });
      D.vec(O, p1, { color: 'curve3', width: D.S.line * 1.5, label: '**W**', side: -1 });
      D.vec(p1, p2, { color: 'curve1', width: D.S.line * 1.5, label: '**T**~1', side: -1 });
      D.vec(p2, p3, { color: 'curve2', width: D.S.line * 1.5, label: '**T**~2', side: -1 });
      D.dot(O, { color: 'ink' });
    }
  },
  readout(state, I, panel) {
    const { alpha: a, beta: b, W } = state, t = M.signTensions(W, a, b);
    if (panel === 'triangle') return H.row(`${H.v('T', 'curve1')}<sub>1</sub> + ${H.v('T', 'curve2')}<sub>2</sub> + ${H.v('W', 'curve3')} = ${H.comp(t.residual, 6)}`);
    let s = H.row(`<i class="fv-curve1">T</i><sub>1</sub> = ${H.i('W')} cos β / sin(α + β) = <b>${N(t.T1)}</b>`) + H.row(`<i class="fv-curve2">T</i><sub>2</sub> = ${H.i('W')} cos α / sin(α + β) = <b>${N(t.T2)}</b>`);
    if (state.comps) s += H.row(`horizontal: ${H.i('T')}<sub>1</sub> cos α = ${N(-t.T1v[0])} = ${H.i('T')}<sub>2</sub> cos β; vertical: ${N(t.T1v[1])} + ${N(t.T2v[1])} = ${N(W)}`);
    return s;
  }
}));
