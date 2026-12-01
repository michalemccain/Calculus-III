/* locator: draggable point(s) drawn on a plot panel (Mathematica's Locator).
   { type:'locator', name, label, init:[x,y] | [[x,y], [x,y], …], panel:'name' | panels:['a','b'] (default: first panel),
     min?:[x0,y0], max?:[x1,y1], step?: s | [sx,sy] (keyboard nudge), snap?: s | [sx,sy],
     constrain?(point, state, index) -> point, format?(value, state) -> string | {tex, text}, row=true (show a readout row),
     color?: '--token-name' | ['--a', '--b', …] (handle color per point, a theme token name such as '--fig-vector-u') }
   Value: one point [x,y] (or [x,y,z]), or an array of points when init is an array of points.
   Placement uses the panel's projection: ctx.registerProjection(panel, { project(p) -> [px,py], unproject(px,py) -> p }).
   With no registered projection, a 2D panel maps min..max linearly onto the panel (y up).
   WebGL panels: the figure's projection maps the point onto its 3D plot, so dragging follows the surface/plane.
   The 44×44 px handle stays draggable even in touch scroll mode. Keys: arrows nudge (Shift ×10), Home returns to init. */
import { TB, h, clamp, snap, clone, same } from './_core.js';

TB.registerControl('locator', {
  create(el, o, api) {
    this.multi = Array.isArray(o.init && o.init[0]);
    this.pts = this.multi ? clone(o.init) : [clone(o.init || [0, 0])];
    this.min = o.min || null; this.max = o.max || null;
    const span = this.min && this.max ? [this.max[0] - this.min[0], this.max[1] - this.min[1]] : [2, 2];
    this.st = Array.isArray(o.step) ? o.step : [o.step || span[0] / 50, o.step || span[1] / 50];
    this.o = o; this.api = api;
    this.panelNames = o.panels || (o.panel ? [o.panel] : api.panelNames().slice(0, 1));
    this.handles = [];
    const outId = api.uid('out');
    this.out = h('output', { class: 'tb-readout', id: outId, 'aria-live': 'off' });
    el.append(h('div', { class: 'tb-ctrl__head' }, h('span', { class: 'tb-ctrl__label', text: o.label }), this.out),
      h('p', { class: 'tb-ctrl__hint', text: this.pts.length > 1 ? 'Drag the points on the plot.' : 'Drag the point on the plot.' }));
    if (o.row === false) el.hidden = true;
    this.build();
    api.onRender(() => this.place());
    api.onLayout(() => this.place());
    api.onLive(() => this.place());
    this.sync();
  },
  build() {
    for (const hd of this.handles) hd.el.remove();
    this.handles = [];
    for (const pn of this.panelNames) {
      const P = this.api.panel(pn); if (!P) { console.warn(`[tb-controls] locator "${this.o.name}": no panel "${pn}"`); continue; }
      this.pts.forEach((_, i) => {
        const el = h('div', { class: 'tb-locator tb-target', role: 'slider', tabindex: '0', 'aria-roledescription': 'draggable point',
          'aria-label': this.pts.length > 1 ? `${this.o.label}, point ${i + 1}` : this.o.label, 'data-locator': this.o.name, 'data-index': String(i), 'data-panel': pn },
          h('span', { class: 'tb-locator__dot', 'aria-hidden': 'true' }));
        el.hidden = true;
        const col = Array.isArray(this.o.color) ? this.o.color[i] : this.o.color;
        const tok = col && TB.utils.tokenColorAttr(col);
        if (tok) el.dataset.tbColor = tok;
        if (this.disabled) { el.classList.add('is-disabled'); el.setAttribute('aria-disabled', 'true'); el.dataset.tbTabindex = '0'; el.setAttribute('tabindex', '-1'); }
        P.wrap.append(el);
        const hd = { el, pn, i };
        this.wire(hd);
        this.handles.push(hd);
      });
    }
  },
  proj(pn) {
    const reg = this.api.projection(pn); if (reg) return reg;
    const P = this.api.panel(pn); if (!P) return null;
    const min = this.min || [-1, -1], max = this.max || [1, 1];
    return {
      project: (p) => { const W = P.el.clientWidth, H = P.el.clientHeight; return [(p[0] - min[0]) / (max[0] - min[0]) * W, (max[1] - p[1]) / (max[1] - min[1]) * H]; },
      unproject: (x, y) => { const W = P.el.clientWidth, H = P.el.clientHeight; return [min[0] + x / W * (max[0] - min[0]), max[1] - y / H * (max[1] - min[1])]; }
    };
  },
  fix(p, i) {
    p = p.slice(0, Math.max(2, (this.pts[i] || p).length));
    const sn = this.o.snap;
    if (typeof sn === 'number' || Array.isArray(sn)) { const s = Array.isArray(sn) ? sn : [sn, sn, sn]; p = p.map((x, k) => snap(x, s[k] || s[0])); }
    if (this.min && this.max) p = p.map((x, k) => (k < 2 ? clamp(x, this.min[k], this.max[k]) : x));
    if (typeof this.o.constrain === 'function') { const c = this.o.constrain(p.slice(), this.api.state(), i); if (c) p = c.slice(); }
    return p;
  },
  move(i, p) {
    p = this.fix(p, i);
    if (same(p, this.pts[i])) return;
    this.pts[i] = p; this.sync(); this.place(); this.api.emit(this.get());
  },
  wire(hd) {
    const { el } = hd;
    let grab = null;
    const local = (e) => { const r = this.api.panel(hd.pn).el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || this.disabled) return;
      const q = this.proj(hd.pn) && this.proj(hd.pn).project(this.pts[hd.i]); if (!q) return;
      const p = local(e); grab = { id: e.pointerId, dx: q[0] - p[0], dy: q[1] - p[1] };
      el.setPointerCapture(e.pointerId); el.classList.add('is-dragging'); el.focus({ preventScroll: true });
      e.preventDefault(); e.stopPropagation();
    });
    el.addEventListener('pointermove', (e) => {
      if (!grab || grab.id !== e.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      const P = this.proj(hd.pn), p = local(e), v = P && P.unproject(p[0] + grab.dx, p[1] + grab.dy);
      if (v && v.every((x) => isFinite(x))) this.move(hd.i, v);
    });
    const end = (e) => { if (grab && grab.id === e.pointerId) { grab = null; el.classList.remove('is-dragging'); } };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      if (this.disabled) return;
      const k = e.shiftKey ? 10 : 1, p = this.pts[hd.i].slice();
      if (e.key === 'Home') { e.preventDefault(); const init = this.multi ? this.o.init[hd.i] : this.o.init; this.move(hd.i, init.slice()); return; }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d) return; e.preventDefault(); e.stopPropagation();
      p[0] += d[0] * this.st[0] * k; p[1] += d[1] * this.st[1] * k; this.move(hd.i, p);
    });
  },
  place() {
    for (const hd of this.handles) {
      const P = this.api.isLive() && this.proj(hd.pn), q = P && P.project(this.pts[hd.i]);
      const box = this.api.panel(hd.pn).el;
      if (!q || !isFinite(q[0]) || !isFinite(q[1]) || q[0] < -2 || q[1] < -2 || q[0] > box.clientWidth + 2 || q[1] > box.clientHeight + 2) { hd.el.hidden = true; continue; }
      hd.el.hidden = false;
      hd.el.style.transform = `translate(${q[0].toFixed(1)}px, ${q[1].toFixed(1)}px)`;
      hd.el.setAttribute('aria-valuetext', this.api.formatText(this.pts[hd.i], (v) => `(${v.map((x) => TB.utils.fmtNumber(x, 2)).join(', ')})`));
    }
  },
  sync() {
    const v = this.get();
    TB.utils.setReadout(this.out, this.api.format(v, () => this.pts.map((p) => `(${p.map((x) => TB.utils.fmtNumber(x, 2)).join(', ')})`).join('  ')));
  },
  refresh() { this.sync(); },
  setEnabled(on) { this.disabled = !on; for (const hd of this.handles) if (!on) hd.el.classList.remove('is-dragging'); },
  get() { return this.multi ? clone(this.pts) : this.pts[0].slice(); },
  set(v) { this.pts = this.multi ? clone(v) : [v.slice()]; if (this.handles.length !== this.pts.length * this.panelNames.length) this.build(); this.sync(); this.place(); }
});
