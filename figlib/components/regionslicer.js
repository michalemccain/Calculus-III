/* regionSlicerFigure(cfg): solid E from iterated-integral bounds (outer -> inner) and a movable cross-section.
   cfg: { bounds: [["x","0","1"],["y","0","1-x"],["z","0","1-x-y"]], slices?:["x","y","z"], slice?:"x", position?:0..1,
          axesRange?:{x,y,z}, view?, resolution?, alt, fallback }
   Controls: pos (slider) · axis (setter) · solid (checkbox) · reset. All styling from theme tokens. */
import * as THREE from '../vendor/three.module.js';
import { compileExpr } from '../core/expr.js';
import { sampleGrid, levelSegments, insideCells, fmt, fmtTex } from '../core/grid.js';
import { Scene3D } from '../core/scene3d.js';
import { Plot2D } from '../core/plot2d.js';
import { fatLines } from '../core/fatlines.js';
import { getInst, setInst, dropInst, lifecycle, themeChanged, resetControl, handleReset, has } from './common.js';

const NAMES = ['x', 'y', 'z'];
export function regionSlicerFigure(cfg) {
  const B = cfg.bounds, [u, v, w] = B.map((b) => b[0]);
  const ua = compileExpr(B[0][1])(), ub = compileExpr(B[0][2])();
  const g1 = compileExpr(B[1][1], [u]), g2 = compileExpr(B[1][2], [u]), h1 = compileExpr(B[2][1], [u, v]), h2 = compileExpr(B[2][2], [u, v]);
  const toXYZ = (U, V, W) => { const o = {}; o[u] = U; o[v] = V; o[w] = W; return [o.x, o.y, o.z]; };
  const fromXYZ = (p) => { const o = { x: p[0], y: p[1], z: p[2] }; return [o[u], o[v], o[w]]; };
  const margin = (p) => { const [U, V, W] = fromXYZ(p); return Math.min(U - ua, ub - U, V - g1(U), g2(U) - V, W - h1(U, V), h2(U, V) - W); };
  const Rn = cfg.resolution || 28;
  const span = (U) => [g1(U), g2(U)], hs = (U, V) => [h1(U, V), h2(U, V)];
  const faces = [
    (s, t) => { const U = ua + (ub - ua) * s, [a, b] = span(U), V = a + (b - a) * t; return toXYZ(U, V, h1(U, V)); },
    (s, t) => { const U = ua + (ub - ua) * s, [a, b] = span(U), V = a + (b - a) * t; return toXYZ(U, V, h2(U, V)); },
    (s, r) => { const U = ua + (ub - ua) * s, V = g1(U), [a, b] = hs(U, V); return toXYZ(U, V, a + (b - a) * r); },
    (s, r) => { const U = ua + (ub - ua) * s, V = g2(U), [a, b] = hs(U, V); return toXYZ(U, V, a + (b - a) * r); },
    (t, r) => { const U = ua, [a, b] = span(U), V = a + (b - a) * t, [c, d] = hs(U, V); return toXYZ(U, V, c + (d - c) * r); },
    (t, r) => { const U = ub, [a, b] = span(U), V = a + (b - a) * t, [c, d] = hs(U, V); return toXYZ(U, V, c + (d - c) * r); }
  ];
  const bb = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]], tris = [], edges = [];
  for (const P of faces) {
    const G = []; for (let j = 0; j <= Rn; j++) { const row = []; for (let i = 0; i <= Rn; i++) { const p = P(i / Rn, j / Rn); row.push(p); p.forEach((c, k) => { bb[k][0] = Math.min(bb[k][0], c); bb[k][1] = Math.max(bb[k][1], c); }); } G.push(row); }
    let area = 0;
    for (let j = 0; j < Rn; j++) for (let i = 0; i < Rn; i++) {
      const a = G[j][i], b = G[j][i + 1], c = G[j + 1][i + 1], d = G[j + 1][i];
      const e1 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], e2 = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      const ar = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]); area += ar;
      if (ar > 1e-12) tris.push(a, b, c, a, c, d);
    }
    if (area > 1e-9) { const col = (k) => G.map((r) => r[k]); edges.push(G[0], G[Rn], col(0), col(Rn)); }
  }
  const ax = cfg.axesRange || {}, padR = (r) => [Math.min(0, r[0]), r[1] + 0.12 * (r[1] - r[0] || 1)];
  const X = ax.x || padR(bb[0]), Y = ax.y || padR(bb[1]), Z = ax.z || padR(bb[2]);
  const dirs = cfg.slices || [u], axis0 = cfg.slice || dirs[0];
  const sval = (axis, t) => { const r = bb[NAMES.indexOf(axis)]; return r[0] + (r[1] - r[0]) * t; };
  const controls = [{ name: 'pos', type: 'slider', label: 'Slice position', min: 0, max: 1, step: 0.005, init: cfg.position != null ? cfg.position : 0.5,
    format: (t, st) => { const a = st.axis || axis0, n = sval(a, t); return { tex: `${a} = ${fmtTex(n)}`, text: `${a} = ${fmt(n)}` }; } }];
  if (dirs.length > 1) controls.push({ name: 'axis', type: 'setter', label: 'Slice perpendicular to', init: axis0, options: dirs.map((d) => ({ value: d, label: `⟂ ${d}` })) });
  controls.push({ name: 'solid', type: 'checkbox', label: 'Show solid', init: true }, resetControl());
  return {
    alt: cfg.alt, fallback: cfg.fallback, controls, panels: [{ name: 'solid', kind: 'webgl' }, { name: 'section', kind: 'svg' }],
    init(ctx) {
      const req = () => ctx.requestRender(), I = setInst(ctx, { first: true });
      lifecycle(ctx, I, (I) => {
      const T = I.T, C = T.C, S = T.S, A = T.A; I.sl = null; I.sliceObj = null; I.plotAxis = null;
      const S3 = I.scene = new Scene3D(ctx.panels.solid.el, { x: X, y: Y, z: Z, aspect: cfg.aspect || 'equal', view: cfg.view, axes: cfg.axes || 'positive', tickCount: 3, label: cfg.alt, onChange: req }, T);
      const pos = new Float32Array(tris.length * 3); tris.forEach((p, i) => pos.set(p, i * 3));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
      I.solid = new THREE.Group();
      const mesh = new THREE.Mesh(g, S3.litMaterial({ color: new THREE.Color(C.region_fill), transparent: true, opacity: A.region, depthWrite: false }));
      mesh.renderOrder = 4; I.solid.add(mesh);
      const es = []; for (const e of edges) for (let k = 0; k < e.length - 1; k++) es.push([e[k], e[k + 1]]);
      const em = fatLines(es, { color: C.region_edge, width: S.thin }); em.renderOrder = 6; I.solid.add(em);
      S3.add(I.solid);
      I.plot = new Plot2D(ctx.panels.section.el, { x: [0, 1], y: [0, 1], label: 'Cross-section', onChange: req }, T);
      I.plot.layers.push((p) => I.sl ? p.multi(I.sl.cells.polys, { fill: C.slice_fill }) + p.segs(I.sl.segs, { stroke: C.slice_edge, width: S.line }) : '');
      I.compute = (axis, s) => {
        const k = NAMES.indexOf(axis), o = [0, 1, 2].filter((i) => i !== k), r1 = bb[o[0]], r2 = bb[o[1]];
        const e1 = (r1[1] - r1[0]) * 0.02 + 1e-6, e2 = (r2[1] - r2[0]) * 0.02 + 1e-6, NS = cfg.sliceResolution || 72;
        const gr = sampleGrid((a, b) => { const p = [0, 0, 0]; p[k] = s; p[o[0]] = a; p[o[1]] = b; return margin(p); }, [r1[0] - e1, r1[1] + e1], [r2[0] - e2, r2[1] + e2], NS, NS);
        const lift = (q) => { const p = [0, 0, 0]; p[k] = s; p[o[0]] = q[0]; p[o[1]] = q[1]; return p; };
        I.sl = { axis, s, k, o, cells: insideCells(gr), segs: levelSegments(gr, 0) };
        S3.remove(I.sliceObj); I.sliceObj = new THREE.Group();
        const tri = []; for (const pl of I.sl.cells.polys) for (let i = 1; i < pl.length - 1; i++) tri.push(lift(pl[0]), lift(pl[i]), lift(pl[i + 1]));
        if (tri.length) {
          const sp = new Float32Array(tri.length * 3); tri.forEach((p, i) => sp.set(p, i * 3));
          const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
          const sm = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(C.slice_fill), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }));
          sm.renderOrder = 1; I.sliceObj.add(sm);
        }
        if (I.sl.segs.length) { const b = fatLines(I.sl.segs.map((g2) => [lift(g2[0]), lift(g2[1])]), { color: C.slice_edge, width: S.line, depthBias: 0.002 }); b.renderOrder = 7; I.sliceObj.add(b); }
        S3.add(I.sliceObj);
        if (I.plotAxis !== axis) {
          const pr = (r) => { const d = r[1] - r[0] || 1; return [r[0] - 0.08 * d, r[1] + 0.08 * d]; };
          I.plot.setRange(pr(r1), pr(r2)); I.plot.o.axisLabels = [NAMES[o[0]], NAMES[o[1]]];
          I.plot.o.axisColors = [[C.axis_x, C.axis_y, C.axis_z][o[0]], [C.axis_x, C.axis_y, C.axis_z][o[1]]]; I.plotAxis = axis;
        }
      };
      return { solid: I.scene, section: I.plot };
      });
    },
    render(state, ctx) {
      const I = getInst(ctx); if (!I) return; if (themeChanged(state)) I.retheme();
      const axis = state.axis || axis0, t = state.pos != null ? state.pos : 0.5, s = sval(axis, t);
      if (I.first || !I.sl || I.sl.axis !== axis || Math.abs(I.sl.s - s) > 1e-12) I.compute(axis, s);
      handleReset(state, I.scene, I.plot);
      I.solid.visible = state.solid !== false;
      I.scene.setReadout(cfg.readout || '');
      I.plot.setReadout(`Cross-section at <i>${axis}</i> = ${fmt(s)}<br>Area <i>A</i>(<i>${axis}</i>) ≈ ${fmt(I.sl.cells.area, 3)}`);
      I.scene.render(); I.plot.render(); I.first = false;
    },
    dispose(ctx) { const I = getInst(ctx); if (!I) return; I.scene.dispose(); I.plot.dispose(); dropInst(ctx); },
    /* exposed for tests */
    _sliceArea(ctx) { const I = getInst(ctx); return I && I.sl ? I.sl.cells.area : null; }
  };
}
