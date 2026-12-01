/* fig-13-1-6: Linear combination builder (13.1.6 Vector Operations in Terms of Components). Original figure, drawn from code. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, vecmath as M } from '../../../figlib/index.js';

const W = 8, R = 5, O = [0, 0];
const coef = (c) => (c === 1 ? '' : c === -1 ? '−' : M.fmt(c));
TB.defineFigure('fig-13-1-6', vectorFigure({
  alt: 'Vectors u and v from the origin, initially (2, -1) and (1, 2). Sliders a and b build a u + b v tip to tail: a u from the origin, then b v from its head, and the resulting arrow, here (5, 0). A checkbox draws the skewed grid of points m u + n v.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-6.png', import.meta.url).href, alt: 'The combination 2u + v built tip to tail from u and v.', exists: true },
  panels: [{ name: 'plane', label: 'Linear combination a u + b v', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'u', label: 'Head of u', init: [2, -1], panels: ['plane'], min: [-R, -R], max: [R, R], snap: 1, step: 1, color: '--fig-vector-u', format: (p) => ({ tex: `\\vecb{u} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `u = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'locator', name: 'v', label: 'Head of v', init: [1, 2], panels: ['plane'], min: [-R, -R], max: [R, R], snap: 1, step: 1, color: '--fig-vector-v', format: (p) => ({ tex: `\\vecb{v} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `v = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'slider', name: 'a', label: 'a', min: -3, max: 3, step: 0.5, init: 2 },
    { type: 'slider', name: 'b', label: 'b', min: -3, max: 3, step: 0.5, init: 1 },
    { type: 'checkbox', name: 'lattice', label: 'Show skewed grid', init: false }
  ],
  draw(D, state) {
    const { u, v, a, b } = state, au = M.scale(a, u), bv = M.scale(b, v), s = M.add(au, bv), k = M.det(au, s) >= 0 ? 1 : -1;
    if (state.lattice) {
      const p = D.p, rg = M.latticeRange(u, v, [p.X[0], p.X[1], p.Y[0], p.Y[1]]);
      if (rg) {
        for (let m = rg.m[0]; m <= rg.m[1]; m++) D.through(M.scale(m, u), v, { color: 'curve2', opacity: D.ghost() * 0.6 });
        for (let n = rg.n[0]; n <= rg.n[1]; n++) D.through(M.scale(n, v), u, { color: 'curve1', opacity: D.ghost() * 0.6 });
        for (let m = rg.m[0]; m <= rg.m[1]; m++) for (let n = rg.n[0]; n <= rg.n[1]; n++) { const q = M.add(M.scale(m, u), M.scale(n, v)); if (Math.abs(q[0]) <= W + 1 && Math.abs(q[1]) <= W + 1) D.dot(q, { color: 'muted', size: D.S.point * 0.6 }); }
      }
    }
    D.vec(O, u, { color: 'curve1', opacity: D.ghost(), label: '**u**', side: -1 });
    D.vec(O, v, { color: 'curve2', opacity: D.ghost(), label: '**v**', side: 1 });
    D.vec(O, au, { color: 'curve1', width: D.S.line * 1.5, label: `${coef(a)}**u**`, side: k, at: 0.6 });
    D.vec(au, s, { color: 'curve2', width: D.S.line * 1.5, label: `${coef(b)}**v**`, side: k, at: 0.5 });
    D.vec(O, s, { color: 'highlight', width: D.S.line * 1.5, label: `${coef(a)}**u** + ${coef(b)}**v**`.replace('+ −', '− '), side: -k, at: 0.5 });
    if (Number.isInteger(a) && Number.isInteger(b) && state.lattice) D.dot(s, { color: 'highlight' });
  },
  readout(state) {
    const { u, v, a, b } = state, au = M.scale(a, u), bv = M.scale(b, v), s = M.add(au, bv), A = M.fmt(a), B = M.fmt(b);
    let out = H.row(`${A}${H.v('u', 'curve1')} = ${A}${H.comp(u)} = ${H.comp(au)} &nbsp; ${B}${H.v('v', 'curve2')} = ${B}${H.comp(v)} = ${H.comp(bv)}`)
      + H.row(`${A}${H.v('u', 'highlight')} + ${B}${H.v('v', 'highlight')} = ⟨${M.fmt(au[0])} + ${M.paren(bv[0])}, ${M.fmt(au[1])} + ${M.paren(bv[1])}⟩ = <b>${H.comp(s)}</b>`);
    if (state.lattice && Math.abs(M.det(u, v)) < 1e-9) out += H.note('u and v are parallel, so their combinations fill only a line: no skewed grid.');
    return out;
  }
}));
