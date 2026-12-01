/* Plot2D: one SVG panel with equal-aspect data axes, grid, ticks; drag = pan, tap -> o.onTap(dataPoint);
   pinch / ctrl-wheel zoom; double-tap reset. Layer functions return SVG markup strings built with the helpers.
   Draw order: grid, this.layers (data, clipped), axes and ticks, then the top layer: tick labels and axis names with a --fig-bg
   halo, then this.overlays (optional, unclipped). */
import { attachGestures } from './gestures.js';
import { ticks, fmt, clamp } from './grid.js';
import { ensureCSS } from './css.js';
import { overlayObstacles, watchOverlayChrome } from './chrome.js';
const NS = 'http://www.w3.org/2000/svg';
let uid = 0;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export class Plot2D {
  /* o: { x:[a,b], y:[a,b], equal:true, grid:false, axisLabels:['x','y'], axisColors, label, onChange, onTap } */
  constructor(el, o, T) {
    ensureCSS(T);
    this.el = el; this.o = o; this.T = T; this.C = T.C; el.classList.add('fl-panel'); this.id = 'flp' + (++uid);
    this.svg = document.createElementNS(NS, 'svg'); this.svg.setAttribute('class', 'fl-svg'); this.svg.setAttribute('tabindex', '0');
    this.svg.setAttribute('role', 'img'); if (o.label) this.svg.setAttribute('aria-label', o.label);
    this.readout = document.createElement('div'); this.readout.className = 'fl-readout'; this.readout.setAttribute('aria-live', 'polite');
    el.append(this.svg, this.readout);
    this.layers = []; this.overlays = []; this.w = 300; this.h = 200;
    this.setRange(o.x, o.y);
    this.detach = attachGestures(this.svg, {
      onDrag: (dx, dy) => this.pan(dx, dy), onTap: (p) => { if (this.o.onTap && this.m) this.o.onTap(this.toData(p)); },
      onZoom: (f, c) => this.zoomBy(f, c), onDoubleTap: () => this.reset(), onKey: (dx, dy) => this.pan(-dx * 20, -dy * 20)
    });
    this._unwatch = watchOverlayChrome(this.el, () => this.changed());
  }
  /* Live corner pill / Done button (and any other overlaid panel button) in plot coordinates.
     Cached for one render; cleared at the start of render(). */
  overlayRegions() {
    if (!this._overlayBoxes) this._overlayBoxes = overlayObstacles(this.el, this.w, this.h);
    return this._overlayBoxes;
  }
  /* Nudge a text anchor (px) off overlay chrome. hideIfStuck: hide tick labels that cannot move; names stay. */
  nudgeText(x, y, str, size, anchor, hideIfStuck) {
    const boxes = this.overlayRegions(); if (!boxes.length) return { x, y, hide: false };
    const w = Math.max(size, String(str).length * size * 0.56), h = size;
    const boxAt = (x, y) => { const x0 = anchor === 'end' ? x - w : anchor === 'start' || anchor === 'left' ? x : x - w / 2;
      return { x0, y0: y - h / 2, x1: x0 + w, y1: y + h / 2 }; };
    const hit = (b) => boxes.some((r) => b.x1 > r.x0 && b.x0 < r.x1 && b.y1 > r.y0 && b.y0 < r.y1);
    if (!hit(boxAt(x, y))) return { x, y, hide: false };
    const tries = [];
    for (const s of [1, 1.6, 2.4]) {
      const dx = w * s * 0.55, dy = h * s * 0.9;
      for (const [ax, ay] of [[0, -1], [-1, 0], [0, 1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) tries.push([ax * dx, ay * dy]);
    }
    for (const [dx, dy] of tries) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx > this.w || ny > this.h) continue;
      if (!hit(boxAt(nx, ny))) return { x: nx, y: ny, hide: false };
    }
    return { x, y, hide: !!hideIfStuck };
  }
  setRange(x, y) { this.home = { x: x.slice(), y: y.slice() }; this.vr = { x: x.slice(), y: y.slice() }; }
  changed() { this.o.onChange && this.o.onChange(); }
  reset() { this.vr = { x: this.home.x.slice(), y: this.home.y.slice() }; this.changed(); }
  zoomBy(f, c) {
    const d = c ? this.toData(c) : [(this.vr.x[0] + this.vr.x[1]) / 2, (this.vr.y[0] + this.vr.y[1]) / 2], s = 1 / f;
    const hx = this.home.x[1] - this.home.x[0], nx = (this.vr.x[1] - this.vr.x[0]) * s; if (nx < hx * 0.15 || nx > hx * 6) return;
    this.vr.x = [d[0] - (d[0] - this.vr.x[0]) * s, d[0] + (this.vr.x[1] - d[0]) * s];
    this.vr.y = [d[1] - (d[1] - this.vr.y[0]) * s, d[1] + (this.vr.y[1] - d[1]) * s]; this.changed();
  }
  pan(dx, dy) {
    const sx = (this.X[1] - this.X[0]) / this.pw, sy = (this.Y[1] - this.Y[0]) / this.ph;
    this.vr.x = this.vr.x.map((v) => v - dx * sx); this.vr.y = this.vr.y.map((v) => v + dy * sy); this.changed();
  }
  resize(w, h) { this.w = Math.max(10, w); this.h = Math.max(10, h); }
  fit() {
    // margins follow the tick and label tokens so larger type never clips
    const S = this.T.S, top = this.readout.innerHTML ? this.readout.offsetHeight + S.tick : S.tickLabel;
    const m = { l: S.tick + S.tickLabel * 3, r: S.tickLabel, t: Math.max(S.tickLabel, top), b: S.tick + S.tickLabel * 2 };
    let X = this.vr.x.slice(), Y = this.vr.y.slice(); const pw = this.w - m.l - m.r, ph = this.h - m.t - m.b;
    if (this.o.equal !== false) {
      const s = Math.min(pw / (X[1] - X[0]), ph / (Y[1] - Y[0])), cx = (X[0] + X[1]) / 2, cy = (Y[0] + Y[1]) / 2;
      X = [cx - pw / s / 2, cx + pw / s / 2]; Y = [cy - ph / s / 2, cy + ph / s / 2];
    }
    Object.assign(this, { X, Y, m, pw, ph });
  }
  px(x, y) { return [this.m.l + (x - this.X[0]) / (this.X[1] - this.X[0]) * this.pw, this.m.t + (this.Y[1] - y) / (this.Y[1] - this.Y[0]) * this.ph]; }
  toData(p) { return [this.X[0] + (p[0] - this.m.l) / this.pw * (this.X[1] - this.X[0]), this.Y[1] - (p[1] - this.m.t) / this.ph * (this.Y[1] - this.Y[0])]; }
  project(p) { return this.m ? this.px(p[0], p[1]) : null; }
  unproject(px, py) { return this.m ? this.toData([px, py]) : null; }
  /* ---- markup helpers (data coordinates). Widths/sizes default to theme tokens; pass a token value to override. ---- */
  d(pts, close) { let s = ''; for (let k = 0; k < pts.length; k++) { const q = this.px(pts[k][0], pts[k][1]); s += (k ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1); } return close ? s + 'Z' : s; }
  path(pts, s = {}) { return `<path d="${this.d(pts, s.close)}" fill="${s.fill || 'none'}" ${s.fillOpacity != null ? `fill-opacity="${s.fillOpacity}"` : ''} stroke="${s.stroke || 'none'}" stroke-width="${s.width != null ? s.width : this.T.S.line}" ${s.opacity != null ? `stroke-opacity="${s.opacity}"` : ''} stroke-linejoin="round" stroke-linecap="round"/>`; }
  segs(segs, s = {}) { let d = ''; for (const g of segs) { const a = this.px(g[0][0], g[0][1]), b = this.px(g[1][0], g[1][1]); d += `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`; } return `<path d="${d}" fill="none" stroke="${s.stroke}" stroke-width="${s.width != null ? s.width : this.T.S.line}" stroke-linecap="round"/>`; }
  multi(polys, s = {}) { return `<path d="${polys.map((p) => this.d(p, true)).join('')}" fill="${s.fill}" fill-rule="nonzero" ${s.fillOpacity != null ? `fill-opacity="${s.fillOpacity}"` : ''} stroke="none"/>`; }
  /* arrow with a head of length --fig-arrow-size (width = length, same shape as the 3D heads) */
  arrow(a, b, color, width = this.T.S.thin, head = this.T.S.arrow) {
    const A = this.px(a[0], a[1]), B = this.px(b[0], b[1]), dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy); if (L < 0.5) return '';
    const hl = Math.min(head, L * 0.6), ux = dx / L, uy = dy / L, hw = hl * 0.5, e = [B[0] - ux * hl * 0.7, B[1] - uy * hl * 0.7];
    return `<path d="M${A[0].toFixed(1)} ${A[1].toFixed(1)}L${e[0].toFixed(1)} ${e[1].toFixed(1)}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>` +
      `<path d="M${B[0].toFixed(1)} ${B[1].toFixed(1)}L${(B[0] - ux * hl - uy * hw).toFixed(1)} ${(B[1] - uy * hl + ux * hw).toFixed(1)}L${(B[0] - ux * hl + uy * hw).toFixed(1)} ${(B[1] - uy * hl - ux * hw).toFixed(1)}Z" fill="${color}"/>`;
  }
  /* dot of diameter --fig-point-size */
  dot(x, y, s = {}) { const q = this.px(x, y), S = this.T.S; return `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${((s.size || S.point) - S.thin) / 2}" fill="${s.color || this.C.point}" stroke="${this.C.bg}" stroke-width="${S.thin}"/>`; }
  text(x, y, str, s = {}) {
    const q = this.px(x, y), F = this.T.fonts, size = s.size || this.T.S.label, anchor = s.anchor || 'middle';
    let px = q[0] + (s.dx || 0), py = q[1] + (s.dy || 0);
    if (s.avoidOverlay !== false) { const p = this.nudgeText(px, py, str, size, anchor, false); px = p.x; py = p.y; }
    return `<text x="${px.toFixed(1)}" y="${py.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="central" font-family='${s.math ? F.math : F.family}' font-style="${s.math ? 'italic' : 'normal'}" font-size="${size}" fill="${s.color || this.C.ink}" paint-order="stroke" stroke="${this.C.bg}" stroke-width="${size / 4}" stroke-linejoin="round">${esc(str)}</text>`;
  }
  render() {
    this._overlayBoxes = null;
    this.fit();
    if (this.pw < 20 || this.ph < 20) { this.svg.innerHTML = ''; return; }
    const C = this.C, F = this.T.fonts, S = this.T.S, A = this.T.A, X = this.X, Y = this.Y, m = this.m, out = [];
    const L = m.l, R = m.l + this.pw, Tp = m.t, B = m.t + this.ph;
    const tx = ticks(X[0], X[1], Math.max(3, Math.round(this.pw / (S.tickLabel * 6)))), ty = ticks(Y[0], Y[1], Math.max(3, Math.round(this.ph / (S.tickLabel * 5))));
    out.push(`<defs><clipPath id="${this.id}c"><rect x="${L}" y="${Tp}" width="${this.pw}" height="${this.ph}"/></clipPath></defs><g clip-path="url(#${this.id}c)">`);
    if (this.o.grid) {   // optional ("show grids"); off by default, as in the style reference
      let g = ''; for (const v of tx) { const a = this.px(v, 0)[0]; g += `M${a.toFixed(1)} ${Tp}V${B}`; }
      for (const v of ty) { const a = this.px(0, v)[1]; g += `M${L} ${a.toFixed(1)}H${R}`; }
      out.push(`<path d="${g}" stroke="${C.grid}" stroke-opacity="${A.grid}" stroke-width="${S.thin}"/>`);
    }
    for (const fn of this.layers) out.push(fn(this));
    out.push('</g>');
    // axes (no frame): through the origin when it is in view, otherwise along the bottom / left edge; arrowheads at the positive ends
    const ax = X[0] < 0 && X[1] > 0 ? this.px(0, 0)[0] : L, ay = Y[0] < 0 && Y[1] > 0 ? this.px(0, 0)[1] : B, h = S.arrow, w = h / 2;
    out.push(`<path d="M${L} ${ay.toFixed(1)}H${R - h * 0.7}M${ax.toFixed(1)} ${B}V${Tp + h * 0.7}" stroke="${C.axes}" stroke-width="${S.axes}" fill="none"/>`,
      `<path d="M${R} ${ay.toFixed(1)}l${-h} ${-w}v${2 * w}ZM${ax.toFixed(1)} ${Tp}l${-w} ${h}h${2 * w}Z" fill="${C.axes}"/>`);
    // ticks (length --fig-tick-size) on the axes, labels beside them. Tick labels and axis names go in a TOP layer, after all data,
    // with a --fig-bg halo (paint-order: stroke) at least as wide as the thickest data line, so contours / curves / fills never cover them.
    const inX = (a) => a > L + S.tickLabel && a < R - h * 2, inY = (a) => a > Tp + h * 2 && a < B - S.tickLabel * 0.5;
    let tk = '', lbl = '';
    const halo = Math.max(S.tickLabel / 3, (S.contour || S.line) * 1.5, S.line * 1.5);
    const tick = (x, y, s, anchor) => { const p = this.nudgeText(x, y, s, S.tickLabel, anchor, true); if (p.hide) return '';
      return `<text x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="central" font-family='${F.family}' font-size="${S.tickLabel}" fill="${C.muted}" paint-order="stroke" stroke="${C.bg}" stroke-width="${halo.toFixed(2)}" stroke-linejoin="round">${s}</text>`; };
    for (const v of tx) { const a = this.px(v, 0)[0]; if (!inX(a) || Math.abs(a - ax) < 1) continue; tk += `M${a.toFixed(1)} ${(ay - S.tick / 2).toFixed(1)}v${S.tick}`; lbl += tick(a, ay + S.tick + S.tickLabel * 0.6, fmt(v), 'middle'); }
    for (const v of ty) { const a = this.px(0, v)[1]; if (!inY(a) || Math.abs(a - ay) < 1) continue; tk += `M${(ax - S.tick / 2).toFixed(1)} ${a.toFixed(1)}h${S.tick}`; lbl += tick(ax - S.tick - S.tickLabel * 0.3, a, fmt(v), 'end'); }
    out.push(`<path d="${tk}" stroke="${C.axes}" stroke-width="${S.axes}"/>`);
    const names = this.o.axisLabels || ['x', 'y'], cols = this.o.axisColors || [C.axis_x, C.axis_y];
    const lab = (x, y, s, col, anchor) => { const p = this.nudgeText(x, y, s, S.label, anchor, false);
      return `<text x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="central" font-family='${F.math}' font-style="italic" font-size="${S.label}" fill="${col}" paint-order="stroke" stroke="${C.bg}" stroke-width="${Math.max(S.label / 4, halo).toFixed(2)}" stroke-linejoin="round">${esc(s)}</text>`; };
    out.push(`<g class="fl-ticklabels">${lbl}${lab(R - h * 0.5, ay - S.label, names[0], cols[0], 'end')}${lab(ax + S.label * 0.6, Tp + S.label * 0.5, names[1], cols[1], 'start')}</g>`);
    for (const fn of this.overlays || []) out.push(fn(this));      // optional: figure markup that must sit above the tick labels
    this.svg.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`); this.svg.setAttribute('width', this.w); this.svg.setAttribute('height', this.h);
    this.svg.innerHTML = out.join('');
  }
  setReadout(html) { if (this.readout._h !== html) { this.readout.innerHTML = html || ''; this.readout._h = html; } }
  dispose() { this._unwatch && this._unwatch(); this.detach && this.detach(); this.svg.remove(); this.readout.remove(); }
}
