/* Shapes3D: reusable 3D building blocks drawn into a Scene3D (data coordinates, z up). Every colour, width, size, opacity and
   dash comes from the theme (T.C / T.S / T.A / T.colorAlpha / T.style.dash); no literals.

     const L = new Layer3D(S3, T, 'objects');          // one rebuildable group (+ its HTML labels)
     L.axes({ ticks: true, octants: 'all' });  L.coordPlanes({ xy: true });
     L.point({ p: [3, 2, 4], label: 'P', box: true });  L.vector({ to: [3, 2, 4], label: '<b>v</b>', legs: true });
     L.sphere({ center: [1, 2, 1], radius: 1.5 });       L.plane({ normal: [2, 1, 2], point: [1, 2, 1] });
     L.commit();          // publish labels;  L.clear() empties the layer;  L.dispose() removes it from the scene

   Blocks (all options optional unless marked *):
     axes({ show:{x,y,z}, labels:['x','y','z'], ticks:true|count, arrows:true, color:'axes'|'axis' (per-axis colours), octants:false|'first'|'all' })
     coordPlanes({ xy, yz, xz, grid:false, labels:false })          translucent; colours --fig-plane-xy/-yz/-xz -> --fig-plane
     point({ p*, label, coords:true, color:'point', marker:true, drop:false, box:false, projections:false })
     vector({ from:[0,0,0], to | v *, color:'vector_3d', width:'line', label, legs:false, dash:false, front:true })   front: drawn after translucent surfaces
     sphere({ center*, radius*, fill:'top'|'bottom', opacity (default --fig-solid-opacity), mesh:true, rings:[lat, lon] })   translucent, two-pass
     plane({ normal*, point* } | { coef:[a,b,c,d] } (ax+by+cz=d), fill:'plane'|'top'|'bottom', opacity, mesh:true, lines:8, outline:true, label })
       fill 'plane' (default): flat --fig-plane colour; opacity --fig-plane-opacity if set, else the colour's own alpha
   L.ext collects the data points each block drew (for Scene3D.fitTo).
   Geometry helpers (exported): planePolygon(n, d, box), clipLine(o, dir, box), rayLine(ray, q, u), rayPlane(ray, n, d). */
import * as THREE from '../vendor/three.module.js';
import { fatLines } from './fatlines.js';
import { arrowHeadGeometry } from './scene3d.js';
import { ticks, fmt } from './grid.js';

export const COLOR_CLASS = ['vector_3d', 'vector_u', 'vector_v', 'vector_w', 'vector_result', 'normal', 'curl', 'field', 'tangent', 'position', 'point', 'highlight',
  'curve1', 'curve2', 'curve3', 'curve4', 'curve5', 'curve6'];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(...a), unit = (a) => { const L = norm(a) || 1; return mul(a, 1 / L); };

/* plane n.x = d inside box {x,y,z:[lo,hi]} -> convex polygon (ordered) or [] */
export function planePolygon(n, d, b) {
  const C = []; for (const x of b.x) for (const y of b.y) for (const z of b.z) C.push([x, y, z]);
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], pts = [];
  for (const [i, j] of E) {
    const fa = dot(n, C[i]) - d, fb = dot(n, C[j]) - d;
    if ((fa <= 0 && fb >= 0) || (fa >= 0 && fb <= 0)) { if (Math.abs(fa - fb) < 1e-12) continue; const t = fa / (fa - fb); pts.push(add(C[i], mul(sub(C[j], C[i]), t))); }
  }
  const uniq = pts.filter((p, k) => pts.findIndex((q) => norm(sub(p, q)) < 1e-9) === k); if (uniq.length < 3) return [];
  const c = mul(uniq.reduce(add, [0, 0, 0]), 1 / uniq.length), [e1, e2] = basis(n);
  return uniq.sort((p, q) => Math.atan2(dot(sub(p, c), e2), dot(sub(p, c), e1)) - Math.atan2(dot(sub(q, c), e2), dot(sub(q, c), e1)));
}
/* two unit vectors spanning the plane with normal n; e1 horizontal when possible */
export function basis(n) { const u = unit(n), a = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; const e1 = unit(cross(a, u)); return [e1, cross(u, e1)]; }
/* line o + t*dir clipped to the box -> [p0, p1] or null (slab method) */
export function clipLine(o, dir, b) {
  let t0 = -Infinity, t1 = Infinity; const B = [b.x, b.y, b.z];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(dir[k]) < 1e-12) { if (o[k] < B[k][0] || o[k] > B[k][1]) return null; continue; }
    let a = (B[k][0] - o[k]) / dir[k], c = (B[k][1] - o[k]) / dir[k]; if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) return null;
  }
  return [add(o, mul(dir, t0)), add(o, mul(dir, t1))];
}
/* ray {o, d} (data coordinates) vs plane n.x = d0 -> point or null */
export function rayPlane(ray, n, d0) { const den = dot(n, ray.d); if (Math.abs(den) < 1e-9) return null; const t = (d0 - dot(n, ray.o)) / den; return t > 0 ? add(ray.o, mul(ray.d, t)) : null; }
/* point on the line q + s*u closest to the ray */
export function rayLine(ray, q, u) {
  const w0 = sub(q, ray.o), a = dot(u, u), b = dot(u, ray.d), c = dot(ray.d, ray.d), dd = dot(u, w0), e = dot(ray.d, w0), den = a * c - b * b;
  if (Math.abs(den) < 1e-12) return null; const s = (b * e - c * dd) / den; return add(q, mul(u, s));
}

export class Layer3D {
  constructor(S3, T, key = 'layer') {
    this.S3 = S3; this.T = T; this.C = T.C; this.S = T.S; this.key = key;
    this.data = new THREE.Group(); this.world = new THREE.Group(); S3.data.add(this.data); S3.scene.add(this.world);
    this.labels = []; this.heads = []; this.sized = []; this.geo = {}; this.ext = []; this.soft = [];   // ext: data points the camera fit should include
    this._br = () => this.size(); S3.beforeRender.push(this._br);
  }
  /* ---- plumbing ---- */
  dashPx(w) { const d = this.T.style && this.T.style.dash || [3, 2]; return [d[0] * w, d[1] * w]; }
  col(key, fallback) { return this.C[key] || this.C[fallback] || this.C.ink; }      // theme colour KEYS only (T.colors), never literals
  /* label colour class for a theme key, e.g. vector_u -> 'fl-c-vector-u' (css.js maps it to var(--fig-vector-u)) */
  ccls(key) { return COLOR_CLASS.includes(key) ? 'fl-c-' + key.replace(/_/g, '-') : ''; }
  alpha(key, fallback) { const a = this.T.colorAlpha || {}; return a[key] ?? a[fallback] ?? null; }
  seg(segs, o = {}) {
    if (!segs.length) return null; const w = o.width != null ? o.width : this.S.thin; if (o.fit !== false) for (const g of segs) this.ext.push(g[0], g[1]);
    const m = fatLines(segs, { color: o.color, colors: o.colors, width: w, opacity: o.opacity, depthBias: o.depthBias ?? 0.001, dash: o.dash ? this.dashPx(w) : undefined });
    if (o.renderOrder != null) m.renderOrder = o.renderOrder;
    if (o.front) { m.material.transparent = true; m.renderOrder = 10; }     // drawn after the translucent surfaces, so they never wash it out
    this.data.add(m); return m;
  }
  label(p, html, cls = '', extra = {}) { this.labels.push(Object.assign({ p, html, cls }, extra)); (extra.soft ? this.soft : this.ext).push(p); }
  marker(p, color, px) {
    const g = this.geo.dot || (this.geo.dot = new THREE.SphereGeometry(0.5, 16, 12));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(color) })); m.position.set(...this.S3.world(p)); m.renderOrder = 8;
    this.world.add(m); this.sized.push({ obj: m, px: px ?? this.S.point }); return m;
  }
  head(tail, tip, color, front = false) {
    const S3 = this.S3, wt = S3.world(tip), wa = S3.world(tail), d = new THREE.Vector3(wt[0] - wa[0], wt[1] - wa[1], wt[2] - wa[2]), len = d.length(); if (len < 1e-9) return;
    const m = new THREE.Mesh(this.geo.cone || (this.geo.cone = arrowHeadGeometry()), new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: front }));
    if (front) m.renderOrder = 10;
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.position.set(...wt); this.world.add(m); this.heads.push({ m, len });
  }
  size() {    // screen-constant markers and arrowheads (heads never longer than 60% of their shaft)
    const S3 = this.S3;
    for (const s of this.sized) s.obj.scale.setScalar(s.px * S3.worldPerPx(s.obj.position));
    for (const h of this.heads) h.m.scale.setScalar(Math.min(this.S.arrow * S3.worldPerPx(h.m.position), 0.6 * h.len));
  }
  /* lit two-sided surface. Translucent: depthWrite off and two passes (back faces first, then front faces), so the
     inside and the far side show through. backOpacity scales the back pass (closed solids use 0.6 so the two layers
     together stay light). */
  twoSided(geo, fill, opacity, backOpacity = 1) {
    const C = this.C, op = opacity != null ? opacity : this.T.A.surface, opaque = op >= 1;
    const [front, back] = fill === 'bottom' ? [C.surface_bottom, C.surface_bottom_light] : [C.surface_top, C.surface_bottom];
    const base = { transparent: !opaque, opacity: op, depthWrite: opaque, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
    const under = new THREE.Mesh(geo, this.S3.litMaterial(Object.assign({ color: new THREE.Color(back), side: THREE.BackSide }, base, { opacity: opaque ? 1 : op * backOpacity })));
    const over = new THREE.Mesh(geo, this.S3.litMaterial(Object.assign({ color: new THREE.Color(front), side: THREE.FrontSide }, base)));
    under.renderOrder = 1; over.renderOrder = 2; return [over, under];
  }
  clear() {
    for (const g of [this.data, this.world]) for (const o of [...g.children]) {
      g.remove(o); o.traverse((x) => { if (x.geometry && !Object.values(this.geo).includes(x.geometry)) x.geometry.dispose(); if (x.material) [].concat(x.material).forEach((m) => m.dispose()); });
    }
    this.labels = []; this.heads = []; this.sized = []; this.ext = []; this.soft = []; this.S3.setLabels(this.key, []);
  }
  commit() { this.S3.setLabels(this.key, this.labels); }
  dispose() {
    this.clear(); for (const g of Object.values(this.geo)) g.dispose(); this.geo = {};
    this.data.parent && this.data.parent.remove(this.data); this.world.parent && this.world.parent.remove(this.world);
    this.S3.beforeRender = this.S3.beforeRender.filter((f) => f !== this._br);
  }

  /* coordinate/equation planes: --fig-plane-opacity when the theme sets it, else the colour token's own alpha */
  /* A plane-specific colour token that is itself set and carries an alpha (--fig-plane-xy/-yz/-xz: axis tints at 16-18%)
     uses that alpha. Otherwise: --fig-plane-opacity when the theme sets it, else --fig-plane's own alpha. */
  planeOpacity(key = 'plane') {
    const T = this.T, A = T.A, a = (T.colorAlpha || {})[key];
    if (key !== 'plane' && (T.colorGiven || {})[key] && a != null) return a;
    return (T.opacityGiven || {}).plane ? A.plane : this.alpha(key, 'plane') ?? A.plane;
  }
  /* ---- (b) right-handed axes through the origin ---- */
  axes(o = {}) {
    const b = this.S3.b, C = this.C, S = this.S, names = o.labels || ['x', 'y', 'z'], show = Object.assign({ x: true, y: true, z: true }, o.show || {});
    const keys = ['x', 'y', 'z'], org = keys.map((k) => (b[k][0] <= 0 && b[k][1] >= 0 ? 0 : b[k][0]));
    keys.forEach((k, i) => {
      if (!show[k]) return;
      const lo = b[k][0], hi = b[k][1], ext = (hi - lo) * 0.12, a = org.slice(), e = org.slice(); a[i] = lo; e[i] = hi + ext;
      const color = o.color === 'axis' ? C['axis_' + k] : C.axes;
      this.seg([[a, e]], { color, width: S.axes, depthBias: 0.0005, fit: false }); const bx = org.slice(); bx[i] = hi; this.ext.push(a, bx); this.soft.push(e);   // the tip beyond the box: soft fit
      if (o.arrows !== false) { const t = e.slice(); t[i] -= ext * 0.01; this.head(t, e, color); }
      const lp = e.slice(); lp[i] += ext * 0.45; this.label(lp, names[i], 'math axis-' + k, { soft: true, prio: 2 });
      if (o.ticks !== false) {
        const j = i === 2 ? 0 : 2, len = (b[keys[j]][1] - b[keys[j]][0]) * 0.025, tk = [];   // tick marks across the axis (along x for z, along z otherwise)
        let ti = 0; for (const v of ticks(lo, hi, typeof o.ticks === 'number' ? o.ticks : 5)) {
          if (Math.abs(v - org[i]) < 1e-9) continue; const p = org.slice(); p[i] = v; const q = p.slice(); q[j] += len; const r = p.slice(); r[j] -= len;
          tk.push([r, q]); this.label(p, fmt(v), v < 0 ? 'fl-neg' : '', Object.assign({ tick: k, ti: ti++, prio: 1 }, i === 2 ? { dx: -(S.tick + S.tickLabel), align: 'right' } : { dy: S.tick + S.tickLabel * 0.8 }));
        }
        this.seg(tk, { color, width: S.axes });
      }
    });
    if (o.octants) this.octants(o.octants === 'all' ? 'all' : 'first');
  }
  octants(which = 'all') {
    const b = this.S3.b, pick = (r, s) => (s > 0 ? r[1] : r[0]) * 0.55, sg = (s) => (s > 0 ? '+' : '−');
    for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
      if (which === 'first' && (sx < 0 || sy < 0 || sz < 0)) continue;
      const p = [pick(b.x, sx), pick(b.y, sy), pick(b.z, sz)]; if (p.some((v, k) => Math.abs(v) < 1e-9)) continue;
      this.label(p, `(${sg(sx)}, ${sg(sy)}, ${sg(sz)})`, 'fl-octant');
    }
  }
  /* ---- (c) coordinate planes ---- */
  coordPlanes(o = {}) {
    const b = this.S3.b, C = this.C, A = this.T.A, at = (r) => (r[0] <= 0 && r[1] >= 0 ? 0 : r[0]);
    const defs = { xy: [[b.x, b.y], (u, v) => [u, v, at(b.z)]], yz: [[b.y, b.z], (u, v) => [at(b.x), u, v]], xz: [[b.x, b.z], (u, v) => [u, at(b.y), v]] };
    for (const [name, [[U, V], P]] of Object.entries(defs)) {
      if (!o[name]) continue;
      const key = 'plane_' + name, op = this.planeOpacity(key), corners = [P(U[0], V[0]), P(U[1], V[0]), P(U[1], V[1]), P(U[0], V[1])];
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners.flat()), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(C[key] || C.plane), transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 3; this.data.add(m);
      const edge = corners.map((c, i) => [c, corners[(i + 1) % 4]]);
      if (o.grid) for (const u of ticks(U[0], U[1], 6)) edge.push([P(u, V[0]), P(u, V[1])]); if (o.grid) for (const v of ticks(V[0], V[1], 6)) edge.push([P(U[0], v), P(U[1], v)]);
      this.seg(edge, { color: C.grid, width: this.S.thin, opacity: this.T.A.grid });
      if (o.labels) this.label(P(U[1], V[1]), `<i>${name[0]}${name[1]}</i>-plane`, '', { align: 'left' });
    }
  }
  /* ---- (a) a point with drop lines / projection box ---- */
  point(o) {
    const p = o.p, C = this.C, S = this.S, color = this.col(o.color || 'point', 'point'), z0 = [p[0], p[1], 0];
    if (o.marker !== false) this.marker(p, color);
    const dash = { color: C.muted, width: S.thin, dash: true };
    if (o.box) {
      const [a, b, c] = p, X = [0, a], Y = [0, b], Z = [0, c], s = [];
      for (const y of Y) for (const z of Z) if (y || z) s.push([[0, y, z], [a, y, z]]);
      for (const x of X) for (const z of Z) if (x || z) s.push([[x, 0, z], [x, b, z]]);
      for (const x of X) for (const y of Y) if (x || y) s.push([[x, y, 0], [x, y, c]]);
      this.seg(s, dash);
    } else if (o.drop) this.seg([[p, z0], [z0, [p[0], 0, 0]], [z0, [0, p[1], 0]]], dash);
    if (o.projections || o.box) for (const q of [z0, [0, p[1], p[2]], [p[0], 0, p[2]]]) this.marker(q, C.muted, S.point * 0.7);
    if (o.label != null || o.coords !== false) {
      const name = o.label != null ? o.label : '', xyz = o.coords !== false ? `(${p.map((x) => fmt(x)).join(', ')})` : '';
      this.label(p, `${name ? `<i>${name}</i>` : ''}${xyz}`, 'math fl-pt', { align: 'left', dx: S.point, dy: -S.point, prio: 3 });
    }
  }
  /* ---- (e) a vector arrow with optional component legs ---- */
  vector(o) {
    const from = o.from || [0, 0, 0], to = o.to || add(from, o.v), color = this.col(o.color || 'vector_3d', 'vector_3d'), S = this.S, C = this.C;
    const w = typeof o.width === 'number' ? o.width : S[o.width || 'line'];
    const front = o.front !== false;      // default: always readable over translucent spheres/planes
    this.seg([[from, to]], { color, width: w, dash: !!o.dash, depthBias: 0.004, front }); this.head(from, to, color, front);
    if (o.legs) {
      const a = [to[0], from[1], from[2]], b = [to[0], to[1], from[2]];
      this.seg([[from, a]], { color: C.axis_x, width: S.thin, dash: true }); this.seg([[a, b]], { color: C.axis_y, width: S.thin, dash: true }); this.seg([[b, to]], { color: C.axis_z, width: S.thin, dash: true });
    }
    if (o.label) this.label(add(from, mul(sub(to, from), 1.1)), o.label, ('fl-vec ' + this.ccls(o.color || 'vector_3d')).trim(), { align: 'left', dx: S.tick, dy: -S.tick, prio: 3 });
  }
  /* ---- (d) sphere and plane from their equations ---- */
  sphere(o) {
    const r = o.radius, c = o.center, g = new THREE.SphereGeometry(r, 64, 40).rotateX(Math.PI / 2);   // poles on z
    const op = o.opacity != null ? o.opacity : this.T.A.solid ?? this.T.A.surface;      // --fig-solid-opacity (closed surfaces)
    for (const m of this.twoSided(g, o.fill, op, 0.6)) { m.position.set(...c); this.data.add(m); }
    for (const sx of [-1, 1]) for (const k of [0, 1, 2]) { const q = c.slice(); q[k] += sx * r; this.ext.push(q); }
    if (o.mesh !== false) {
      const [nl, nm] = o.rings || [6, 12], s = [], N = 72;
      for (let i = 1; i < nl; i++) { const ph = Math.PI * i / nl, z = c[2] + r * Math.cos(ph), rr = r * Math.sin(ph);
        for (let k = 0; k < N; k++) { const t0 = 2 * Math.PI * k / N, t1 = 2 * Math.PI * (k + 1) / N; s.push([[c[0] + rr * Math.cos(t0), c[1] + rr * Math.sin(t0), z], [c[0] + rr * Math.cos(t1), c[1] + rr * Math.sin(t1), z]]); } }
      for (let j = 0; j < nm; j++) { const t = 2 * Math.PI * j / nm;
        for (let k = 0; k < N / 2; k++) { const p0 = Math.PI * k / (N / 2), p1 = Math.PI * (k + 1) / (N / 2), pt = (ph) => [c[0] + r * Math.sin(ph) * Math.cos(t), c[1] + r * Math.sin(ph) * Math.sin(t), c[2] + r * Math.cos(ph)]; s.push([pt(p0), pt(p1)]); } }
      this.seg(s, { color: this.C.surface_mesh, width: this.S.thin, depthBias: 0.0015, renderOrder: 4 });
    }
    if (o.label) this.label([c[0], c[1], c[2] + r * 1.1], o.label, 'math', { align: 'left' });
  }
  plane(o) {
    const n = o.coef ? o.coef.slice(0, 3) : o.normal, d = o.coef ? o.coef[3] : dot(o.normal, o.point), b = o.bounds || this.S3.b, poly = planePolygon(n, d, b);
    if (!poly.length) return;
    const g = new THREE.BufferGeometry(), idx = []; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(poly.flat()), 3));
    for (let i = 1; i < poly.length - 1; i++) idx.push(0, i, i + 1);
    // wind so the FRONT face is the side the normal points to
    const nn = cross(sub(poly[1], poly[0]), sub(poly[2], poly[0])); if (dot(nn, n) < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx); g.computeVertexNormals(); poly.forEach((p) => this.ext.push(p));
    if (!o.fill || o.fill === 'plane') {     // default: flat --fig-plane colour (exact token colour, unlit), opacity per planeOpacity()
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(this.C.plane), transparent: true, opacity: o.opacity ?? this.planeOpacity(), depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      m.renderOrder = 2; this.data.add(m);
    } else for (const m of this.twoSided(g, o.fill, o.opacity)) this.data.add(m);
    if (o.outline !== false) this.seg(poly.map((p, i) => [p, poly[(i + 1) % poly.length]]), { color: this.C.surface_mesh, width: this.S.thin, renderOrder: 4 });
    if (o.mesh !== false) {
      const [e1, e2] = basis(n), c = mul(poly.reduce(add, [0, 0, 0]), 1 / poly.length), k = o.lines || 8, s = [];
      const ext = (e) => { const v = poly.map((p) => dot(sub(p, c), e)); return [Math.min(...v), Math.max(...v)]; };
      for (const [e, f] of [[e1, e2], [e2, e1]]) { const [lo, hi] = ext(f); for (let i = 1; i < k; i++) { const q = add(c, mul(f, lo + (hi - lo) * i / k)), L = clipLine(q, e, b); if (L) s.push(L); } }
      this.seg(s, { color: this.C.surface_mesh, width: this.S.thin, renderOrder: 4 });
    }
    if (o.label) this.label(poly[0], o.label, 'math', { align: 'left' });
  }
}
