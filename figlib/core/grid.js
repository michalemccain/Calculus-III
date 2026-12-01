/* Sampling, marching squares, ticks and number formatting (renderer-independent). */
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const linspace = (a, b, n) => Array.from({ length: n }, (_, k) => a + (b - a) * k / (n - 1));

export function sampleGrid(f, xr, yr, nx, ny) {
  const xs = linspace(xr[0], xr[1], nx), ys = linspace(yr[0], yr[1], ny), v = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = f(xs[i], ys[j]);
  return { xs, ys, v, nx, ny };
}
/* Level set {g = c} as an unordered list of segments [[x0,y0],[x1,y1]]. */
export function levelSegments(g, c) {
  const segs = [], { xs, ys, v, nx, ny } = g;
  const lerp = (x0, y0, f0, x1, y1, f1) => { const t = (c - f0) / (f1 - f0); return [x0 + t * (x1 - x0), y0 + t * (y1 - y0)]; };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const f00 = v[j * nx + i], f10 = v[j * nx + i + 1], f11 = v[(j + 1) * nx + i + 1], f01 = v[(j + 1) * nx + i];
    if (!(isFinite(f00) && isFinite(f10) && isFinite(f11) && isFinite(f01))) continue;
    const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1], p = [];
    if ((f00 < c) !== (f10 < c)) p.push(lerp(x0, y0, f00, x1, y0, f10));
    if ((f10 < c) !== (f11 < c)) p.push(lerp(x1, y0, f10, x1, y1, f11));
    if ((f11 < c) !== (f01 < c)) p.push(lerp(x1, y1, f11, x0, y1, f01));
    if ((f01 < c) !== (f00 < c)) p.push(lerp(x0, y1, f01, x0, y0, f00));
    if (p.length === 2) segs.push(p); else if (p.length === 4) { segs.push([p[0], p[1]]); segs.push([p[2], p[3]]); }
  }
  return segs;
}
/* Polygons covering {g >= 0} (per-cell clip) and their total area. */
export function insideCells(g) {
  const polys = [], { xs, ys, v, nx, ny } = g; let area = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const P = [[xs[i], ys[j], v[j * nx + i]], [xs[i + 1], ys[j], v[j * nx + i + 1]], [xs[i + 1], ys[j + 1], v[(j + 1) * nx + i + 1]], [xs[i], ys[j + 1], v[(j + 1) * nx + i]]];
    if (P.every((p) => !(p[2] >= 0))) continue;
    const poly = [];
    for (let k = 0; k < 4; k++) {
      const a = P[k], b = P[(k + 1) % 4], ai = a[2] >= 0, bi = b[2] >= 0;
      if (ai) poly.push([a[0], a[1]]);
      if (ai !== bi && isFinite(a[2]) && isFinite(b[2])) { const t = a[2] / (a[2] - b[2]); poly.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    if (poly.length >= 3) {
      let s = 0; for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length]; s += p[0] * q[1] - q[0] * p[1]; }
      area += Math.abs(s) / 2; polys.push(poly);
    }
  }
  return { polys, area };
}
export function niceStep(range, target = 5) {
  const raw = range / target, p = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / p;
  return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p;
}
export function ticks(a, b, target = 5) {
  const s = niceStep(b - a, target), out = [];
  for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + 1e-9; v += s) out.push(Math.abs(v) < 1e-12 ? 0 : +v.toPrecision(12));
  return out;
}
/* 0.50 -> "0.5", -2 -> "−2" (true minus sign) */
const TRAIL_ZEROS = new RegExp('0+$'), TRAIL_DOT = new RegExp('[.]$');
export function fmt(v, d = 2) {
  if (!isFinite(v)) return '—';
  let s = Math.abs(v) < 1e-9 ? (0).toFixed(d) : v.toFixed(d);
  if (s.includes('.')) s = s.replace(TRAIL_ZEROS, '').replace(TRAIL_DOT, '');
  return s.replace('-', '\u2212');
}
export const fmtTex = (v, d) => fmt(v, d).replace(/\u2212/g, '-');
export function autoRange(f, xr, yr, n = 40) {
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const v = f(xr[0] + (xr[1] - xr[0]) * i / n, yr[0] + (yr[1] - yr[0]) * j / n);
    if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  return hi - lo < 1e-9 ? [lo - 1, hi + 1] : [lo, hi];
}
