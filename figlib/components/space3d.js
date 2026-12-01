/* space3dFigure(cfg): a configurable R^3 scene built from core/shapes3d.js blocks (section 13.2 onward).
   cfg: { x:[a,b], y, z (bounds), aspect: 'equal' (default) | [sx,sy,sz], view?, label?/alt, fallback,
          axes: { ticks, labels, arrows, color:'axes'|'axis', octants:false|'first'|'all' } | false,
          planes: { xy, yz, xz, grid, labels, toggle:true },            // coordinate planes (translucent, --fig-plane*)
          points:  [{ p | 'drag', label, coords, drop, box, projections, color, when }],
          vectors: [{ from, to | v | 'drag', label, color:'vector_3d'|'vector_u'…, legs, dash, when }],
          spheres: [{ center, radius, fill, opacity, mesh, label, when }],
          eqPlanes:[{ normal, point } | { coef:[a,b,c,d], fill, opacity, mesh, lines, label, when }],
          toggles: [{ name, label, init }],                              // checkboxes; any item with when:'name' shows only while it is on
          drag: { name:'P', label, init:[x,y,z], plane?: { normal, point } | line?: { point, dir }, modes:true,
                  drop, box, coords, pointLabel, color },                // a 3D locator (touch, mouse, Pencil, keyboard x/y)
          readout?(state, fmt) -> html }
   Drag constraint: plane / line if given; otherwise a "Move" setter switches between the horizontal plane through the point
   (xy) and the vertical line through it (z). The value is [x, y, z], clamped to the bounds.
   Items whose p / to / from is 'drag' (or a function (state) => point) follow the locator. */
import { Scene3D } from '../core/scene3d.js';
import { Layer3D, rayPlane, rayLine } from '../core/shapes3d.js';
import { fmt, fmtTex } from '../core/grid.js';
import { getInst, setInst, dropInst, lifecycle, themeChanged, resetControl, handleReset } from './common.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function space3dFigure(cfg) {
  const X = cfg.x || [-1, 4], Y = cfg.y || [-1, 4], Z = cfg.z || [-1, 4], B = { x: X, y: Y, z: Z };
  const inside = (p) => p[0] >= X[0] - 1e-9 && p[0] <= X[1] + 1e-9 && p[1] >= Y[0] - 1e-9 && p[1] <= Y[1] + 1e-9 && p[2] >= Z[0] - 1e-9 && p[2] <= Z[1] + 1e-9;
  const D = cfg.drag || null, dn = D ? D.name || 'P' : null;
  const freeModes = D && !D.plane && !D.line && D.modes !== false;
  const planes = cfg.planes || {}, ptog = planes.toggle !== false;
  const controls = [];
  if (D) controls.push({ name: dn, type: 'locator', label: D.label || `Point ${dn}`, init: D.init.slice(), panels: ['space'], min: [X[0], Y[0]], max: [X[1], Y[1]],
    step: D.step, color: D.color,
    constrain: (p, state) => { const q = [clamp(p[0], X[0], X[1]), clamp(p[1], Y[0], Y[1]), clamp(p[2] ?? state[dn][2], Z[0], Z[1])];
      if (D.plane) { const n = D.plane.normal, d = dot(n, D.plane.point); if (Math.abs(n[2]) > 1e-9) q[2] = (d - n[0] * q[0] - n[1] * q[1]) / n[2]; if (!inside(q) || Math.abs(dot(n, q) - d) > 1e-6) return state[dn].slice(); }
      return q; },
    format: (v) => ({ tex: `${dn} = (${v.map((x) => fmtTex(x)).join(',\\ ')})`, text: `${dn} = (${v.map((x) => fmt(x)).join(', ')})` }) });
  if (freeModes) controls.push({ name: 'move', type: 'setter', label: 'Drag moves', options: [{ value: 'xy', label: 'x, y', title: 'Drag in the horizontal plane' }, { value: 'z', label: 'z', title: 'Drag up and down' }], init: 'xy' });
  if (ptog) for (const k of ['xy', 'yz', 'xz']) if (planes[k] != null) controls.push({ name: 'plane_' + k, type: 'checkbox', label: `${k}-plane`, init: !!planes[k] });
  for (const t of cfg.toggles || []) controls.push({ name: t.name, type: 'checkbox', label: t.label, init: t.init !== false, title: t.title });
  controls.push(resetControl());
  const on = (it, s) => !it.when || s[it.when] !== false;
  const pt = (v, s) => (v === 'drag' ? s[dn] : typeof v === 'function' ? v(s) : v);

  return {
    alt: cfg.alt, fallback: cfg.fallback, controls, panels: [{ name: 'space', kind: 'webgl', label: cfg.panelLabel || '3D view' }],
    init(ctx) {
      const I = setInst(ctx, { first: true, proj: {}, sig: {} });
      const req = () => ctx.requestRender();
      lifecycle(ctx, I, (I) => {
        const S3 = I.scene = new Scene3D(ctx.panels.space.el, { x: X, y: Y, z: Z, aspect: cfg.aspect || 'equal', view: cfg.view, axes: 'none', label: cfg.alt, onChange: req, avoidLabels: cfg.avoidLabels !== false }, I.T);
        I.base = new Layer3D(S3, I.T, 'base'); I.objs = new Layer3D(S3, I.T, 'objs'); I.live = new Layer3D(S3, I.T, 'live'); I.sig = {};
        if (D) I.proj.space = {
          project: (p) => S3.project(p.length > 2 ? p : [p[0], p[1], I.cur ? I.cur[2] : 0]),
          unproject: (px, py) => {
            const r = S3.ray(px, py), c = I.cur || D.init; let q;
            if (D.plane) q = rayPlane(r, D.plane.normal, dot(D.plane.normal, D.plane.point));
            else if (D.line) q = rayLine(r, D.line.point, D.line.dir);
            else q = I.mode === 'z' ? rayLine(r, [c[0], c[1], 0], [0, 0, 1]) : rayPlane(r, [0, 0, 1], c[2]);
            return q && q.every(isFinite) ? q : null;
          }
        };
        return { space: S3 };
      });
    },
    render(state, ctx) {
      const I = getInst(ctx); if (!I) return; if (themeChanged(state)) I.retheme();
      handleReset(state, I.scene);
      if (D) { I.cur = state[dn] || D.init; I.mode = state.move || 'xy'; I.scene.avoid = [{ p: I.cur, r: Math.max(I.T.S.point, 12) + 6 }]; }   // labels keep off the drag handle
      const pv = (k) => (state['plane_' + k] != null ? state['plane_' + k] : planes[k]);
      const tog = (cfg.toggles || []).map((t) => state[t.name]);
      // base: axes + coordinate planes (rebuilt only when their toggles change)
      const sb = JSON.stringify([pv('xy'), pv('yz'), pv('xz'), tog]);
      if (I.sig.base !== sb) {
        I.sig.base = sb; const L = I.base; L.clear();
        if (cfg.axes !== false) L.axes(Object.assign({}, cfg.axes || {}, { octants: (cfg.axes || {}).octants && on(cfg.axes, state) ? cfg.axes.octants : false }));
        L.coordPlanes({ xy: pv('xy'), yz: pv('yz'), xz: pv('xz'), grid: planes.grid, labels: planes.labels }); L.commit();
      }
      // objects from equations (static geometry)
      const so = JSON.stringify(tog);
      if (I.sig.objs !== so) {
        I.sig.objs = so; const L = I.objs; L.clear();
        for (const s of cfg.spheres || []) if (on(s, state)) L.sphere(s);
        for (const p of cfg.eqPlanes || []) if (on(p, state)) L.plane(p);
        L.commit();
      }
      // live items: points / vectors (follow the locator)
      const sl = JSON.stringify([D ? I.cur : 0, tog]);
      if (I.sig.live !== sl) {
        I.sig.live = sl; const L = I.live; L.clear();
        if (D) L.point({ p: I.cur, label: D.pointLabel ?? dn, coords: D.coords, drop: D.drop, box: D.box && (D.boxToggle ? state[D.boxToggle] !== false : true), marker: false });
        for (const p of cfg.points || []) if (on(p, state)) L.point(Object.assign({}, p, { p: pt(p.p, state) }));
        for (const v of cfg.vectors || []) if (on(v, state)) L.vector(Object.assign({}, v, { from: v.from && pt(v.from, state), to: v.to && pt(v.to, state) }));
        L.commit();
      }
      // frame the visible objects once (axes inside the box + planes + spheres + the starting point/vectors; axis tips and names
      // only need to stay visible), unless cfg.fit === false
      if (cfg.fit !== false && !I.scene._fitPts) I.scene.fitTo([...I.base.ext, ...I.objs.ext, ...I.live.ext], { fill: cfg.fit || 0.9, soft: [...I.base.soft, ...I.objs.soft, ...I.live.soft] });
      I.scene.setReadout(cfg.readout ? cfg.readout(state, fmt) : '');
      I.scene.render(); I.first = false;
    },
    dispose(ctx) { const I = getInst(ctx); if (!I) return; I.scene && I.scene.dispose(); dropInst(ctx); }
  };
}
