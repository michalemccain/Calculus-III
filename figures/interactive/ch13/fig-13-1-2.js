/* fig-13-1-2: Scalar multiple (13.1.2 Scalar Multiplication). Original figure, drawn from code. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, vecmath as M } from '../../../figlib/index.js';

const W = 6, STEP = 0.1;
const cOf = (s) => Math.round(s.c / STEP) * STEP;        // the animator moves continuously; use the 0.1 grid so readouts are exact
TB.defineFigure('fig-13-1-2', vectorFigure({
  alt: 'A vector v from the origin, initially to (2, 1), and the multiple c times v along the same dashed line through the origin. A slider and play button change c from -3 to 3; for negative c the multiple points the opposite way, and at c = 0 it is the zero vector.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-2.png', import.meta.url).href, alt: 'A vector v and the longer multiple 1.5 v along the same line.', exists: true },
  panels: [{ name: 'plane', label: 'Vector v and the multiple c v', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'v', label: 'Head of v', init: [2, 1], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 0.5, step: 0.5,
      color: '--fig-vector-v', format: (p) => ({ tex: `\\vecb{v} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `v = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'animator', name: 'c', label: 'Scalar c', min: -3, max: 3, step: STEP, init: 1.5, loop: 'bounce', duration: 6, format: (c) => { const v = Math.round(c / STEP) * STEP; return { tex: M.fmtTex(v, 1), text: M.fmt(v, 1) }; } }
  ],
  draw(D, state) {
    const v = state.v, c = cOf(state), cv = M.scale(c, v);
    if (M.mag(v) > 1e-9) D.through([0, 0], v, { color: 'muted', dash: true });
    D.vec([0, 0], cv, { color: 'highlight', width: D.S.line * 2, label: `_${M.fmt(c, 1)}_ **v**`, side: -1, at: 0.75 });
    D.vec([0, 0], v, { color: 'curve2', label: '**v**', side: 1, at: 0.55 });
    D.dot([0, 0], { color: 'ink', size: D.S.point * 0.8 });
  },
  readout(state) {
    const v = state.v, c = cOf(state), mv = M.mag(v);
    return H.row(`${H.i('c')} = ${M.fmt(c, 1)} &nbsp; ‖${H.v('v', 'curve2')}‖ = ${M.fmt(mv)} &nbsp; ‖${H.i('c')}${H.v('v', 'highlight')}‖ = |${H.i('c')}| ‖${H.v('v', 'curve2')}‖ = ${M.fmt(Math.abs(c) * mv)}`)
      + H.row(`${H.i('c')}${H.v('v', 'highlight')} = ${H.comp(M.scale(c, v))}: <b>${M.scalarDirection(c, v)}</b>`);
  }
}));
