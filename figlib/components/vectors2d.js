/* vectors2d: reusable 2D vector-diagram figures (Section 13.1 and later).
   vectorFigure(cfg) -> { alt, fallback, controls, panels, init, render, dispose } for TB.defineFigure.
   cfg: {
     alt, fallback, controls: [...] (a Reset control is appended),
     panels: [{ name, label, x:[a,b], y:[a,b], grid?:1 (integer grid step; false = none), axes?:true, axisLabels?, fit?(state, I) -> {x, y} }],
     colors?: { u:'curve1', ... } (theme colour keys, used by I.col(name) and D.* colour options),
     model?(state, I, ctx, fresh) -> sync derived state / locators (fresh: first render or Reset),
     draw(D, state, I, panelName)  – push SVG via the D helpers,  readout?(state, I, panelName) -> HTML,
     setup?(I, ctx), teardown?(I) }
   Every visual value comes from the theme (ctx.theme via figlib/theme.js, or var(--fig-*) in the CSS below).
   Drag on an empty plot does nothing (no pan), so a missed grab never scrolls the grid; pinch / ctrl-wheel zoom and
   double-tap reset stay. Locator handles are the controls library's (44 px targets). */
import { Plot2D } from '../core/plot2d.js';
import { overlayObstacles } from '../core/chrome.js';
import { ALIASES } from '../theme.js';
import { getInst, setInst, dropInst, lifecycle, themeChanged, resetControl, handleReset } from './common.js';
import { fmt, same } from './vecmath.js';

const NS = 'http://www.w3.org/2000/svg';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tok = (name, ...extra) => { const chain = [name, ...extra, ...(ALIASES[name] || [])]; return chain.reduceRight((acc, n) => (acc ? `var(${n}, ${acc})` : `var(${n})`), ''); };
/* tokens not yet in theme.css (requested from Site Builder); read by name, with fallbacks to tokens that exist */
export const VEC_TOKENS = {
  '--fig-ghost-opacity': ['--fig-region-opacity'],
  '--fig-vector-font-weight': [],              // fallback: bold (vectors are bold upright, per the style brief)
  '--fig-dash': []                             // dash pattern multiplier list; fallback: 3 2 (× line width)
};

let cssDone = false;
function ensureVecCSS() {
  if (cssDone || typeof document === 'undefined') return; cssDone = true;
  const st = document.createElement('style'); st.id = 'figlib-vec2d-css';
  const keys = { curve1: '--fig-curve-1', curve2: '--fig-curve-2', curve3: '--fig-curve-3', curve4: '--fig-curve-4', curve5: '--fig-curve-5', curve6: '--fig-curve-6',
    highlight: '--fig-highlight', ink: '--fig-ink', muted: '--fig-muted', point: '--fig-point' };
  st.textContent = Object.entries(keys).map(([k, t]) => `.fv-${k}{color:${tok(t)};}`).join('\n') + `
.fv-vec{font-family:${tok('--fig-font-math')};font-style:normal;font-weight:var(--fig-vector-font-weight, bold);}
.fl-readout .fv-vec{font-weight:var(--fig-vector-font-weight, bold);}
.fv-row{display:block;}
.fv-note{display:block;color:${tok('--fig-muted')};}
.fv-ovr{position:relative;display:inline-block;}
.fv-ovr::after{content:'';position:absolute;left:5%;right:5%;top:0;border-top:${tok('--fig-line-width-thin')} solid;}
`;
  document.head.appendChild(st);
}

/* SVG panel: Plot2D without drag-to-pan; optional axes:false (no axes, ticks or tick labels) */
export class VecPanel extends Plot2D {
  pan() {}
  render() {
    if (this.o.axes !== false) return super.render();
    this._overlayBoxes = null;
    this.fit(); if (this.pw < 20 || this.ph < 20) { this.svg.innerHTML = ''; return; }
    const m = this.m, out = [`<defs><clipPath id="${this.id}c"><rect x="${m.l}" y="${m.t}" width="${this.pw}" height="${this.ph}"/></clipPath></defs><g clip-path="url(#${this.id}c)">`];
    for (const fn of this.layers) out.push(fn(this));
    out.push('</g>');
    this.svg.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`); this.svg.setAttribute('width', this.w); this.svg.setAttribute('height', this.h);
    this.svg.innerHTML = out.join('');
  }
  fit() {
    super.fit();
    if (this.o.axes === false) {            // no tick labels: small symmetric margins
      const S = this.T.S, pad = S.tickLabel, top = this.readout.innerHTML ? this.readout.offsetHeight + S.tick : pad;
      const m = { l: pad, r: pad, t: Math.max(pad, top), b: pad }; let X = this.vr.x.slice(), Y = this.vr.y.slice();
      const pw = this.w - m.l - m.r, ph = this.h - m.t - m.b, s = Math.min(pw / (X[1] - X[0]), ph / (Y[1] - Y[0])), cx = (X[0] + X[1]) / 2, cy = (Y[0] + Y[1]) / 2;
      X = [cx - pw / s / 2, cx + pw / s / 2]; Y = [cy - ph / s / 2, cy + ph / s / 2];
      Object.assign(this, { X, Y, m, pw, ph });
    }
  }
  get unitPx() { return this.pw / (this.X[1] - this.X[0]); }
}

/* point–segment distance and closest point, in screen px */
function pointSegDist(p, A, B) {
  const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return Math.hypot(p[0] - A[0], p[1] - A[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / L2));
  return Math.hypot(p[0] - (A[0] + t * dx), p[1] - (A[1] + t * dy));
}
function closestOnSeg(p, A, B) {
  const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return A.slice();
  const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / L2));
  return [A[0] + t * dx, A[1] + t * dy];
}
/* true if segment AB meets the box grown by pad (Liang–Barsky) */
function segHitsBox(A, B, box, pad) {
  let t0 = 0, t1 = 1; const dx = B[0] - A[0], dy = B[1] - A[1];
  const x0 = box.x0 - pad, y0 = box.y0 - pad, x1 = box.x1 + pad, y1 = box.y1 + pad;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return clip(-dx, A[0] - x0) && clip(dx, x1 - A[0]) && clip(-dy, A[1] - y0) && clip(dy, y1 - A[1]);
}

/* Drawing helpers bound to one panel (data coordinates in, SVG markup out). Colour options are theme keys. */
export class Draw {
  constructor(p, T, extra) {
    this.p = p; this.T = T; this.C = T.C; this.S = T.S; this.parts = []; this.X = extra || {};
    this.ghostOpacity = this.X.ghostOpacity; this.dash = this.X.dash; this.weight = this.X.weight; this.labels = []; this.strokes = []; this.pending = [];
  }
  col(k) { return (k && this.C[k]) || this.C.ink; }
  out() { this.flushLabels(); return this.parts.join(''); }
  push(s) { this.parts.push(s); return this; }
  P(a) { return this.p.px(a[0], a[1]); }
  dashArr(w) { return this.dash.map((d) => (d * w).toFixed(1)).join(' '); }
  grp(o, s) { return o.opacity != null && o.opacity < 1 ? `<g opacity="${o.opacity}">${s}</g>` : s; }
  ghost() { return this.ghostOpacity; }
  /* integer grid (faint, from grid tokens) */
  grid(step = 1) {
    const p = this.p, S = this.S, X = p.X, Y = p.Y; if (!(step > 0)) return this;
    if ((X[1] - X[0]) / step > 160) step *= Math.ceil((X[1] - X[0]) / step / 160);
    let d = '';
    for (let x = Math.ceil(X[0] / step) * step; x <= X[1]; x += step) { const a = p.px(x, 0)[0]; d += `M${a.toFixed(1)} ${p.m.t}V${p.m.t + p.ph}`; }
    for (let y = Math.ceil(Y[0] / step) * step; y <= Y[1]; y += step) { const a = p.px(0, y)[1]; d += `M${p.m.l} ${a.toFixed(1)}H${p.m.l + p.pw}`; }
    return this.push(`<path d="${d}" stroke="${this.C.grid}" stroke-opacity="${this.T.A.grid}" stroke-width="${S.thin}" fill="none"/>`);
  }
  recordStroke(A, B, w, o, kind) {
    if (o && o.opacity != null && o.opacity < 0.35) return;   // skip ghosts (lattice samples, faint copies)
    if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 0.5 && kind !== 'head') return;
    this.strokes.push({ A: A.slice(), B: B.slice(), w: w || this.S.thin, kind: kind || 'line' });
  }
  line(a, b, o = {}) {
    const A = this.P(a), B = this.P(b), w = o.width != null ? o.width : this.S.thin;
    this.recordStroke(A, B, w, o, 'line');
    return this.push(this.grp(o, `<path d="M${A[0].toFixed(1)} ${A[1].toFixed(1)}L${B[0].toFixed(1)} ${B[1].toFixed(1)}" stroke="${this.col(o.color || 'muted')}" stroke-width="${w}" fill="none" stroke-linecap="round"${o.dash ? ` stroke-dasharray="${this.dashArr(w)}"` : ''}"/>`));
  }
  /* full line through point a with direction d, clipped by the panel */
  through(a, d, o = {}) { const L = 4 * Math.hypot(this.p.X[1] - this.p.X[0], this.p.Y[1] - this.p.Y[0]), n = Math.hypot(d[0], d[1]); if (n < 1e-12) return this;
    return this.line([a[0] - d[0] / n * L, a[1] - d[1] / n * L], [a[0] + d[0] / n * L, a[1] + d[1] / n * L], o); }
  poly(pts, o = {}) { return this.push(`<path d="${this.p.d(pts, true)}" fill="${this.col(o.fill || 'region_fill')}" fill-opacity="${o.fillOpacity != null ? o.fillOpacity : this.T.A.region}" stroke="${o.stroke ? this.col(o.stroke) : 'none'}" stroke-width="${o.width || this.S.thin}"/>`); }
  /* arrow a -> b; o: { color, width, dash, opacity, label, labelColor, side:+1|-1 (left|right of travel), at:0..1 (label position), head } */
  vec(a, b, o = {}) {
    const A = this.P(a), B = this.P(b), dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), w = o.width != null ? o.width : this.S.line, color = this.col(o.color);
    let s = '';
    if (L >= 0.5) {
      const hl = Math.min(o.head || this.S.arrow + 2 * w, L * 0.6), ux = dx / L, uy = dy / L, hw = hl * 0.45, e = [B[0] - ux * hl * 0.8, B[1] - uy * hl * 0.8];
      s += `<path class="fv-arrow" d="M${A[0].toFixed(1)} ${A[1].toFixed(1)}L${e[0].toFixed(1)} ${e[1].toFixed(1)}" stroke="${color}" stroke-width="${w}" fill="none" stroke-linecap="butt"${o.dash ? ` stroke-dasharray="${this.dashArr(w)}"` : ''}"/>`;
      const h1 = [B[0] - ux * hl - uy * hw, B[1] - uy * hl + ux * hw], h2 = [B[0] - ux * hl + uy * hw, B[1] - uy * hl - ux * hw];
      s += `<path class="fv-arrow" d="M${B[0].toFixed(1)} ${B[1].toFixed(1)}L${h1[0].toFixed(1)} ${h1[1].toFixed(1)}L${h2[0].toFixed(1)} ${h2[1].toFixed(1)}Z" fill="${color}"/>`;
      this.recordStroke(A, B, w, o, 'vec'); this.recordStroke(B, h1, w, o, 'head'); this.recordStroke(B, h2, w, o, 'head'); this.recordStroke(h1, h2, w, o, 'head');
    }
    this.push(this.grp(o, s));
    if (o.label) {
      const t = o.at != null ? o.at : 0.5, side = o.side || 1, size = this.S.label, n = L >= 0.5 ? [dy / L, -dx / L] : [0, -1];   // screen-left normal of travel
      const off = size * 0.8 + w, home = [A[0] + dx * t, A[1] + dy * t], q = [home[0] - n[0] * off * side, home[1] - n[1] * off * side];
      this.textPx(q, o.label, { color: o.labelColor || o.color, opacity: o.labelOpacity, home });
    }
    return this;
  }
  dot(a, o = {}) { const q = this.P(a), S = this.S, r = ((o.size || S.point) - S.thin) / 2;
    return this.push(this.grp(o, o.ring ? `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${r}" fill="${this.C.bg}" stroke="${this.col(o.color || 'point')}" stroke-width="${S.thin * 1.5}"/>`
      : `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${r}" fill="${this.col(o.color || 'point')}" stroke="${this.C.bg}" stroke-width="${S.thin}"/>`)); }
  circle(c, r, o = {}) { const pts = []; for (let k = 0; k <= 120; k++) { const t = k / 120 * 2 * Math.PI; pts.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
    const w = o.width != null ? o.width : this.S.thin;
    return this.push(this.grp(o, `<path d="${this.p.d(pts)}" fill="none" stroke="${this.col(o.color || 'muted')}" stroke-width="${w}"${o.dash ? ` stroke-dasharray="${this.dashArr(w)}"` : ''}/>`)); }
  /* arc at centre c with radius rPx (screen px), from angle a0 to a1 (degrees, CCW from +x); label at the middle */
  arc(c, rPx, a0, a1, o = {}) {
    const C0 = this.P(c), n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 4)); let d = '';
    for (let k = 0; k <= n; k++) { const t = (a0 + (a1 - a0) * k / n) * Math.PI / 180; d += (k ? 'L' : 'M') + (C0[0] + rPx * Math.cos(t)).toFixed(1) + ' ' + (C0[1] - rPx * Math.sin(t)).toFixed(1); }
    this.push(`<path d="${d}" fill="none" stroke="${this.col(o.color || 'ink')}" stroke-width="${o.width || this.S.thin}"/>`);
    if (o.label) { const tm = (a0 + a1) / 2 * Math.PI / 180, rr = rPx + this.S.label * 0.9; this.textPx([C0[0] + rr * Math.cos(tm), C0[1] - rr * Math.sin(tm)], o.label, { color: o.labelColor || o.color || 'ink' }); }
    return this;
  }
  rightAngle(c, d1, d2, o = {}) {
    const C0 = this.P(c), k = this.S.label * 0.6, n = (d) => { const L = Math.hypot(d[0], d[1]) || 1; return [d[0] / L, -d[1] / L]; }, a = n(d1), b = n(d2);
    const p1 = [C0[0] + a[0] * k, C0[1] + a[1] * k], p2 = [p1[0] + b[0] * k, p1[1] + b[1] * k], p3 = [C0[0] + b[0] * k, C0[1] + b[1] * k];
    return this.push(`<path d="M${p1[0].toFixed(1)} ${p1[1].toFixed(1)}L${p2[0].toFixed(1)} ${p2[1].toFixed(1)}L${p3[0].toFixed(1)} ${p3[1].toFixed(1)}" fill="none" stroke="${this.col(o.color || 'muted')}" stroke-width="${this.S.thin}"/>`);
  }
  /* Reserved screen boxes for Plot2D ticks (below the x-axis, left of the y-axis) and axis names,
     plus the live corner pill / Done button (measured, or a phone fallback).
     Halo padding covers the paint-order stroke on figure labels so a tight miss still looks clear. */
  overlayRegions() { return this.p.overlayRegions ? this.p.overlayRegions() : overlayObstacles(this.p.el, this.p.w, this.p.h); }
  axisRegions() {
    if ((this.p.o && this.p.o.axes === false) || !this.p.m) return this.overlayRegions();
    const S = this.S, pl = this.p, [ax, ay] = this.P([0, 0]), L = pl.m.l, R = L + pl.pw, Tp = pl.m.t, Btm = Tp + pl.ph, h = S.arrow, halo = S.tickLabel * 0.4;
    return [
      { kind: 'xBand', x0: L, x1: R, y0: ay - Math.max(S.tick, S.thin * 3), y1: ay + S.tick + S.tickLabel * 1.15 + halo },
      { kind: 'yBand', x0: ax - S.tick - S.tickLabel * 2.4 - halo, x1: ax + Math.max(S.tick, S.thin * 3), y0: Tp, y1: Btm },
      { kind: 'xName', x0: R - h * 0.5 - S.label * 2.2, x1: R + S.label * 0.8, y0: ay - S.label * 2.2, y1: ay + S.tickLabel * 0.4 },
      { kind: 'yName', x0: ax + S.label * 0.2, x1: ax + S.label * 1.8, y0: Tp - S.label * 0.3, y1: Tp + S.label * 1.2 }
    ].concat(this.overlayRegions());
  }
  /* Slide a label off axis ticks, axis names, the live overlay chrome (corner pill / Done),
     earlier labels, and recorded strokes (vector shafts,
     arrowheads, and component legs other than the one this label belongs to). A leg label prefers
     the side of its own segment away from the hypotenuse — below the x-axis leg, past the tick row,
     when the vector points up. If space is tight, the offset shrinks rather than overlapping.
     Opt out with avoidAxes:false. */
  placeLabel(q, box, o) {
    if (o.avoidAxes === false) { this.labels.push(box); return q; }
    const S = this.S, gap = Math.max(S.thin * 2, S.tickLabel * 0.25), slack = S.tickLabel * 0.25;
    const [ax, ay] = this.p.m ? this.P([0, 0]) : [0, 0];
    const origin = q.slice(), b0 = { x0: box.x0 - slack, y0: box.y0 - slack, x1: box.x1 + slack, y1: box.y1 + slack };
    const hitBox = (bb, r) => bb.x1 > r.x0 && bb.x0 < r.x1 && bb.y1 > r.y0 && bb.y0 < r.y1;
    const at = (dx, dy) => ({ x0: b0.x0 + dx, y0: b0.y0 + dy, x1: b0.x1 + dx, y1: b0.y1 + dy });
    const c0 = [(b0.x0 + b0.x1) / 2, (b0.y0 + b0.y1) / 2];
    const probe = o.home || c0;   // home sits on the parent stroke; the offset label may be closer to another leg
    const shafts = this.strokes.filter((s) => s.kind !== 'head');
    let own = null, ownD = Infinity;
    for (const s of shafts) { const d = pointSegDist(probe, s.A, s.B); if (d < ownD) { ownD = d; own = s; } }
    if (own && ownD > S.label * 3 + own.w) own = null;
    const home = o.home ? o.home.slice() : (own ? closestOnSeg(origin, own.A, own.B) : origin.slice());
    let pref = null;
    if (own) {
      const dx = own.B[0] - own.A[0], dy = own.B[1] - own.A[1], L = Math.hypot(dx, dy) || 1, n = [-dy / L, dx / L];
      if (own.kind === 'line') {
        let score = 0;
        for (const s of this.strokes) {
          if (s === own || s.kind === 'head') continue;
          const mid = [(s.A[0] + s.B[0]) / 2, (s.A[1] + s.B[1]) / 2];
          const side = (mid[0] - own.A[0]) * n[0] + (mid[1] - own.A[1]) * n[1], dist = pointSegDist(mid, own.A, own.B) + 1;
          score += (side >= 0 ? 1 : -1) / dist;
        }
        if (Math.abs(score) < 1e-6) {
          const side = (origin[0] - home[0]) * n[0] + (origin[1] - home[1]) * n[1];
          pref = side < 0 ? [-n[0], -n[1]] : n.slice();
        } else pref = score > 0 ? [-n[0], -n[1]] : n.slice();   // opposite the other strokes (away from the hypotenuse)
      } else {
        const side = (origin[0] - home[0]) * n[0] + (origin[1] - home[1]) * n[1];
        pref = side < 0 ? [-n[0], -n[1]] : n.slice();             // vector names keep the side the caller asked for
      }
    }
    const strokeHits = (bb) => this.strokes.filter((s) => segHitsBox(s.A, s.B, bb, s.w / 2 + (s === own ? gap + S.thin : gap)));
    const overlapping = (bb) => this.axisRegions().concat(this.labels).filter((r) => hitBox(bb, r)).concat(strokeHits(bb).map((s) => ({ kind: 'stroke', s })));
    const inPanel = (bb) => {
      if (!this.p.m) return true;
      const L = this.p.m.l, R = L + this.p.pw, Tp = this.p.m.t, Btm = Tp + this.p.ph;
      const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
      if (cx < L - 4 || cx > R + 4 || cy < Tp - 4 || cy > Btm + 4) return false;
      return Math.min(bb.x1, R + 4) - Math.max(bb.x0, L - 4) >= 0.5 * (bb.x1 - bb.x0);
    };
    const keepsSide = (bb) => {
      const c = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
      if (this.p.m) {   // don't tunnel through the axis to the opposite half-plane
        if (home[1] < ay - S.thin && c[1] > ay + S.tick + S.tickLabel * 0.5) return false;
        if (home[1] > ay + S.tick + S.tickLabel && c[1] < ay - S.thin) return false;
        if (home[0] > ax + S.thin && c[0] < ax - S.tick - S.tickLabel * 0.5) return false;
        if (home[0] < ax - S.tick - S.tickLabel && c[0] > ax + S.thin) return false;
      }
      for (const s of shafts) {
        if (s === own) continue;
        const sx = s.B[0] - s.A[0], sy = s.B[1] - s.A[1], L2 = sx * sx + sy * sy || 1;
        const h = sx * (home[1] - s.A[1]) - sy * (home[0] - s.A[0]), k = sx * (c[1] - s.A[1]) - sy * (c[0] - s.A[0]);
        // only reject if we crossed the finite stroke, not the line extended past an arrowhead
        const tC = ((c[0] - s.A[0]) * sx + (c[1] - s.A[1]) * sy) / L2;
        if (h * k < 0 && Math.abs(h) > 2 && Math.abs(k) > 2 && tC >= 0 && tC <= 1) return false;
      }
      return true;
    };
    const clear = (bb) => !overlapping(bb).length && inPanel(bb) && keepsSide(bb);
    let p = origin.slice(), b = { x0: b0.x0, y0: b0.y0, x1: b0.x1, y1: b0.y1 };
    if (pref) {
      const half = 0.5 * (Math.abs(pref[0]) * (b0.x1 - b0.x0) + Math.abs(pref[1]) * (b0.y1 - b0.y0));
      const tMin = (own ? own.w / 2 : 0) + gap + S.thin * 2 + half, t0 = (origin[0] - home[0]) * pref[0] + (origin[1] - home[1]) * pref[1];
      const tMax = Math.max(S.label * 8, S.tick + S.tickLabel * 3, Math.abs(t0) + S.label * 4);
      const poseAtT = (t) => {
        const dest = [home[0] + t * pref[0], home[1] + t * pref[1]];
        return { p: dest, b: at(dest[0] - origin[0], dest[1] - origin[1]), t };
      };
      let chosen = null;
      if (t0 >= tMin && clear(poseAtT(t0).b)) chosen = poseAtT(t0);   // requested offset is already clear — keep it
      else {
        for (let t = tMin; t <= tMax; t += 0.5) if (clear(poseAtT(t).b)) { chosen = poseAtT(t); break; }   // shrink first, then grow just enough
        if (!chosen) for (let t = tMin; t <= tMax; t += 0.5) if (clear(poseAtT(-t).b)) { chosen = poseAtT(-t); break; }
        if (!chosen && own) {   // slide along the parent stroke, keeping a tight perpendicular offset
          const dx = own.B[0] - own.A[0], dy = own.B[1] - own.A[1], L = Math.hypot(dx, dy) || 1, u = [dx / L, dy / L];
          const along = (t, s) => {
            const dest = [home[0] + t * pref[0] + s * u[0], home[1] + t * pref[1] + s * u[1]];
            return { p: dest, b: at(dest[0] - origin[0], dest[1] - origin[1]), t, s };
          };
          const span = Math.abs(pref[0]) * (b0.x1 - b0.x0) + Math.abs(pref[1]) * (b0.y1 - b0.y0);
          outer: for (const sign of [1, -1]) for (const t of [tMin, tMin + S.label, tMin + span]) {
            for (let s = 0; s <= tMax; s += 0.5) {
              const pose = along(sign * t, s); if (clear(pose.b)) { chosen = pose; break outer; }
              if (s) { const pose2 = along(sign * t, -s); if (clear(pose2.b)) { chosen = pose2; break outer; } }
            }
          }
        }
      }
      if (chosen) { p = chosen.p; b = chosen.b; }
    }
    const preferPenalty = (r, dx, dy) => {
      if (pref && dx * pref[0] + dy * pref[1] < -0.01) return 2500;
      if (!pref) {
        if (r.kind === 'xBand' && p[1] <= ay + S.tick + S.tickLabel && dy > 0) return 2500;
        if (r.kind === 'xBand' && p[1] > ay + S.tick + S.tickLabel && dy < 0) return 2500;
        if (r.kind === 'yBand' && p[0] >= ax - S.tick - S.tickLabel && dx < 0) return 2500;
        if (r.kind === 'yBand' && p[0] < ax - S.tick - S.tickLabel && dx > 0) return 2500;
      }
      return 0;
    };
    for (let k = 0; k < 6; k++) {
      const bad = overlapping(b);
      if (!bad.length) break;
      let best = null, bestScore = Infinity;
      for (const r of bad) {
        const cands = [];
        if (r.kind === 'stroke') {
          const s = r.s, dx = s.B[0] - s.A[0], dy = s.B[1] - s.A[1], L = Math.hypot(dx, dy) || 1, n = [-dy / L, dx / L];
          const half = 0.5 * (Math.abs(n[0]) * (b.x1 - b.x0) + Math.abs(n[1]) * (b.y1 - b.y0)), need = half + s.w / 2 + gap;
          const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], dist = (c[0] - s.A[0]) * n[0] + (c[1] - s.A[1]) * n[1];
          cands.push([n[0] * (need - dist), n[1] * (need - dist)], [n[0] * (-need - dist), n[1] * (-need - dist)]);
        } else {
          if (r.kind !== 'yBand') { cands.push([0, r.y0 - gap - b.y1], [0, r.y1 + gap - b.y0]); }
          if (r.kind !== 'xBand') { cands.push([r.x0 - gap - b.x1, 0], [r.x1 + gap - b.x0, 0]); }
        }
        for (const [dx, dy] of cands) {
          if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
          const bb = at((p[0] + dx) - origin[0], (p[1] + dy) - origin[1]);
          if (!inPanel(bb) || !keepsSide(bb)) continue;   // never flee off the panel or through the axis
          const n = overlapping(bb).length, score = n * 1e4 + preferPenalty(r, dx, dy) + Math.hypot(dx, dy);
          if (score < bestScore) { bestScore = score; best = [dx, dy]; }
        }
      }
      if (!best || bestScore >= bad.length * 1e4) break;
      p[0] += best[0]; p[1] += best[1];
      b = at(p[0] - origin[0], p[1] - origin[1]);
    }
    if (pref && overlapping(b).some((r) => r.kind === 'xName' || r.kind === 'yName')) {
      const halfN = 0.5 * (Math.abs(pref[0]) * (b0.x1 - b0.x0) + Math.abs(pref[1]) * (b0.y1 - b0.y0));
      const tFloor = (own ? own.w / 2 : 0) + gap + S.thin * 2 + halfN;
      const tNow = (p[0] - home[0]) * pref[0] + (p[1] - home[1]) * pref[1];
      const dir = tNow >= 0 ? -0.5 : 0.5, tStop = tNow >= 0 ? tFloor : -tFloor;
      for (let t = tNow; (dir < 0 ? t >= tStop : t <= tStop); t += dir) {
        const d = [home[0] + t * pref[0], home[1] + t * pref[1]], bb = at(d[0] - origin[0], d[1] - origin[1]);
        if (clear(bb)) { p = d; b = bb; break; }
      }
    }
    this.labels.push(b);
    return p;
  }
  /* label text at data point a (offset dx, dy in px). Markup: **v** = bold upright vector, _c_ = italic, ^^PQ^^ = over-arrow, ~1 = subscript */
  text(a, str, o = {}) {
    const q = this.P(a);
    return this.textPx([q[0] + (o.dx || 0), q[1] + (o.dy || 0)], str, o.home ? o : Object.assign({}, o, { home: q }));
  }
  textPx(q, str, o = {}) {
    const F = this.T.fonts, size = o.size || this.S.label, color = this.col(o.color || 'ink'), segs = parseMarkup(str);
    let body = '', overW = null, chars = 0, overStart = 0;
    for (const g of segs) {
      const n = g.t.length;
      if (g.over) { overStart = chars; overW = n; }
      const attrs = [g.b ? `font-weight="${this.weight}"` : '', g.i ? 'font-style="italic"' : '', g.sub ? `baseline-shift="sub" font-size="${(size * 0.75).toFixed(1)}"` : ''].join(' ');
      body += `<tspan ${attrs}>${esc(g.t)}</tspan>`; chars += g.sub ? n * 0.75 : n;
    }
    const anchor = o.anchor || 'middle', em = size * 0.56, totalW = chars * em;
    this.pending.push({ q: q.slice(), o, size, color, segs, body, overW, overStart, anchor, em, totalW, chars });
    return this;
  }
  /* Place deferred labels after every stroke has been recorded, so a leg label can see the hypotenuse. */
  flushLabels() {
    const F = this.T.fonts;
    for (const L of this.pending) {
      let q = L.q; const { o, size, color, body, overW, overStart, anchor, em, totalW, chars } = L;
      const boxW = chars * size * 0.42, left = q[0] - (anchor === 'middle' ? boxW / 2 : anchor === 'end' ? boxW : 0);
      q = this.placeLabel(q, { x0: left, y0: q[1] - size / 2, x1: left + boxW, y1: q[1] + size / 2 }, o);
      let s = `<text x="${q[0].toFixed(1)}" y="${q[1].toFixed(1)}" text-anchor="${anchor}" dominant-baseline="central" font-family='${F.math || F.family}' font-size="${size}" fill="${color}" paint-order="stroke" stroke="${this.C.bg}" stroke-width="${(size / 4).toFixed(1)}" stroke-linejoin="round">${body}</text>`;
      if (overW) {
        const x0 = q[0] - (anchor === 'middle' ? totalW / 2 : anchor === 'end' ? totalW : 0) + overStart * em, x1 = x0 + overW * em, y = q[1] - size * 0.72, h = size * 0.18;
        s += `<path d="M${x0.toFixed(1)} ${y.toFixed(1)}H${x1.toFixed(1)}M${(x1 - h * 1.6).toFixed(1)} ${(y - h).toFixed(1)}L${x1.toFixed(1)} ${y.toFixed(1)}L${(x1 - h * 1.6).toFixed(1)} ${(y + h).toFixed(1)}" fill="none" stroke="${color}" stroke-width="${this.S.thin}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      this.push(o.opacity != null ? `<g opacity="${o.opacity}">${s}</g>` : s);
    }
    this.pending = [];
  }
}
function parseMarkup(str) {
  const out = []; const re = /\*\*(.+?)\*\*|_(.+?)_|\^\^(.+?)\^\^|~(\S+)/g; let k = 0, m;
  while ((m = re.exec(str))) {
    if (m.index > k) out.push({ t: str.slice(k, m.index) });
    if (m[1] != null) out.push({ t: m[1], b: true }); else if (m[2] != null) out.push({ t: m[2], i: true });
    else if (m[3] != null) out.push({ t: m[3], over: true, i: false }); else out.push({ t: m[4], sub: true });
    k = re.lastIndex;
  }
  if (k < str.length) out.push({ t: str.slice(k) });
  return out;
}

/* readout HTML helpers */
export const H = {
  v: (name, key) => `<span class="fv-vec fv-${key || 'ink'}">${esc(name)}</span>`,                 // bold upright vector name
  over: (name, key) => `<span class="fv-ovr fv-${key || 'ink'}"><i>${esc(name)}</i></span>`,         // PQ with an over-bar arrow line
  i: (s) => `<i>${esc(s)}</i>`,
  c: (x, d) => fmt(x, d),
  comp: (a, d) => `⟨${fmt(a[0], d)}, ${fmt(a[1], d)}⟩`,
  row: (html) => `<span class="fv-row">${html}</span>`,
  note: (html) => `<span class="fv-note">${html}</span>`,
  esc
};

/* runtime-only extras read from tokens that theme.css may not define yet (see VEC_TOKENS) */
function readExtras(el, T) {
  const cs = el && typeof getComputedStyle !== 'undefined' ? getComputedStyle(el) : null, get = (n) => (cs ? cs.getPropertyValue(n).trim() : '');
  const chain = (n) => { for (const t of [n, ...VEC_TOKENS[n]]) { const v = get(t); if (v) return v; } return ''; };
  const go = parseFloat(chain('--fig-ghost-opacity')); const dash = chain('--fig-dash').split(/[\s,]+/).map(Number).filter((x) => x > 0);
  return { ghostOpacity: isFinite(go) ? go : T.A.region, dash: dash.length ? dash : [3, 2], weight: chain('--fig-vector-font-weight') || 'bold' };
}

/* enable/disable a control's inputs (the controls library has no API for this yet; see report) */
export function setControlEnabled(ctx, name, on) {
  return ctx.setControlEnabled(name, on);
}
/* derived locators: set each named locator to its computed position when it differs */
export function syncLocators(ctx, state, I, expect) {
  I.expect = Object.assign({}, I.expect || {}, expect);
  for (const [n, p] of Object.entries(expect)) if (!same(state[n], p, 1e-9)) ctx.setControl(n, p.slice());
}
export const edited = (state, I, n) => !!(I.expect && I.expect[n] && !same(state[n], I.expect[n], 1e-9));

export function vectorFigure(cfg) {
  const controls = [...cfg.controls, resetControl()];
  const panels = cfg.panels.map((p) => ({ name: p.name, kind: 'svg', label: p.label }));
  return {
    alt: cfg.alt, fallback: cfg.fallback, tapToInteract: cfg.tapToInteract, controls, panels,
    init(ctx) {
      ensureVecCSS();
      const I = setInst(ctx, { first: true, model: null, timers: [], cfg });
      I.col = (n) => (cfg.colors && cfg.colors[n]) || n;
      lifecycle(ctx, I, (I) => {
        I.extra = readExtras(ctx.el, I.T); const views = {};
        for (const p of cfg.panels) views[p.name] = new VecPanel(ctx.panels[p.name].el,
          { x: p.x, y: p.y, label: p.label || cfg.alt, axes: p.axes, axisLabels: p.axisLabels, onChange: () => ctx.requestRender() }, I.T);
        return views;
      });
      if (cfg.setup) cfg.setup(I, ctx);
    },
    render(state, ctx) {
      const I = getInst(ctx); if (!I) return;
      if (themeChanged(state)) I.retheme();
      handleReset(state, ...Object.values(I.views));
      const fresh = I.model == null || (state.changed && state.changed.has('reset'));
      if (cfg.model) cfg.model(state, I, ctx, fresh); else I.model = I.model || {};
      for (const p of cfg.panels) {
        const v = I.views[p.name]; if (!v) continue;
        if (p.fit) { const r = p.fit(state, I); if (r && (!same(r.x, v.home.x, 1e-6) || !same(r.y, v.home.y, 1e-6))) v.setRange(r.x, r.y); }
        v.setReadout(cfg.readout ? cfg.readout(state, I, p.name) : '');
        v.layers = [(pp) => { const D = new Draw(pp, I.T, I.extra); if (p.grid !== false) D.grid(p.grid || 1); cfg.draw(D, state, I, p.name); return D.out(); }];
        v.render();
      }
      I.first = false;
    },
    dispose(ctx) {
      const I = getInst(ctx); if (!I) return;
      for (const t of I.timers) clearInterval(t); I.timers = [];
      if (cfg.teardown) cfg.teardown(I);
      for (const v of Object.values(I.views)) v && v.dispose();
      dropInst(ctx);
    }
  };
}
