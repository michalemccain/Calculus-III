/* slider2d: a 2D locator pane (Mathematica's Slider2D). Drag or tap anywhere in the pad.
   { type:'slider2d', name, label, init:[x,y], min:[x0,y0]=[-1,-1], max:[x1,y1]=[1,1], step: s | [sx,sy] (default range/50), format?(v, state) }
   Keys: arrows move by step (Shift ×10), PageUp/PageDown move y by 10 steps, Home/End jump x to min/max. */
import { TB, h, clamp, snap } from './_core.js';

TB.registerControl('slider2d', {
  create(el, o, api) {
    const min = o.min || [-1, -1], max = o.max || [1, 1];
    const st = Array.isArray(o.step) ? o.step : [o.step || (max[0] - min[0]) / 50, o.step || (max[1] - min[1]) / 50];
    Object.assign(this, { min, max, st, api });
    this.v = [clamp(+(o.init || [0, 0])[0], min[0], max[0]), clamp(+(o.init || [0, 0])[1], min[1], max[1])];
    const labId = api.uid('lab'), outId = api.uid('out');
    this.thumb = h('span', { class: 'tb-pad__thumb', 'aria-hidden': 'true' });
    this.hline = h('span', { class: 'tb-pad__h', 'aria-hidden': 'true' }); this.vline = h('span', { class: 'tb-pad__v', 'aria-hidden': 'true' });
    this.pad = h('div', { class: 'tb-pad tb-target', role: 'slider', tabindex: '0', 'aria-roledescription': '2D slider', 'aria-labelledby': labId,
      'aria-describedby': outId }, this.hline, this.vline, this.thumb);
    this.out = h('output', { class: 'tb-readout', id: outId });
    el.append(h('div', { class: 'tb-ctrl__head' }, h('span', { class: 'tb-ctrl__label', id: labId, text: o.label }), this.out), this.pad);
    const at = (e) => {
      const r = this.pad.getBoundingClientRect();
      const fx = clamp((e.clientX - r.left) / r.width, 0, 1), fy = clamp((e.clientY - r.top) / r.height, 0, 1);
      this.commit([min[0] + fx * (max[0] - min[0]), max[1] - fy * (max[1] - min[1])]);
    };
    let dragging = null;
    this.pad.addEventListener('pointerdown', (e) => { if (e.button > 0) return; dragging = e.pointerId; this.pad.setPointerCapture(e.pointerId); this.pad.classList.add('is-dragging'); e.preventDefault(); this.pad.focus({ preventScroll: true }); at(e); });
    this.pad.addEventListener('pointermove', (e) => { if (dragging === e.pointerId) { e.preventDefault(); at(e); } });
    const end = (e) => { if (dragging === e.pointerId) { dragging = null; this.pad.classList.remove('is-dragging'); } };
    this.pad.addEventListener('pointerup', end); this.pad.addEventListener('pointercancel', end);
    this.pad.addEventListener('keydown', (e) => {
      const k = e.shiftKey ? 10 : 1, [x, y] = this.v;
      const n = { ArrowLeft: [x - st[0] * k, y], ArrowRight: [x + st[0] * k, y], ArrowUp: [x, y + st[1] * k], ArrowDown: [x, y - st[1] * k],
        PageUp: [x, y + st[1] * 10], PageDown: [x, y - st[1] * 10], Home: [min[0], y], End: [max[0], y] }[e.key];
      if (!n) return; e.preventDefault(); this.commit(n);
    });
    this.sync();
  },
  commit(p) {
    const v = [clamp(snap(p[0], this.st[0], this.min[0]), this.min[0], this.max[0]), clamp(snap(p[1], this.st[1], this.min[1]), this.min[1], this.max[1])];
    if (v[0] === this.v[0] && v[1] === this.v[1]) return;
    this.v = v; this.sync(); this.api.emit(v.slice());
  },
  sync() {
    const fx = (this.v[0] - this.min[0]) / (this.max[0] - this.min[0]), fy = (this.max[1] - this.v[1]) / (this.max[1] - this.min[1]);
    this.thumb.style.left = this.vline.style.left = (fx * 100).toFixed(2) + '%';
    this.thumb.style.top = this.hline.style.top = (fy * 100).toFixed(2) + '%';
    const f0 = this.api.format(this.v.slice());
    TB.utils.setReadout(this.out, f0); this.pad.setAttribute('aria-valuetext', TB.utils.readoutText(f0));
  },
  refresh() { this.sync(); },
  get() { return this.v.slice(); },
  set(v) { this.v = [clamp(+v[0], this.min[0], this.max[0]), clamp(+v[1], this.min[1], this.max[1])]; this.sync(); }
});
