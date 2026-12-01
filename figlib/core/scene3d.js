/* Scene3D: one WebGL panel. Data-coordinate group (z up), orbit camera (azimuth/elevation),
   pointer rotation + pinch/ctrl-wheel zoom, HTML labels, project/unproject, full dispose(). */
import * as THREE from '../vendor/three.module.js';
import { attachGestures } from './gestures.js';
import { ticks, fmt, clamp } from './grid.js';
import { fatLines, toSegs } from './fatlines.js';
import { ensureCSS } from './css.js';
import { overlayObstacles, watchOverlayChrome } from './chrome.js';

export const stats = { liveRenderers: 0, created: 0 };
/* unit arrowhead: length 1 along +y with its tip at the origin; width = length (shape only; size comes from --fig-arrow-size) */
export const arrowHeadGeometry = () => new THREE.ConeGeometry(0.5, 1, 18).translate(0, -0.5, 0);
const DEG = Math.PI / 180;

export class Scene3D {
  /* o: { x:[a,b], y:[a,b], z:[a,b], aspect:'equal'|'cube'|[sx,sy,sz], view:{azimuth,elevation,zoom},
          axes:'edges'|'floor'|'box'|'origin'|'positive'|'none' (unset: from --fig-3d-box none->'edges', edges->'floor', full->'box'),
          tickCount, axisLabels, label, onChange }
     Unset view angles come from --fig-view-azimuth / --fig-view-elevation (figlib/theme.js defaults: 37 / 17). */
  constructor(el, o, T) {
    ensureCSS(T);
    this.el = el; this.o = o; this.T = T; this.C = T.C; el.classList.add('fl-panel');
    const cv = this.canvas = document.createElement('canvas'); cv.className = 'fl-canvas'; cv.tabIndex = 0;
    cv.setAttribute('role', 'img'); if (o.label) cv.setAttribute('aria-label', o.label);
    this.labelLayer = document.createElement('div'); this.labelLayer.className = 'fl-labels';
    this.readout = document.createElement('div'); this.readout.className = 'fl-readout'; this.readout.setAttribute('aria-live', 'polite');
    el.append(cv, this.labelLayer, this.readout);
    this.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setClearAlpha(0); stats.liveRenderers++; stats.created++;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.05, 100); this.camera.up.set(0, 0, 1);
    // lighting from tokens: intensities are normalised (ambient + directional ≈ 1 is full brightness); ×π converts
    // to three.js physically based light units. Light colour is white; surface colours come from the theme.
    // --fig-light-preset 'neutral' (style brief: Lighting -> "Neutral") = white light; any other preset uses --fig-light-color if set
    const lc = T.light.color && T.light.preset !== 'neutral' ? new THREE.Color(T.light.color) : undefined;     // undefined -> white
    this.scene.add(new THREE.AmbientLight(lc, T.light.ambient * Math.PI));
    const head = new THREE.DirectionalLight(lc, T.light.directional * Math.PI); head.position.set(...T.light.direction); this.camera.add(head); this.scene.add(this.camera);
    this.sized = []; this.beforeRender = [];
    const b = this.b = { x: o.x, y: o.y, z: o.z }, r = ['x', 'y', 'z'].map((k) => b[k][1] - b[k][0]), mr = Math.max(...r);
    const box = Array.isArray(o.aspect) ? o.aspect : [1, 1, 1];
    this.scale = r.map((ri, k) => (o.aspect === 'equal' ? 2 / mr : (2 / ri) * box[k]));
    this.center = ['x', 'y', 'z'].map((k) => (b[k][0] + b[k][1]) / 2);
    this.data = new THREE.Group(); this.data.scale.set(...this.scale);
    this.data.position.set(...this.center.map((c, k) => -c * this.scale[k])); this.scene.add(this.data);
    this.radius = (o.fit || 0.98) * Math.hypot(...r.map((ri, k) => ri * this.scale[k] / 2));
    const st = T.style || {}, num = (v, d) => (Number.isFinite(v) ? v : d);
    this.home = Object.assign({ azimuth: num(st.azimuth, 35), elevation: num(st.elevation, 22), zoom: 1 }, o.view || {}); this.view = Object.assign({}, this.home);
    this.labelSets = new Map(); this.w = 300; this.h = 200; this.dpr = 1;
    this.detach = attachGestures(cv, {
      onDrag: (dx, dy) => this.rotate(dx, dy), onZoom: (f) => this.zoomBy(f), onDoubleTap: () => this.reset(),
      onKey: (dx, dy) => this.rotate(dx * 12, dy * 12)
    });
    this._unwatch = watchOverlayChrome(this.el, () => { this.reserveReadout(); this._fit = null; this.changed(); });
    this.buildAxes();
  }
  changed() { this.o.onChange && this.o.onChange(); }
  rotate(dx, dy) { this.view.azimuth -= dx * 0.45; this.view.elevation = clamp(this.view.elevation + dy * 0.45, -85, 88); this.changed(); }
  zoomBy(f) { this.view.zoom = clamp(this.view.zoom * f, 0.35, 5); this.changed(); }
  reset() { this.view = Object.assign({}, this.home); this.changed(); }
  resize(w, h, dpr) {
    if (this.readout && this.readout._h) this.reserveReadout();
    this.w = Math.max(10, w); this.h = Math.max(10, h); this.dpr = Math.min(dpr || 1, 2.5);
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(this.w, this.h, false);
  }
  updateCamera() {
    const c = this.camera, a = this.w / this.h;
    c.aspect = a; const half = c.fov * DEG / 2, hh = a < 1 ? Math.atan(Math.tan(half) * a) : half;
    const D = (this._fitPts ? this.fitPointsDistance(this.radius / Math.sin(hh)) : this.fitDistance(this.radius / Math.sin(hh))) / this.view.zoom;
    this.placeCamera(D, this.view);
  }
  placeCamera(D, v) {
    const c = this.camera, t = v.azimuth * DEG, f = v.elevation * DEG, T = this.target || [0, 0, 0], tl = Math.hypot(...T);
    c.position.set(T[0] + D * Math.cos(f) * Math.cos(t), T[1] + D * Math.cos(f) * Math.sin(t), T[2] + D * Math.sin(f));
    c.near = Math.max(0.01, D - 4 * this.radius - tl); c.far = D + 4 * this.radius + tl;
    c.lookAt(T[0], T[1], T[2]); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.data.updateMatrixWorld(true);
  }
  /* Fit the HOME view to the given DATA points (the visible objects): they fill `fill` (default 0.85) of the panel and
     are centred in it, with a label-sized margin. Rotation then pivots about that centre. Recomputed when the panel
     size changes. Opt-in; without it the box-corner fit (fitDistance) is used. */
  fitTo(pts, o = {}) {
    const ok = (p) => p && p.every(isFinite), P = (pts || []).filter(ok); if (P.length < 2) return;
    this._fitPts = P.map((p) => new THREE.Vector3(...this.world(p)));
    this._fitSoft = (o.soft || []).filter(ok).map((p) => new THREE.Vector3(...this.world(p)));
    this._fitFill = o.fill || 0.9; this._fitMargin = o.margin; this._fit = null; this.changed();   // margin: px kept free at the edges (tick/axis labels drawn outside the points)
  }
  /* Screen-space fit at the HOME view. The projected bounding box of the CORE points (objects, axes within the data box,
     tick anchors) spans `fill` (default 0.9) of the limiting dimension and is centred. SOFT points (axis tips beyond the
     box, axis-name anchors) do not drive the size; they only have to stay inside the panel less a label margin.
     The readout band at the top is excluded. Iterates distance and target together. */
  fitPointsDistance(D0) {
    const S = this.T.S, ro = Math.min(this.h * 0.3, this.readout && this.readout.textContent ? this.readout.offsetHeight || 0 : 0);
    const key = `pts:${this.w}x${this.h}:${S.label}:${ro}`;
    if (this._fit && this._fit.key === key) { this.target = this._fit.target; return this._fit.D; }
    const c = this.camera, half = c.fov * DEG / 2, ty = Math.tan(half), tx = ty * c.aspect, fill = this._fitFill;
    // usable NDC band: x in [-1, 1]; y in [-1, 1 - 2*ro/h] (below the readout)
    const yTop = 1 - 2 * ro / this.h, yMid = (yTop - 1) / 2, hy = (yTop + 1) / 2;
    const mg = this._fitMargin;     // labels drawn in px outside the fitted points (frame axes): keep that much free
    const lim = mg ? [Math.min(fill, 1 - 2 * mg / this.w), Math.min(fill * hy, hy - 2 * mg / this.h)].map((v) => Math.max(0.3, v)) : [fill, fill * hy];
    const softLim = [1 - 2 * S.label / this.w, hy - 2 * S.label * 0.8 / this.h];          // soft points: one label size from the edge
    const bb = new THREE.Box3().setFromPoints(this._fitPts), ctr = bb.getCenter(new THREE.Vector3());
    let T = [ctr.x, ctr.y, ctr.z], D = D0;
    for (let it = 0; it < 12; it++) {
      this.target = T; this.placeCamera(D, this.home);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const q of this._fitPts) { const n = q.clone().project(c); x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - yMid;
      let ext = Math.max((x1 - x0) / 2 / lim[0], (y1 - y0) / 2 / lim[1]);
      for (const q of this._fitSoft) { const n = q.clone().project(c); ext = Math.max(ext, Math.abs(n.x - cx) / softLim[0], Math.abs(n.y - yMid - cy) / softLim[1]); }
      const R = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0), U = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
      const sx = cx * D * tx, sy = cy * D * ty;      // NDC offset -> world offset at the target's depth
      T = [T[0] + R.x * sx + U.x * sy, T[1] + R.y * sx + U.y * sy, T[2] + R.z * sx + U.z * sy];
      D = Math.min(4 * D0, Math.max(0.2 * D0, D * (1 + (ext - 1) * 0.8)));      // damped: zoom and centring converge together
    }
    this.target = T; this._fit = { key, D, target: T }; return D;
  }
  /* Camera distance that frames the box's 8 corners at the HOME view, leaving a margin for tick and axis labels
     (sizes from theme tokens). Computed once per panel size so the plot does not change size while it rotates.
     Kept within 0.75x..1.3x of the rotation-safe bounding-sphere distance D0. */
  fitDistance(D0) {
    const S = this.T.S, none = this.axesMode() === 'none';
    const m = none ? 6 : S.tick + S.tickLabel * 3 + S.label * 1.5, mv = none ? 6 : S.tick + S.tickLabel + S.label;   // sides: z labels; top/bottom: x/y labels
    const key = `${this.w}x${this.h}:${m}:${mv}`; if (this._fit && this._fit.key === key) return this._fit.k * D0;
    const half = ['x', 'y', 'z'].map((k, i) => (this.b[k][1] - this.b[k][0]) * this.scale[i] / 2);
    const corners = []; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(new THREE.Vector3(sx * half[0], sy * half[1], sz * half[2]));
    const lim = [1 - 2 * m / this.w, 1 - 2 * mv / this.h].map((v) => Math.max(0.3, v));
    let k = 1;
    for (let it = 0; it < 4; it++) {
      this.placeCamera(k * D0, this.home);
      let ext = 0; for (const q of corners) { const n = q.clone().project(this.camera); ext = Math.max(ext, Math.abs(n.x) / lim[0], Math.abs(n.y) / lim[1]); }
      k = Math.min(1.3, Math.max(0.75, k * ext));
    }
    this._fit = { key, k }; return k * D0;
  }
  /* add helpers — geometry in DATA coordinates goes into this.data */
  add(obj, parent) { (parent || this.data).add(obj); return obj; }
  remove(obj) {
    if (!obj) return; obj.parent && obj.parent.remove(obj);
    obj.traverse((o) => { o.geometry && o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
  }
  lines(segs, opts) { return this.add(fatLines(segs, opts)); }
  polyline(pts, opts) { return this.lines(toSegs(pts), opts); }
  world(p) { return p.map((v, k) => (v - this.center[k]) * this.scale[k]); }
  buildAxes() {
    const o = this.o, b = this.b, C = this.C, mode = this.axesMode(), names = o.axisLabels || ['x', 'y', 'z'];
    if (mode === 'floor') {                               // Boxed -> False plus the floor outline; front edges still from updateEdges()
      const X = b.x, Y = b.y, z = b.z[0];
      this.lines([[[X[0], Y[0], z], [X[1], Y[0], z]], [[X[1], Y[0], z], [X[1], Y[1], z]], [[X[1], Y[1], z], [X[0], Y[1], z]], [[X[0], Y[1], z], [X[0], Y[0], z]]],
        { color: C.axes, width: this.T.S.axes });
      return;
    }
    if (mode === 'none' || mode === 'edges') return;      // 'edges' lines are (re)built per view in updateEdges()
    if (mode === 'box') {
      const X = b.x, Y = b.y, Z = b.z, s = [];
      for (const y of Y) for (const z of Z) s.push([[X[0], y, z], [X[1], y, z]]);
      for (const x of X) for (const z of Z) s.push([[x, Y[0], z], [x, Y[1], z]]);
      for (const x of X) for (const y of Y) s.push([[x, y, Z[0]], [x, y, Z[1]]]);
      this.lines(s, { color: C.axes, width: this.T.S.axes });
      return;
    }
    const org = ['x', 'y', 'z'].map((k) => (b[k][0] <= 0 && b[k][1] >= 0 ? 0 : b[k][0]));
    const segs = []; this.axisTips = [];
    for (let k = 0; k < 3; k++) {
      const lo = b[names[k] ? ['x', 'y', 'z'][k] : 'x'][0], hi = b[['x', 'y', 'z'][k]][1], ext = (hi - lo) * 0.14;
      const a = org.slice(), e = org.slice(); a[k] = mode === 'positive' ? Math.max(lo, org[k]) : lo; e[k] = hi + ext;
      segs.push([a, e]); this.axisTips.push({ k, e });
      const cone = new THREE.Mesh(arrowHeadGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.axes) }));
      const we = this.world(e), dir = new THREE.Vector3(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      cone.position.set(we[0], we[1], we[2]); this.scene.add(cone); this.screenSized(cone, this.T.S.arrow);
    }
    this.lines(segs, { color: C.axes, width: this.T.S.axes });
    this.axisOrigin = org;
  }
  /* HTML labels. list: [{ p:[x,y,z], text|html, cls, color, dx, dy, align:'center'|'left'|'right' }] */
  setLabels(key, list) { this.labelSets.set(key, list); }
  layoutLabels() {
    const mode = this.axesMode();
    if (mode === 'edges' || mode === 'floor' || mode === 'box') this.setLabels('_axes', this.frameLabels());
    else if (mode !== 'none') this.setLabels('_axes', this.originLabels());
    const used = new Set(), placed = [];
    for (const [key, list] of this.labelSets) {
      let pool = this._pool || (this._pool = new Map()); let arr = pool.get(key); if (!arr) pool.set(key, (arr = []));
      list.forEach((L, i) => {
        let d = arr[i]; if (!d) { d = document.createElement('div'); arr[i] = d; this.labelLayer.appendChild(d); }
        const cls = 'fl-label' + (L.cls ? ' ' + L.cls : '');
        if (d.className !== cls) d.className = cls;
        const content = L.html != null ? L.html : L.text;
        if (d._c !== content) { if (L.html != null) d.innerHTML = content; else d.textContent = content; d._c = content; }
        d.style.display = '';
        const q = this.project(L.p), tx = L.align === 'left' ? '0%' : L.align === 'right' ? '-100%' : '-50%';
        d.style.transform = `translate(${(q[0] + (L.dx || 0)).toFixed(1)}px, ${(q[1] + (L.dy || 0)).toFixed(1)}px) translate(${tx}, -50%)`;
        used.add(d); placed.push({ d, L, q });
      });
      for (let i = list.length; i < arr.length; i++) arr[i].style.display = 'none';
    }
    if (placed.length && (this.o.avoidLabels || overlayObstacles(this.el, this.w, this.h).length)) this.avoidLabels(placed);
  }
  /* Screen-space label avoidance (opt-in: o.avoidLabels; always on when overlay chrome is present).
     Priority: L.prio (point / vector names 3, axis names 2,
     tick labels 1). Higher-priority labels are placed first and nudged if they overlap earlier ones or an obstacle
     (this.avoid: [{ p:[x,y,z], r:px }], e.g. the draggable point, plus the live corner pill / Done button).
     Tick labels are thinned to every other one when
     the axis is short on screen, then hidden if they still overlap anything. Halos are CSS and stay. */
  avoidLabels(items) {
    const pad = 2, box = (it) => {
      const L = it.L, d = it.d; let wh = d._wh; if (!wh || d._whc !== d._c + d.className) { wh = d._wh = [d.offsetWidth, d.offsetHeight]; d._whc = d._c + d.className; }
      const x = it.q[0] + (L.dx || 0) + (it.ox || 0), y = it.q[1] + (L.dy || 0) + (it.oy || 0), w = wh[0], h = wh[1];
      const x0 = L.align === 'left' ? x : L.align === 'right' ? x - w : x - w / 2;
      return [x0 - pad, y - h / 2 - pad, x0 + w + pad, y + h / 2 + pad];
    };
    const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const ov = overlayObstacles(this.el, this.w, this.h).map((b) => [b.x0, b.y0, b.x1, b.y1]);
    const obst = (this.avoid || []).map((o) => { const q = this.project(o.p), r = o.r || 22; return [q[0] - r, q[1] - r, q[0] + r, q[1] + r]; }).concat(ov);
    const taken = obst.slice(), set = (it, show) => { it.d.style.display = show ? '' : 'none'; };
    const move = (it) => { const L = it.L, q = it.q, tx = L.align === 'left' ? '0%' : L.align === 'right' ? '-100%' : '-50%';
      it.d.style.transform = `translate(${(q[0] + (L.dx || 0) + (it.ox || 0)).toFixed(1)}px, ${(q[1] + (L.dy || 0) + (it.oy || 0)).toFixed(1)}px) translate(${tx}, -50%)`; };
    // thin ticks per axis group when consecutive anchors are closer than the label size
    const groups = new Map(); for (const it of items) if (it.L.tick != null) { const g = groups.get(it.L.tick) || []; g.push(it); groups.set(it.L.tick, g); }
    for (const g of groups.values()) {
      g.sort((a, b) => a.L.ti - b.L.ti); let gap = Infinity;
      for (let i = 1; i < g.length; i++) gap = Math.min(gap, Math.hypot(g[i].q[0] - g[i - 1].q[0], g[i].q[1] - g[i - 1].q[1]));
      const b0 = box(g[0]), need = Math.max(b0[2] - b0[0], b0[3] - b0[1]) * 1.15, step = gap >= need ? 1 : gap * 2 >= need ? 2 : 3;
      g.forEach((it, i) => { it.thin = i % step !== 0; });
    }
    const pr = (L) => L.prio ?? (L.tick != null ? 1 : 2);
    const order = items.slice().sort((a, b) => pr(b.L) - pr(a.L));
    const dirs = [[0, 0], [0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]];
    const inPanel = (b) => b[0] > -8 && b[1] > -8 && b[2] < this.w + 8 && b[3] < this.h + 8;
    const clear = (it) => { const b = box(it); return inPanel(b) && !taken.some((t) => hit(b, t)); };
    for (const it of order) {
      if (it.thin) { set(it, false); continue; }
      const p = pr(it.L); let ok = false;
      if (p >= 2) {
        const b0 = box(it), w = b0[2] - b0[0], h = b0[3] - b0[1];
        for (const [sx, sy] of dirs) { it.ox = sx * w * 0.6; it.oy = sy * h * 0.9; if (clear(it)) { ok = true; taken.push(box(it)); break; } }
        if (!ok) {   // larger moves to clear a big obstacle (corner pill / Done), preferring the shortest
          it.ox = it.oy = 0; const home = box(it), cands = [];
          for (const t of taken) {
            cands.push([t[0] - 2 - home[2], 0], [0, t[1] - 2 - home[3]], [t[2] + 2 - home[0], 0], [0, t[3] + 2 - home[1]]);
          }
          for (const s of [2, 3, 5, 8]) for (const [sx, sy] of dirs) if (sx || sy) cands.push([sx * w * 0.6 * s, sy * h * 0.9 * s]);
          cands.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
          for (const [dx, dy] of cands) { it.ox = dx; it.oy = dy; if (clear(it)) { ok = true; taken.push(box(it)); break; } }
        }
        if (!ok) { it.ox = it.oy = 0; taken.push(box(it)); }     // never hide a name: keep it at home
        move(it); set(it, true);
      } else { const b = box(it); ok = !taken.some((t) => hit(b, t)); set(it, ok); if (ok) taken.push(b); }
    }
  }
  frameLabels() {
    const b = this.b, X = b.x, Y = b.y, Z = b.z, C = this.C, o = this.o, names = o.axisLabels || ['x', 'y', 'z'], out = [];
    const S = this.T.S, gT = S.tick + S.tickLabel, gA = S.tick + S.tickLabel * 2 + S.label;   // label gaps follow tick/label sizes
    const ctr = this.project([(X[0] + X[1]) / 2, (Y[0] + Y[1]) / 2, Z[0]]), mx = (X[0] + X[1]) / 2, my = (Y[0] + Y[1]) / 2;
    const { yE, xE, zx, zy } = this.frontEdges();
    const edge = (k, P, lo, hi) => {
      const m = this.project(P((lo + hi) / 2)); let dx = m[0] - ctr[0], dy = m[1] - ctr[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      ticks(lo, hi, o.tickCount || 4).forEach((t, ti) => out.push({ p: P(t), text: fmt(t), dx: dx * gT, dy: dy * gT, tick: 'xyz'[k], ti, prio: 1 }));
      out.push({ p: P((lo + hi) / 2), text: names[k], cls: 'math axis-' + 'xyz'[k], dx: dx * gA, dy: dy * gA });
    };
    edge(0, (t) => [t, yE, Z[0]], X[0], X[1]);
    edge(1, (t) => [xE, t, Z[0]], Y[0], Y[1]);
    const best = { x: zx, y: zy };
    ticks(Z[0], Z[1], o.tickCount || 4).forEach((t, ti) => out.push({ p: [best.x, best.y, t], text: fmt(t), dx: -(S.tick + S.tickLabel * 0.5), align: 'right', tick: 'z', ti, prio: 1 }));
    out.push({ p: [best.x, best.y, (Z[0] + Z[1]) / 2], text: names[2], cls: 'math axis-z', dx: -(S.tick + S.tickLabel * 3 + S.label) });
    return out;
  }
  originLabels() {
    const out = [], names = this.o.axisLabels || ['x', 'y', 'z'], b = this.b, org = this.axisOrigin;
    for (const t of this.axisTips) {
      const p = t.e.slice(), k = t.k, lo = b[['x', 'y', 'z'][k]][0], hi = b[['x', 'y', 'z'][k]][1]; p[k] += (hi - lo) * 0.07;
      out.push({ p, text: names[k], cls: 'math axis-' + 'xyz'[k] });
      if (this.o.ticks === false) continue;
      for (const v of ticks(lo, hi, this.o.tickCount || 4)) {
        if (Math.abs(v - org[k]) < 1e-9) continue;
        const q = org.slice(); q[k] = v; const q2 = org.slice(); q2[k] = v + (hi - lo) * 0.01;
        const s1 = this.project(q), s2 = this.project(q2); let nx = -(s2[1] - s1[1]), ny = s2[0] - s1[0]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
        if (ny < 0 || (Math.abs(ny) < 0.2 && nx > 0)) { nx = -nx; ny = -ny; }
        const g = this.T.S.tick + this.T.S.tickLabel; out.push({ p: q, text: fmt(v), dx: nx * g, dy: ny * g });
      }
    }
    return out;
  }
  project(p) {   // data [x,y,z] -> [px, py, ndcZ]
    const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(this.data.matrixWorld).project(this.camera);
    return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h, v.z];
  }
  /* panel px -> view ray { o, d } in DATA coordinates (for constraints to arbitrary planes / lines) */
  ray(px, py) {
    this.updateCamera();
    const ndc = new THREE.Vector3(px / this.w * 2 - 1, 1 - py / this.h * 2, 0.5).unproject(this.camera);
    const inv = new THREE.Matrix4().copy(this.data.matrixWorld).invert();
    const o = this.camera.position.clone().applyMatrix4(inv), d = ndc.applyMatrix4(inv).sub(o);
    return { o: [o.x, o.y, o.z], d: [d.x, d.y, d.z] };
  }
  /* panel px -> point in DATA coordinates where the view ray meets the plane coord[axis] = value (default z = 0) */
  unproject(px, py, axis = 2, value = 0) {
    const ndc = new THREE.Vector3(px / this.w * 2 - 1, 1 - py / this.h * 2, 0.5).unproject(this.camera);
    const inv = new THREE.Matrix4().copy(this.data.matrixWorld).invert();
    const o = this.camera.position.clone().applyMatrix4(inv), d = ndc.applyMatrix4(inv).sub(o);
    const oa = [o.x, o.y, o.z], da = [d.x, d.y, d.z]; if (Math.abs(da[axis]) < 1e-12) return null;
    const t = (value - oa[axis]) / da[axis]; return [oa[0] + t * da[0], oa[1] + t * da[1], oa[2] + t * da[2]];
  }
  render() {
    if (!this.renderer) return;
    this.updateCamera();
    const am = this.axesMode(); if (am === 'edges' || am === 'floor') this.updateEdges();
    for (const s of this.sized) s.obj.scale.setScalar(s.px * this.worldPerPx(s.obj.position));
    for (const f of this.beforeRender) f(this);
    const res = new THREE.Vector2(this.w * this.dpr, this.h * this.dpr);
    this.scene.traverse((m) => { if (m.userData.fat) { const u = m.material.uniforms, d = m.material.userData.fatDash; u.resolution.value.copy(res); u.width.value = m.material.userData.fatWidth * this.dpr;
      if (d && u.dash) u.dash.value.set(d[0] * this.dpr, d[1] * this.dpr); } });
    this.renderer.render(this.scene, this.camera);
    this.layoutLabels();
  }
  /* 'edges' (default; like Mathematica Boxed -> False): no box, just the three axis edges nearest the viewer,
     carrying the tick labels. Rebuilt only when the rotation brings different edges to the front. */
  axesMode() {
    const box = (this.T.style || {}).box, m = this.o.axes || { edges: 'floor', full: 'box' }[box] || 'edges';
    return m === 'frame' ? 'edges' : m;
  }
  frontEdges() {
    const b = this.b, X = b.x, Y = b.y, Z = b.z, mx = (X[0] + X[1]) / 2, my = (Y[0] + Y[1]) / 2;
    const yE = this.project([mx, Y[0], Z[0]])[2] < this.project([mx, Y[1], Z[0]])[2] ? Y[0] : Y[1];
    const xE = this.project([X[0], my, Z[0]])[2] < this.project([X[1], my, Z[0]])[2] ? X[0] : X[1];
    let best = null; for (const x of X) for (const y of Y) { const q = this.project([x, y, Z[0]]); if (!best || q[0] < best.sx) best = { x, y, sx: q[0] }; }
    return { yE, xE, zx: best.x, zy: best.y };
  }
  updateEdges() {
    const e = this.frontEdges(), key = [e.yE, e.xE, e.zx, e.zy].join(); if (key === this._edgeKey) return; this._edgeKey = key;
    const b = this.b; this.remove(this._edges);
    this._edges = this.lines([[[b.x[0], e.yE, b.z[0]], [b.x[1], e.yE, b.z[0]]], [[e.xE, b.y[0], b.z[0]], [e.xE, b.y[1], b.z[0]]], [[e.zx, e.zy, b.z[0]], [e.zx, e.zy, b.z[1]]]],
      { color: this.C.axes, width: this.T.S.axes });
  }
  /* world units per CSS px at world point p (perspective camera) */
  worldPerPx(p) { const d = this.camera.position.distanceTo(p); return 2 * d * Math.tan(this.camera.fov * DEG / 2) / this.h; }
  /* keep an object (built at unit size, in world coords) at a constant on-screen size in px */
  screenSized(obj, px) { this.sized.push({ obj, px }); return obj; }
  /* lit material for surfaces/solids, entirely from theme tokens */
  litMaterial(extra = {}) {
    const L = this.T.light, sp = L.specular;
    return new THREE.MeshPhongMaterial(Object.assign({ specular: new THREE.Color(sp, sp, sp), shininess: L.shininess,
      flatShading: this.T.shading === 'flat', side: THREE.DoubleSide }, extra));
  }
  /* Readout line. Wraps at its ' · ' separators first (each part is an unbreakable-if-possible segment), and keeps
     clear of the library's Interact toggle: its measured footprint (when shown and level with the readout) becomes
     right padding through the --fl-readout-reserve custom property. */
  setReadout(html) {
    if (this.readout._h !== html) {
      const raw = html || '', parts = typeof raw === 'string' ? raw.split(/(?:\s|&nbsp;)*·(?:\s|&nbsp;)*/) : [raw];
      this.readout.innerHTML = parts.length > 1 ? parts.map((p, i) => `<span class="fl-ro-seg">${p}${i < parts.length - 1 ? '<span class="fl-ro-sep">&nbsp;·</span>' : ''}</span>`).join(' ') : raw;   // the dot ends a line, never starts one
      this.readout._h = html; this.reserveReadout();
    }
  }
  reserveReadout() {
    const panel = this.el.closest && this.el.closest('.tb-panel'), tg = panel && panel.querySelector('.tb-panel__toggle');
    let r = 0;
    if (tg && !tg.hidden && tg.offsetParent !== null) {
      const a = tg.getBoundingClientRect(), e = this.el.getBoundingClientRect();
      if (a.top < e.top + Math.max(this.readout.offsetHeight, a.height) && a.bottom > e.top) r = Math.max(0, e.right - a.left);
    }
    const v = r ? `${Math.ceil(r)}px` : '0px'; if (this._ror !== v) { this._ror = v; this.readout.style.setProperty('--fl-readout-reserve', v); }
  }
  dispose() {
    if (!this.renderer) return;
    this.detach && this.detach(); this._unwatch && this._unwatch(); this._unwatch = null;
    this.scene.traverse((o) => { o.geometry && o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer = null; stats.liveRenderers--;
    this.canvas.remove(); this.labelLayer.remove(); this.readout.remove();
  }
}
