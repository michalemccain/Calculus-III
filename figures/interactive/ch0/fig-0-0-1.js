/* fig-0-0-1: CONTROL LIBRARY DEMO (chapter 0 = demos, section 0; not a textbook figure).
   An original figure that uses every built-in control:
     popup (curve family) · slider (frequency a) · slider with editable number (phase) · setter bar (frequency b)
     setter radio (mark) · input (scale) · slider2d (center) · animator (trace point) · locator ×2 (guide line on the
     SVG panel; a probe constrained to the x(t) graph on the canvas panel) · checkbox (grid) · color (curve color) · reset.
   Two panels (svg + canvas) exercise the panel layout. Every color, width and font comes from ctx.theme (theme.css)
   or from the color control, whose starting value is the --fig-curve-1 token. */
import { TB } from '../../../assets/tb-controls.js';

const TAU = Math.PI * 2, R = 2.2;           // data window [-R, R]²
const NS = 'http://www.w3.org/2000/svg';
const VIEWS = new WeakMap();       // per-instance drawing state, keyed by ctx
const fmt = (v, d = 2) => TB.utils.fmtNumber(v, d);

function base(family, a, k, d, s) {
  if (family === 'rose') { const r = Math.cos(TAU * a * s + d), th = TAU * k * s; return [r * Math.cos(th), r * Math.sin(th)]; }
  if (family === 'trochoid') { const th = TAU * s; return [(Math.cos(k * th) + 0.5 * Math.cos(a * th + d)) / 1.5, (Math.sin(k * th) + 0.5 * Math.sin(a * th + d)) / 1.5]; }
  const th = TAU * s; return [Math.sin(a * th + d), Math.sin(k * th)];            // lissajous
}
const point = (st, s) => { const p = base(st.family, st.a, st.k, st.phase, s); return [st.center[0] + st.scale * p[0], st.center[1] + st.scale * p[1]]; };
const INIT = { family: 'lissajous', a: 3, k: 2, phase: Math.PI / 2, scale: 1, center: [0, 0] };
const probeAt = (st, t) => [t, point(st, t)[0]];

function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

TB.defineFigure('fig-0-0-1', {
  alt: 'Left panel: a closed parametric curve (Lissajous, rose, or trochoid) drawn in a square window from −2.2 to 2.2, with a point that moves along it as the animation plays, an optional velocity arrow, and a draggable guide line through two points with the shortest segment from the moving point to that line. Right panel: graphs of x(t) and y(t) for 0 ≤ t ≤ 1, a vertical marker at the current t, and a draggable probe point that stays on the x(t) graph.',
  fallback: null,
  panels: [{ name: 'curve', kind: 'svg', label: 'curve' }, { name: 'trace', kind: 'canvas', label: 'coordinate graphs' }],
  controls: [
    { type: 'popup', name: 'family', label: 'Curve', init: INIT.family,
      options: [{ value: 'lissajous', label: 'Lissajous' }, { value: 'rose', label: 'Rose' }, { value: 'trochoid', label: 'Trochoid' }] },
    { type: 'slider', name: 'a', label: 'Frequency a', min: 1, max: 6, step: 1, init: INIT.a, format: (v) => `a = ${v}` },
    { type: 'setter', name: 'k', label: 'Frequency b', init: INIT.k, options: [1, 2, 3, 4] },
    { type: 'slider', name: 'phase', label: 'Phase δ', min: 0, max: Math.PI, step: Math.PI / 48, init: INIT.phase, editable: true,
      format: (v) => `δ = ${fmt(v / Math.PI, 3)}π` },
    { type: 'input', name: 'scale', label: 'Scale', kind: 'number', init: INIT.scale, min: 0.25, max: 2.5,
      validate: (v, st) => (Math.abs(v) * 1 + Math.max(Math.abs(st.center[0]), Math.abs(st.center[1])) > 3.2 ? 'That scale pushes the curve out of view.' : true) },
    { type: 'slider2d', name: 'center', label: 'Center', init: INIT.center, min: [-1, -1], max: [1, 1], step: 0.05,
      format: (v) => `(${fmt(v[0])}, ${fmt(v[1])})` },
    { type: 'animator', name: 't', label: 'Trace point t', min: 0, max: 1, step: 0.02, init: 0, duration: 8, loop: 'repeat',
      format: (v) => `t = ${fmt(v)}` },
    { type: 'setter', name: 'mark', label: 'Mark', appearance: 'radio', init: 'position',
      options: [{ value: 'position', label: 'Position only' }, { value: 'velocity', label: 'Velocity arrow' }] },
    { type: 'locator', name: 'guide', label: 'Guide line', panel: 'curve', init: [[-1.6, -1.4], [1.6, 1.2]], min: [-R, -R], max: [R, R], snap: 0.05 },
    { type: 'locator', name: 'probe', label: 'Probe on x(t)', panel: 'trace', init: probeAt(INIT, 0.25), min: [0, -R], max: [1, R], step: 0.01,
      constrain: (p, st) => probeAt(st, Math.min(1, Math.max(0, p[0]))), format: (v) => `x(${fmt(v[0])}) = ${fmt(v[1])}` },
    { type: 'checkbox', name: 'grid', label: 'Grid', init: true },
    { type: 'color', name: 'color', label: 'Curve color', init: '--fig-curve-1' },
    { type: 'reset', name: 'reset', label: 'Reset' }
  ],

  init(ctx) {
    const P = ctx.panels;
    const svg = svgEl('svg', { class: 'demo-svg', role: 'img', 'aria-label': 'Parametric curve' }, P.curve.el);
    const g = {};
    for (const n of ['grid', 'axes', 'labels', 'curve', 'guide', 'dist', 'vel', 'pt']) g[n] = svgEl('g', {}, svg);
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); P.trace.el.appendChild(canvas);
    const S = { svg, g, canvas, W: 1, H: 1, cw: 1, ch: 1 }; VIEWS.set(ctx, S);
    const size = () => {
      S.W = P.curve.el.clientWidth || 1; S.H = P.curve.el.clientHeight || 1;
      svg.setAttribute('viewBox', `0 0 ${S.W} ${S.H}`);
      S.cw = P.trace.el.clientWidth || 1; S.ch = P.trace.el.clientHeight || 1;
      canvas.width = Math.round(S.cw * ctx.dpr); canvas.height = Math.round(S.ch * ctx.dpr);
    };
    ctx.onResize(size); size();
    const toPx = (p) => { const s = Math.min(S.W, S.H) / (2 * R); return [S.W / 2 + p[0] * s, S.H / 2 - p[1] * s]; };
    const fromPx = (x, y) => { const s = Math.min(S.W, S.H) / (2 * R); return [(x - S.W / 2) / s, (S.H / 2 - y) / s]; };
    const pad = 28;
    const tPx = (p) => [pad + p[0] * (S.cw - 2 * pad), S.ch / 2 - p[1] * (S.ch - 2 * pad) / (2 * R)];
    const tFrom = (x, y) => [(x - pad) / (S.cw - 2 * pad), (S.ch / 2 - y) * (2 * R) / (S.ch - 2 * pad)];
    S.toPx = toPx; S.tPx = tPx;
    ctx.registerProjection('curve', { project: toPx, unproject: fromPx });
    ctx.registerProjection('trace', { project: tPx, unproject: tFrom });
  },

  render(st, ctx) {
    const S = VIEWS.get(ctx); if (!S) return;
    const T = ctx.theme, C = T.colors, Z = T.sizes;
    const { g, toPx } = S;
    // --fig-dash is on/off lengths as multiples of the line width (theme.css), never raw px.
    const dashMul = (T.style && T.style.dash && T.style.dash.length >= 2) ? T.style.dash : [3, 2];
    const dashArr = dashMul.map((d) => d * Z.line).join(' ');
    // Keep the probe on the graph when the curve itself changes.
    if (['family', 'a', 'k', 'phase', 'scale', 'center', '__theme'].some((n) => st.changed.has(n))) {
      const want = probeAt(st, st.probe[0]);
      if (Math.abs(want[1] - st.probe[1]) > 1e-9) ctx.setControl('probe', want);
    }
    const line = (parent, a, b, stroke, w, extra = {}) => svgEl('line', Object.assign({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke, 'stroke-width': w }, extra), parent);
    // grid + axes
    g.grid.replaceChildren(); g.axes.replaceChildren(); g.labels.replaceChildren();
    if (st.grid) for (let v = -2; v <= 2; v += 0.5) {
      line(g.grid, toPx([v, -R]), toPx([v, R]), C.grid, Z.thin, { opacity: T.opacity.grid });
      line(g.grid, toPx([-R, v]), toPx([R, v]), C.grid, Z.thin, { opacity: T.opacity.grid });
    }
    line(g.axes, toPx([-R, 0]), toPx([R, 0]), C.axes, Z.axes); line(g.axes, toPx([0, -R]), toPx([0, R]), C.axes, Z.axes);
    const addLabel = (txt, p, dx, dy) => { const q = toPx(p); const t = svgEl('text', { x: q[0] + dx, y: q[1] + dy, fill: C.axes, 'font-family': T.fonts.family, 'font-size': Z.label, 'font-style': 'italic' }, g.labels); t.textContent = txt; };
    addLabel('x', [R, 0], -12, -6); addLabel('y', [0, R], 6, 12);
    // curve
    const N = 720, pts = []; for (let i = 0; i <= N; i++) pts.push(toPx(point(st, i / N)));
    g.curve.replaceChildren(svgEl('path', { d: 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'), fill: 'none', stroke: st.color, 'stroke-width': Z.line, 'stroke-linejoin': 'round' }));
    // guide line through the two locator points, extended across the window
    const [A, B] = st.guide, d = [B[0] - A[0], B[1] - A[1]], L = Math.hypot(d[0], d[1]) || 1, u = [d[0] / L, d[1] / L];
    g.guide.replaceChildren(); line(g.guide, toPx([A[0] - u[0] * 9, A[1] - u[1] * 9]), toPx([A[0] + u[0] * 9, A[1] + u[1] * 9]), T.curves[1], Z.line, { 'stroke-dasharray': dashArr });
    // moving point, its closest point on the guide line, velocity
    const M = point(st, st.t), w = [M[0] - A[0], M[1] - A[1]], proj = w[0] * u[0] + w[1] * u[1], F = [A[0] + proj * u[0], A[1] + proj * u[1]];
    g.dist.replaceChildren(); line(g.dist, toPx(M), toPx(F), T.curves[2], Z.thin);
    svgEl('circle', { cx: toPx(F)[0], cy: toPx(F)[1], r: Z.point / 2, fill: T.curves[2] }, g.dist);
    g.vel.replaceChildren();
    if (st.mark === 'velocity') {
      const h = 1e-4, M2 = point(st, st.t + h), v = [(M2[0] - M[0]) / h / TAU, (M2[1] - M[1]) / h / TAU];
      const tip = [M[0] + v[0] * 0.5, M[1] + v[1] * 0.5], a = toPx(M), b = toPx(tip), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), s = Z.arrow;
      line(g.vel, a, b, C.axes, Z.line);
      svgEl('path', { d: `M${b[0]} ${b[1]}L${b[0] - s * Math.cos(ang - 0.45)} ${b[1] - s * Math.sin(ang - 0.45)}L${b[0] - s * Math.cos(ang + 0.45)} ${b[1] - s * Math.sin(ang + 0.45)}Z`, fill: C.axes }, g.vel);
    }
    g.pt.replaceChildren(svgEl('circle', { cx: toPx(M)[0], cy: toPx(M)[1], r: Z.point * 0.75, fill: C.highlight, stroke: C.bg, 'stroke-width': 1.5 }));

    // canvas panel: x(t), y(t), marker at t
    const cv = S.canvas, c2 = cv.getContext('2d'), dpr = ctx.dpr, { tPx } = S;
    c2.setTransform(dpr, 0, 0, dpr, 0, 0); c2.clearRect(0, 0, S.cw, S.ch);
    c2.fillStyle = C.bg; c2.fillRect(0, 0, S.cw, S.ch);
    c2.lineWidth = Z.thin;
    if (st.grid) { c2.strokeStyle = C.grid; c2.globalAlpha = T.opacity.grid; for (let v = -2; v <= 2; v += 1) { const a = tPx([0, v]), b = tPx([1, v]); c2.beginPath(); c2.moveTo(a[0], a[1]); c2.lineTo(b[0], b[1]); c2.stroke(); } for (let t = 0; t <= 1.0001; t += 0.25) { const a = tPx([t, -R]), b = tPx([t, R]); c2.beginPath(); c2.moveTo(a[0], a[1]); c2.lineTo(b[0], b[1]); c2.stroke(); } c2.globalAlpha = 1; }
    c2.strokeStyle = C.axes; c2.lineWidth = Z.axes; { const a = tPx([0, 0]), b = tPx([1, 0]); c2.beginPath(); c2.moveTo(a[0], a[1]); c2.lineTo(b[0], b[1]); c2.stroke(); const p = tPx([0, -R]), q = tPx([0, R]); c2.beginPath(); c2.moveTo(p[0], p[1]); c2.lineTo(q[0], q[1]); c2.stroke(); }
    const plot = (k, col) => { c2.strokeStyle = col; c2.lineWidth = Z.line; c2.beginPath(); for (let i = 0; i <= 400; i++) { const t = i / 400, q = tPx([t, point(st, t)[k]]); i ? c2.lineTo(q[0], q[1]) : c2.moveTo(q[0], q[1]); } c2.stroke(); };
    plot(0, st.color); plot(1, T.curves[2]);
    c2.strokeStyle = C.highlight; c2.lineWidth = Z.line; { const a = tPx([st.t, -R]), b = tPx([st.t, R]); c2.beginPath(); c2.moveTo(a[0], a[1]); c2.lineTo(b[0], b[1]); c2.stroke(); }
    c2.fillStyle = C.axes; c2.font = `italic ${Z.label}px ${T.fonts.family}`;
    c2.fillText('x(t)', 6, 16); c2.fillStyle = T.curves[2]; c2.fillText('y(t)', 6, S.ch - 8);
    c2.fillStyle = C.axes; c2.fillText('t', S.cw - 14, tPx([1, 0])[1] - 6);
  },

  dispose(ctx) {
    const S = VIEWS.get(ctx); if (!S) return;
    S.svg.remove(); S.canvas.width = 0; S.canvas.remove(); VIEWS.delete(ctx);
  }
});
