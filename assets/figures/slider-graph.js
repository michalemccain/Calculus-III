/* slider: 2D graph y = f(x) with one slider per parameter.
   Options: x, y (view ranges), and any other name as a parameter: "a: 0..3 = 1" (min..max = start), step optional
   via "a-step: 0.1". Several curves: separate them with ";" in the expression, e.g. "y = sin(x); y = a sin(b x)".
   Drawn in SVG; every color, width and font comes from ctx.theme (tokens.css -> theme.css). */
import { TB } from '../tb-controls.js';
import { compileExpr } from '../../figlib/index.js';
import { range, equation, pretty, niceStep, num } from './options.js';

const NS = 'http://www.w3.org/2000/svg';
const RESERVED = new Set(['x', 'y', 'alt', 'caption']);
const VIEWS = new WeakMap();
const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
const fmt = (v) => TB.utils.fmtNumber(v, 3);

function ticks(a, b, n = 8) {
  const raw = (b - a) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw);
  const out = []; for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(Math.abs(v) < 1e-12 ? 0 : v);
  return out;
}

export function sliderGraph(p) {
  const o = p.options || {};
  const X = range(o.x, [-5, 5]), Y = range(o.y, [-5, 5]);
  const params = Object.keys(o).filter((k) => !RESERVED.has(k) && !k.endsWith('-step')).map((name) => {
    const r = range(o[name]); if (Array.isArray(r)) return { name, range: r, init: (r[0] + r[1]) / 2 };
    return { name, range: r.range, init: r.init };
  });
  const names = params.map((q) => q.name);
  const curves = String(p.expr).split(';').map((s) => s.trim()).filter(Boolean).map((s) => {
    const { lhs, rhs } = equation(s, 'y'); return { lhs, rhs, f: compileExpr(rhs, ['x', ...names]) };
  });
  if (!curves.length) throw new Error('slider graph needs an expression like y = a sin(x)');
  const label = curves.map((c) => `${c.lhs} = ${pretty(c.rhs)}`).join('; ');

  return {
    alt: o.alt || `Interactive graph of ${label} for ${pretty(fmt(X[0]))} ≤ x ≤ ${pretty(fmt(X[1]))}` + (names.length ? `, with sliders for ${names.join(', ')}.` : '.'),
    fallback: null,
    panels: [{ name: 'graph', kind: 'svg', label: 'graph' }],
    controls: [
      ...params.map((q) => ({ type: 'slider', name: q.name, label: q.name, min: q.range[0], max: q.range[1], init: q.init,
        step: o[`${q.name}-step`] != null ? num(o[`${q.name}-step`]) : niceStep(q.range[1] - q.range[0]), format: (v) => `${q.name} = ${fmt(v)}` })),
      { type: 'reset', name: 'reset', label: 'Reset' }
    ],
    init(ctx) {
      const host = ctx.panels.graph.el;
      const svg = el('svg', { class: 'tbfig-svg', role: 'img', 'aria-label': label }, host);
      const g = {}; for (const n of ['grid', 'axes', 'ticks', 'curves', 'legend']) g[n] = el('g', {}, svg);
      const S = { svg, g, W: 1, H: 1 }; VIEWS.set(ctx, S);
      const size = () => { S.W = host.clientWidth || 1; S.H = host.clientHeight || 1; svg.setAttribute('viewBox', `0 0 ${S.W} ${S.H}`); svg.setAttribute('width', S.W); svg.setAttribute('height', S.H); };
      ctx.onResize(() => { size(); ctx.requestRender(); }); size();
    },
    render(st, ctx) {
      const S = VIEWS.get(ctx); if (!S) return;
      const T = ctx.theme, C = T.colors, Z = T.sizes, { g, W, H } = S;
      const m = { l: Z.tickLabel * 3 + 6, r: 12, t: 12, b: Z.tickLabel * 2 + 6 };
      const px = (x) => m.l + (x - X[0]) / (X[1] - X[0]) * (W - m.l - m.r);
      const py = (y) => H - m.b - (y - Y[0]) / (Y[1] - Y[0]) * (H - m.t - m.b);
      for (const k in g) g[k].replaceChildren();
      el('rect', { x: 0, y: 0, width: W, height: H, fill: C.bg }, g.grid);
      const xt = ticks(X[0], X[1]), yt = ticks(Y[0], Y[1], 6);
      for (const v of xt) el('line', { x1: px(v), y1: py(Y[0]), x2: px(v), y2: py(Y[1]), stroke: C.grid, 'stroke-width': Z.thin, opacity: T.opacity.grid }, g.grid);
      for (const v of yt) el('line', { x1: px(X[0]), y1: py(v), x2: px(X[1]), y2: py(v), stroke: C.grid, 'stroke-width': Z.thin, opacity: T.opacity.grid }, g.grid);
      const ax = Math.min(Math.max(0, Y[0]), Y[1]), ay = Math.min(Math.max(0, X[0]), X[1]);
      el('line', { x1: px(X[0]), y1: py(ax), x2: px(X[1]), y2: py(ax), stroke: C.axes, 'stroke-width': Z.axes }, g.axes);
      el('line', { x1: px(ay), y1: py(Y[0]), x2: px(ay), y2: py(Y[1]), stroke: C.axes, 'stroke-width': Z.axes }, g.axes);
      const text = (s, x, y, anchor, extra = {}) => { const t = el('text', Object.assign({ x, y, fill: C.axes, 'font-family': T.fonts.family, 'font-size': Z.tickLabel, 'text-anchor': anchor }, extra), g.ticks); t.textContent = s; };
      for (const v of xt) if (v !== 0) text(pretty(fmt(v)), px(v), Math.min(H - 4, py(ax) + Z.tickLabel + 4), 'middle');
      for (const v of yt) if (v !== 0) text(pretty(fmt(v)), Math.max(Z.tickLabel * 2.6, px(ay) - 6), py(v) + Z.tickLabel / 3, 'end');
      text('x', px(X[1]) - 4, py(ax) - 6, 'end', { 'font-style': 'italic', 'font-size': Z.label });
      text('y', px(ay) + 6, py(Y[1]) + Z.label, 'start', { 'font-style': 'italic', 'font-size': Z.label });
      const args = names.map((n) => st[n]), N = Math.max(200, Math.round(W * 1.5));
      curves.forEach((c, i) => {
        let d = '', pen = false;
        for (let k = 0; k <= N; k++) {
          const x = X[0] + (X[1] - X[0]) * k / N, y = c.f(x, ...args);
          const ok = Number.isFinite(y) && y > Y[0] - (Y[1] - Y[0]) * 2 && y < Y[1] + (Y[1] - Y[0]) * 2;
          if (!ok) { pen = false; continue; }
          d += (pen ? 'L' : 'M') + px(x).toFixed(1) + ' ' + py(y).toFixed(1); pen = true;
        }
        el('path', { d, fill: 'none', stroke: T.curves[i % T.curves.length], 'stroke-width': Z.line, 'stroke-linejoin': 'round', 'clip-path': 'none' }, g.curves);
        const t = el('text', { x: m.l + 8, y: m.t + Z.label * (i + 1.2), fill: T.curves[i % T.curves.length], 'font-family': T.fonts.family, 'font-size': Z.label, 'font-style': 'italic' }, g.legend);
        t.textContent = `${c.lhs} = ${pretty(c.rhs)}`;
      });
    },
    dispose(ctx) { const S = VIEWS.get(ctx); if (S) { S.svg.remove(); VIEWS.delete(ctx); } }
  };
}
