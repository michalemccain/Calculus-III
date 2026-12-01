/* fig-13-1-7: Normalizing and direction angle (13.1.7 Unit Vectors). Original figure, drawn from code. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, vecmath as M } from '../../../figlib/index.js';

const W = 5.5, O = [0, 0];
TB.defineFigure('fig-13-1-7', vectorFigure({
  alt: 'The unit circle and a vector v from the origin, initially (-3, 4), with its normalized copy v/||v|| ending on the circle and an arc marking the direction angle theta, about 126.87 degrees. Readouts give ||v|| = 5 and v/||v|| = (cos theta, sin theta) = (-0.6, 0.8).',
  fallback: { src: new URL('../../static/ch13/fig-13-1-7.png', import.meta.url).href, alt: 'A vector to (-3, 4), its unit vector on the unit circle, and the direction angle.', exists: true },
  panels: [{ name: 'plane', label: 'Unit circle, vector v and its unit vector', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'v', label: 'Head of v', init: [-3, 4], panels: ['plane'], min: [-5, -5], max: [5, 5], snap: 0.5, step: 0.5, color: '--fig-vector-v', format: (p) => ({ tex: `\\vecb{v} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `v = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'checkbox', name: 'ij', label: 'Show i and j', init: false },
    { type: 'slider', name: 'L', label: 'length L', min: 0, max: 6, step: 0.1, init: 1, format: (x) => ({ tex: M.fmtTex(x, 1), text: M.fmt(x, 1) }) }
  ],
  draw(D, state) {
    const v = state.v, m = M.mag(v), u = M.unit(v), th = M.angleDeg(v);
    D.circle(O, 1, { color: 'muted', width: D.S.line });
    if (state.ij) {
      D.line(O, [v[0], 0], { color: 'curve2', dash: true, width: D.S.line }); D.line([v[0], 0], v, { color: 'curve3', dash: true, width: D.S.line });
      if (v[0]) D.text([v[0] / 2, 0], `${M.fmt(v[0])}**i**`, { color: 'curve2', dy: v[1] >= 0 ? D.S.label : -D.S.label });
      if (v[1]) D.text([v[0], v[1] / 2], `${M.fmt(v[1])}**j**`, { color: 'curve3', anchor: v[0] >= 0 ? 'start' : 'end', dx: (v[0] >= 0 ? 1 : -1) * D.S.label * 0.5 });
      D.vec(O, [1, 0], { color: 'curve2', width: D.S.line * 1.5, label: '**i**', side: -1 }); D.vec(O, [0, 1], { color: 'curve3', width: D.S.line * 1.5, label: '**j**', side: 1 });
    }
    if (!u) return;
    D.vec(O, v, { color: 'curve1', label: '**v**', side: v[0] >= 0 ? -1 : 1, at: 0.7 });
    if (state.L > 0 && Math.abs(state.L - 1) > 1e-9) D.vec(O, M.scale(state.L, u), { color: 'curve6', width: D.S.line, dash: true, label: `${M.fmt(state.L, 1)} **v**/‖**v**‖`, side: v[0] >= 0 ? 1 : -1, at: 0.8 });
    D.arc(O, Math.max(D.S.label * 2.2, D.p.unitPx * 1.6), 0, th, { color: 'ink', label: 'θ' });
    D.vec(O, u, { color: 'highlight', width: D.S.line * 2 });
    D.dot(u, { color: 'highlight' });
    D.text(u, '**v**/‖**v**‖', { color: 'highlight', dx: u[0] * D.S.label * 2.6, dy: -u[1] * D.S.label * 1.4 });
  },
  readout(state) {
    const v = state.v, m = M.mag(v);
    if (m < 1e-9) return H.row(`${H.v('v', 'curve1')} = ${H.v('0', 'ink')}: the zero vector has no direction, so it cannot be normalized.`);
    const th = M.angleDeg(v), u = M.unit(v);
    return H.row(`‖${H.v('v', 'curve1')}‖ = ${M.sqrtForm(v[0] * v[0] + v[1] * v[1]).exact ? M.fmt(m) : M.sqrtForm(v[0] * v[0] + v[1] * v[1]).text + ' ≈ ' + M.fmt(m, 3)} &nbsp; θ = ${M.fmtFixed(th, 2)}°`)
      + H.row(`${H.v('v', 'highlight')}/‖${H.v('v', 'highlight')}‖ = ⟨cos θ, sin θ⟩ = ⟨${M.fmtFixed(u[0], 3)}, ${M.fmtFixed(u[1], 3)}⟩`)
      + (state.ij ? H.row(`${H.v('v', 'curve1')} = ${M.fmt(v[0])}${H.v('i', 'curve2')} + ${M.paren(v[1])}${H.v('j', 'curve3')}`) : '');
  }
}));
