/* vecmath: exact 2D vector formulas for the Section 13.1 figures (pure functions, no DOM; tested by
   /workspace/calc3-figures/tools/selftest_13_1.mjs). Angles are in degrees, measured counterclockwise from +x (east). */
export const EPS = 1e-9;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const scale = (c, a) => [c * a[0], c * a[1]];
export const neg = (a) => [-a[0], -a[1]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const det = (a, b) => a[0] * b[1] - a[1] * b[0];
export const mag = (a) => Math.hypot(a[0], a[1]);
export const same = (a, b, tol = 1e-9) => !!a && !!b && Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
export const clean = (x) => (Math.abs(x) < 1e-12 ? 0 : x);
const rad = (d) => d * Math.PI / 180;
/* cos/sin in degrees, exact at multiples of 90 (cos 270 = 0, not -1.8e-16) */
export const cosd = (d) => { const m = ((d % 360) + 360) % 360; return m === 90 || m === 270 ? 0 : m === 0 ? 1 : m === 180 ? -1 : Math.cos(rad(d)); };
export const sind = (d) => { const m = ((d % 360) + 360) % 360; return m === 0 || m === 180 ? 0 : m === 90 ? 1 : m === 270 ? -1 : Math.sin(rad(d)); };
export const fromPolar = (r, deg) => [r * cosd(deg), r * sind(deg)];
/* direction angle in [0, 360); NaN for the zero vector */
export function angleDeg(a) {
  if (mag(a) < EPS) return NaN;
  let t = Math.atan2(a[1], a[0]) * 180 / Math.PI; if (t < 0) t += 360; if (t >= 360) t -= 360; return t;
}
export const wrap180 = (d) => { let x = ((d + 180) % 360 + 360) % 360 - 180; if (x === -180) x = 180; return x; };
export const unit = (a) => { const m = mag(a); return m < EPS ? null : [a[0] / m, a[1] / m]; };

/* number formatting: up to d decimals, trailing zeros trimmed, true minus sign, no "-0" */
export function fmt(x, d = 2) {
  if (!isFinite(x)) return '—';
  let s = (Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x).toFixed(d);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s.replace('-', '\u2212');
}
/* ASCII hyphen for TeX / KaTeX (unicode minus is strict-mode-incompatible) */
export const fmtTex = (x, d) => fmt(x, d).replace(/\u2212/g, '-');
export const fmtFixed = (x, d = 3) => { let s = (Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x).toFixed(d); if (/^-0\.?0*$/.test(s)) s = s.slice(1); return s.replace('-', '\u2212'); };
/* "(−3)" for negatives inside a subtraction, "3" otherwise */
export const paren = (x, d = 2) => (x < 0 ? `(${fmt(x, d)})` : fmt(x, d));

/* fig 13.1.1: horizontal and vertical runs in words */
export function runsWords(v) {
  const h = v[0] === 0 ? '0 across' : `${fmt(Math.abs(v[0]))} ${v[0] > 0 ? 'right' : 'left'}`;
  const u = v[1] === 0 ? '0 up or down' : `${fmt(Math.abs(v[1]))} ${v[1] > 0 ? 'up' : 'down'}`;
  return `${h}, ${u}`;
}
/* fig 13.1.2: direction of c·v relative to v */
export function scalarDirection(c, v) {
  if (Math.abs(c) < EPS || mag(v) < EPS) return 'zero vector';
  return c > 0 ? 'same direction' : 'opposite direction';
}
/* fig 13.1.5: sqrt(n) for an integer n >= 0 in simplest radical form: { text, value, exact } */
export function sqrtForm(n) {
  const N = Math.round(n);
  if (Math.abs(n - N) > 1e-9 || N < 0) return { text: `\u221a${fmt(n)}`, value: Math.sqrt(n), exact: false };
  let k = 1, m = N; for (let f = 2; f * f <= m; f++) while (m % (f * f) === 0) { m /= f * f; k *= f; }
  if (m === 1) return { text: String(k), value: k, exact: true };
  if (N === 0) return { text: '0', value: 0, exact: true };
  return { text: `${k > 1 ? k : ''}\u221a${m}`, value: Math.sqrt(N), exact: false };
}
/* integer points (x, y) in [-R, R]^2 with |sqrt(x^2 + y^2) - r| <= tol (tol = 0: exactly x^2 + y^2 = r^2 for integer r^2) */
export function latticeOnCircle(r, R, tol = 0) {
  const out = [], r2 = r * r, exact = tol === 0;
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) {
    if (exact ? Math.abs(x * x + y * y - r2) < 1e-9 : Math.abs(Math.hypot(x, y) - r) <= tol) out.push([x, y]);
  }
  return out;
}
/* fig 13.1.6: lattice m·u + n·v, integer (m, n) ranges whose points cover the box [x0,x1]×[y0,y1] */
export function latticeRange(u, v, box, cap = 40) {
  const D = det(u, v); if (Math.abs(D) < EPS) return null;
  const corners = [[box[0], box[2]], [box[1], box[2]], [box[0], box[3]], [box[1], box[3]]];
  const co = corners.map((p) => [(p[0] * v[1] - p[1] * v[0]) / D, (u[0] * p[1] - u[1] * p[0]) / D]);
  const lim = (k) => [Math.max(-cap, Math.floor(Math.min(...co.map((c) => c[k])))), Math.min(cap, Math.ceil(Math.max(...co.map((c) => c[k]))))];
  return { m: lim(0), n: lim(1) };
}
/* fig 13.1.8: chain orders, starting (u, v, w), then (w, u, v), ... */
export const ORDERS = [['u', 'v', 'w'], ['w', 'u', 'v'], ['v', 'w', 'u'], ['u', 'w', 'v'], ['v', 'u', 'w'], ['w', 'v', 'u']];
export function chain(vecs, order) { const pts = [[0, 0]]; for (const n of order) pts.push(add(pts[pts.length - 1], vecs[n])); return pts; }

/* fig 13.1.9: drone. s = airspeed, h = heading, w = wind speed, d = direction the wind blows toward (all angles from east, CCW) */
export function droneGround(s, h, w, d) {
  const air = fromPolar(s, h), wind = fromPolar(w, d), ground = add(air, wind).map(clean);
  const speed = mag(ground), dir = angleDeg(ground);
  const drift = s < EPS || !isFinite(dir) ? NaN : wrap180(dir - h);
  return { air, wind, ground, speed, dir, drift };
}
/* heading that makes the ground track due north (ground x = 0, ground y > 0), or { ok:false, reason } */
export function aimNorth(s, w, d) {
  const wx = clean(w * cosd(d)), wy = clean(w * sind(d));
  if (s < EPS) return wx === 0 && wy > EPS ? { ok: true, heading: null, groundSpeed: wy, note: 'no airspeed: the wind alone carries it north' }
    : { ok: false, reason: 'With zero airspeed the drone just drifts with the wind.' };
  const c = -wx / s;
  if (Math.abs(c) > 1 + 1e-12) return { ok: false, reason: `The wind's east–west part (${fmt(Math.abs(wx))} m/s) is faster than the airspeed (${fmt(s)} m/s), so no heading cancels it.` };
  const hd = Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;          // in [0, 180]: the choice with the larger northward speed
  const gy = s * Math.sqrt(Math.max(0, 1 - c * c)) + wy;
  if (gy <= EPS) return { ok: false, reason: `The wind toward the south (${fmt(-wy)} m/s) is too strong: the best northward ground speed is ${fmt(gy)} m/s.` };
  return { ok: true, heading: hd, groundSpeed: gy };
}
/* fig 13.1.10: sign held by cables at angles a (left) and b (right) above horizontal, weight W.
   T1 = W cos b / sin(a + b), T2 = W cos a / sin(a + b); vectors T1 = T1⟨−cos a, sin a⟩, T2 = T2⟨cos b, sin b⟩, W = ⟨0, −W⟩ */
export function signTensions(W, a, b) {
  const s = sind(a + b), T1 = W * cosd(b) / s, T2 = W * cosd(a) / s;
  const T1v = [-T1 * cosd(a), T1 * sind(a)], T2v = [T2 * cosd(b), T2 * sind(b)], Wv = [0, -W];
  return { T1, T2, T1v, T2v, Wv, residual: add(add(T1v, T2v), Wv) };
}
