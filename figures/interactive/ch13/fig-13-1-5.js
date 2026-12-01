/* fig-13-1-5: Magnitude as a hypotenuse (13.1.5 Magnitude). Original figure, drawn from code. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, setControlEnabled, vecmath as M } from '../../../figlib/index.js';

const W = 6, O = [0, 0], TOL = 0.005, RMIN = 0.5, RMAX = 8.5;
TB.defineFigure('fig-13-1-5', vectorFigure({
  alt: 'A vector from the origin to (4, 3) with its right-triangle legs of lengths 4 and 3 and the length sqrt(4^2 + 3^2) = 5. A checkbox draws the circle of radius 5 about the origin with the other integer points on it, such as (5, 0) and (-4, 3); a radius slider (0.5 to 8.5) explores other circles.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-5.png', import.meta.url).href, alt: 'A vector to (4, 3) as the hypotenuse of a right triangle with legs 4 and 3, length 5.', exists: true },
  panels: [{ name: 'plane', label: 'Vector and its right-triangle legs', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'head', label: 'Head of v', init: [4, 3], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1, color: '--fig-vector-v', format: (p) => ({ tex: `\\vecb{v} = \\langle ${M.fmtTex(p[0])}, ${M.fmtTex(p[1])} \\rangle`, text: `v = ⟨${M.fmt(p[0])}, ${M.fmt(p[1])}⟩` }) },
    { type: 'checkbox', name: 'circle', label: 'Show circle of equal length', init: false },
    { type: 'slider', name: 'radius', label: 'radius', min: RMIN, max: RMAX, step: 0.01, init: 5, disabled: true, format: (r) => ({ tex: M.fmtTex(r), text: M.fmt(r) }) }
  ],
  model(state, I, ctx, fresh) {
    const L = M.mag(state.head);
    if (I.circleShown !== state.circle) { setControlEnabled(ctx, 'radius', state.circle); I.circleShown = state.circle; }
    // the circle follows |v| when the head moves (and on Reset); the radius slider then explores other circles
    if (fresh || !I.model || (state.changed && state.changed.has('head')) || (state.changed && state.changed.has('circle') && state.circle)) {
      I.model = { r: L, fromHead: true };
      const rs = Math.min(RMAX, Math.max(RMIN, L)); I.expectR = rs; if (Math.abs(state.radius - rs) > 1e-9) ctx.setControl('radius', rs);
    } else if (state.changed && state.changed.has('radius') && Math.abs(state.radius - I.expectR) > 1e-9) { I.model = { r: state.radius, fromHead: false }; I.expectR = state.radius; }
  },
  draw(D, state, I) {
    const h = state.head, a = h[0], b = h[1], L = M.mag(h);
    if (state.circle && I.model.r > 0) {
      const r = I.model.r, pts = I.model.fromHead ? M.latticeOnCircle(r, W) : M.latticeOnCircle(r, W, TOL);
      D.circle(O, r, { color: 'curve3', width: D.S.line });
      const samples = pts.length ? pts : [0, 1, 2, 3, 4, 5, 6, 7].map((k) => M.fromPolar(r, 22.5 + 45 * k));
      for (const p of samples) if (!M.same(p, h)) D.vec(O, p, { color: 'curve3', opacity: D.ghost(), width: D.S.thin * 1.5 });
      for (const p of pts) D.dot(p, { color: 'curve3' });
    }
    if (a !== 0) { D.line(O, [a, 0], { color: 'curve2', width: D.S.line, dash: true }); D.text([a / 2, 0], `|_a_| = ${M.fmt(Math.abs(a))}`, { color: 'curve2', dy: b >= 0 ? D.S.label : -D.S.label, size: D.S.tickLabel }); }
    if (b !== 0) { D.line([a, 0], h, { color: 'curve2', width: D.S.line, dash: true }); D.text([a, b / 2], `|_b_| = ${M.fmt(Math.abs(b))}`, { color: 'curve2', anchor: a >= 0 ? 'start' : 'end', dx: (a >= 0 ? 1 : -1) * D.S.label * 0.6, size: D.S.tickLabel }); }
    if (a !== 0 && b !== 0) D.rightAngle([a, 0], [-Math.sign(a), 0], [0, Math.sign(b)], { color: 'curve2' });
    if (L > 0) D.vec(O, h, { color: 'curve1', width: D.S.line * 1.5, label: '**v**', side: a * b >= 0 ? 1 : -1 });
  },
  readout(state, I) {
    const [a, b] = state.head, n = a * a + b * b, q = M.sqrtForm(n);
    let s = H.row(`‖${H.v('v', 'curve1')}‖ = √(${H.i('a')}² + ${H.i('b')}²) = √(${M.paren(a)}² + ${M.paren(b)}²) = √${n}${q.text !== '√' + n ? ' = ' + q.text : ''}${q.exact ? '' : ' ≈ ' + M.fmt(q.value, 3)}`);
    if (state.circle) {
      const r = I.model.r, pts = I.model.fromHead ? M.latticeOnCircle(r, W) : M.latticeOnCircle(r, W, TOL);
      const rs = I.model.fromHead ? q.text : M.fmt(r);
      s += H.row(`circle radius ${rs}: ${pts.length ? `${pts.length} integer point${pts.length > 1 ? 's' : ''} on it, e.g. ${pts.slice(0, 3).map((p) => `(${M.fmt(p[0])}, ${M.fmt(p[1])})`).join(', ')}` : 'no integer points on it'}`);
    }
    return s;
  }
}));
