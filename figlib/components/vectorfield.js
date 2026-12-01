/* vectorFieldFigure(cfg): 2D (F:[P,Q], SVG) or 3D (F:[P,Q,R], WebGL) vector field.
   cfg: { F, x, y, z?, density?, normalize?:true, flowLines?:false, probe?:[x,y]|false, view?, axes?, FLabelHtml?, color?: theme colour key
         (default: 2D 'curve2', the style reference's cyan-blue for F; 3D 'vector_3d' = --fig-vector-3d, raspberry; also 'field', 'normal',
         'curl', 'tangent', 'position') | 'magnitude' (colormap by |F|), alt, fallback }
   Flow lines (streams, style brief 12.11): --fig-stream at --fig-stream-width, arrow-tipped (2D).
   Controls: probe (locator, 2D only) · flow / normalize (checkbox) · reset. All styling from theme tokens. */
import * as THREE from '../vendor/three.module.js';
import { compileExpr } from '../core/expr.js';
import { linspace, fmt, fmtTex } from '../core/grid.js';
import { Scene3D, arrowHeadGeometry } from '../core/scene3d.js';
import { Plot2D } from '../core/plot2d.js';
import { fatLines, toSegs } from '../core/fatlines.js';
import { rgbStr, cssColorToRgb as cssRgb } from '../core/theme.js';
import { getInst, setInst, dropInst, lifecycle, themeChanged, resetControl, handleReset, lin, has } from './common.js';

export function vectorFieldFigure(cfg) {
  const dim = cfg.F.length, vars = dim === 2 ? ['x', 'y'] : ['x', 'y', 'z'];
  const Fc = cfg.F.map((e) => compileExpr(e, vars)), F = (p) => Fc.map((g) => g(...p));
  const X = cfg.x || [-3, 3], Y = cfg.y || [-3, 3], Z = cfg.z || [-3, 3], R = dim === 2 ? [X, Y] : [X, Y, Z];
  const n = cfg.density || (dim === 2 ? 15 : 5);
  const lins = R.map((r) => linspace(r[0] + (r[1] - r[0]) / (2 * n), r[1] - (r[1] - r[0]) / (2 * n), n));
  const pts = []; if (dim === 2) for (const x of lins[0]) for (const y of lins[1]) pts.push([x, y]); else for (const x of lins[0]) for (const y of lins[1]) for (const z of lins[2]) pts.push([x, y, z]);
  const vecs = pts.map((p) => { const v = F(p); return { p, v, m: Math.hypot(...v) }; }).filter((s) => s.v.every(isFinite));
  const mmax = Math.max(1e-12, ...vecs.map((s) => s.m)), cell = Math.min(...R.map((r) => (r[1] - r[0]) / n));
  const end = (s, norm) => { const L = norm ? (s.m > 1e-12 ? 0.8 * cell / s.m : 0) : 0.95 * cell / mmax; return s.p.map((c, k) => c + s.v[k] * L); };
  function stream(p0, dir, steps) {
    const out = [p0.slice()], h = cell * 0.12 * dir; let p = p0.slice();
    const G = (q) => { const v = F(q), m = Math.hypot(...v); return m > 1e-12 ? v.map((c) => c / m) : null; };
    for (let k = 0; k < steps; k++) {
      const k1 = G(p); if (!k1) break; const k2 = G(p.map((c, i) => c + h / 2 * k1[i])); if (!k2) break;
      const k3 = G(p.map((c, i) => c + h / 2 * k2[i])); if (!k3) break; const k4 = G(p.map((c, i) => c + h * k3[i])); if (!k4) break;
      p = p.map((c, i) => c + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      if (!R.every((r, i) => p[i] >= r[0] - cell && p[i] <= r[1] + cell)) break; out.push(p.slice());
    }
    return out;
  }
  const through = (p, steps = 160) => stream(p, -1, steps).reverse().concat(stream(p, 1, steps).slice(1));
  const seeds = []; { const m = dim === 2 ? 7 : 3, ls = R.map((r) => linspace(r[0] + (r[1] - r[0]) / (2 * m), r[1] - (r[1] - r[0]) / (2 * m), m));
    if (dim === 2) for (const x of ls[0]) for (const y of ls[1]) seeds.push([x, y]); else for (const x of ls[0]) for (const y of ls[1]) for (const z of ls[2]) seeds.push([x, y, z]); }
  let flows = null; const getFlows = () => flows || (flows = seeds.map((p) => through(p)));
  const probe0 = dim === 2 && cfg.probe !== false ? (cfg.probe || [(X[0] + X[1]) / 2 + cell, (Y[0] + Y[1]) / 2]).slice() : null;
  const controls = [
    { name: 'flow', type: 'checkbox', label: 'Flow lines', init: !!cfg.flowLines },
    { name: 'normalize', type: 'checkbox', label: 'Equal length', init: cfg.normalize !== false, title: 'Draw all arrows the same length (color shows magnitude)' }
  ];
  if (probe0) controls.unshift({ name: 'probe', type: 'locator', label: 'Point', init: probe0, panels: ['field'], min: [X[0], Y[0]], max: [X[1], Y[1]],
    color: '--fig-point', format: (v) => ({ tex: `(x, y) = (${fmtTex(v[0])}, ${fmtTex(v[1])})`, text: `(x, y) = (${fmt(v[0])}, ${fmt(v[1])})` }) });
  controls.push(resetControl());
  const formula = cfg.FLabelHtml || `⟨${cfg.F.join(', ')}⟩`;
  return {
    alt: cfg.alt, fallback: cfg.fallback, controls, panels: [{ name: 'field', kind: dim === 2 ? 'svg' : 'webgl' }],
    init(ctx) {
      const req = () => ctx.requestRender();
      const I = setInst(ctx, { first: true, probe: probe0 });
      I.state = { normalize: cfg.normalize !== false, flow: !!cfg.flowLines };
      lifecycle(ctx, I, (I) => {
      const T = I.T, C = T.C, S = T.S, cm = T.colormap, col = cfg.color === 'magnitude' ? (s) => cm(s.m / mmax) : (() => { const c = cssRgb(C[cfg.color || (dim === 3 ? 'vector_3d' : 'curve2')] || C.curve2); return () => c; })(); I.arrows = I.heads = I.flowMesh = null;
      if (dim === 2) {
        const P = I.view = new Plot2D(ctx.panels.field.el, { x: X, y: Y, label: cfg.alt, onChange: req,
          onTap: probe0 ? (d) => ctx.setControl('probe', [Math.min(X[1], Math.max(X[0], d[0])), Math.min(Y[1], Math.max(Y[0], d[1]))]) : null }, T);
        P.layers.push((p) => {
          let s = '';
          if (I.state.flow) s += getFlows().map((fl) => { const m = fl.length >> 1;      // arrow-tipped streams: one head at mid-line
            return p.path(fl, { stroke: C.stream, width: S.stream }) + (fl.length > 6 ? p.arrow(fl[m - 5], fl[m], C.stream, S.stream, S.arrow) : ''); }).join('');
          for (const v of vecs) s += p.arrow(v.p, end(v, I.state.normalize), rgbStr(col(v)), S.thin, S.arrow);
          if (I.probe) {
            const pr = I.probe, v = F(pr), m = Math.hypot(...v);
            s += p.path(through(pr, 220), { stroke: C.highlight, width: S.line });
            if (m > 1e-12) { const L = 1.6 * cell / (I.state.normalize ? m : mmax); s += p.arrow(pr, [pr[0] + v[0] * L, pr[1] + v[1] * L], C.point, S.line, S.arrow); }
          }
          return s;
        });
      } else {
        const S3 = I.view = new Scene3D(ctx.panels.field.el, { x: X, y: Y, z: Z, aspect: cfg.aspect || 'equal', view: cfg.view, axes: cfg.axes, label: cfg.alt, onChange: req }, T);
        const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), ONE = new THREE.Vector3();
        // arrowheads: unit cones kept at --fig-arrow-size px on screen (never longer than 60% of their shaft)
        S3.beforeRender.push(() => {
          if (!I.heads) return;
          I.headData.forEach((h, i) => {
            if (!h) { M.makeScale(0, 0, 0); I.heads.setMatrixAt(i, M); return; }
            V.set(...h.tip); const k = Math.min(S.arrow * S3.worldPerPx(V), 0.6 * h.len);
            M.compose(V, h.q, ONE.set(k, k, k)); I.heads.setMatrixAt(i, M);
          });
          I.heads.instanceMatrix.needsUpdate = true;
        });
        I.buildArrows = (norm, flow) => {
          S3.remove(I.arrows); I.arrows = new THREE.Group();
          const segs = [], cols = [], heads = new THREE.InstancedMesh(arrowHeadGeometry(), new THREE.MeshBasicMaterial(), vecs.length), up = new THREE.Vector3(0, 1, 0);
          I.headData = vecs.map((v, i) => {
            const e = end(v, norm); segs.push([v.p, e]); cols.push(col(v)); heads.setColorAt(i, lin(col(v)));
            if (v.m < 1e-12) return null;
            const we = S3.world(e), wa = S3.world(v.p), d = new THREE.Vector3(we[0] - wa[0], we[1] - wa[1], we[2] - wa[2]), len = d.length();
            return { tip: we, len, q: new THREE.Quaternion().setFromUnitVectors(up, d.normalize()) };
          });
          I.arrows.add(fatLines(segs, { colors: cols, width: S.thin }));
          S3.add(I.arrows); S3.remove(I.heads); S3.scene.add(heads); I.heads = heads;
          S3.remove(I.flowMesh); I.flowMesh = null;
          if (flow) I.flowMesh = S3.add(fatLines([].concat(...getFlows().map(toSegs)), { color: C.stream, width: S.stream }));
        };
      }
      return { field: I.view };
      });
    },
    render(state, ctx) {
      const I = getInst(ctx); if (!I) return; if (themeChanged(state)) I.retheme();
      const norm = state.normalize !== false, flow = !!state.flow, rebuild = I.first || norm !== I.state.normalize || flow !== I.state.flow;
      I.state = { normalize: norm, flow }; if (probe0) I.probe = state.probe || probe0;
      handleReset(state, I.view);
      if (dim === 3 && rebuild) I.buildArrows(norm, flow);
      if (dim === 2 && I.probe) { const v = F(I.probe); I.view.setReadout(`<b>${cfg.name || 'F'}</b>(${fmt(I.probe[0])}, ${fmt(I.probe[1])}) = ⟨${fmt(v[0])}, ${fmt(v[1])}⟩`); }
      else I.view.setReadout(`<b>${cfg.name || 'F'}</b>(<i>x</i>, <i>y</i>${dim === 3 ? ', <i>z</i>' : ''}) = <span class="fl-math">${formula}</span>`);
      I.view.render(); I.first = false;
    },
    dispose(ctx) { const I = getInst(ctx); if (!I) return; I.view.dispose(); dropInst(ctx); }
  };
}
