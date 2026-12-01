/* animator: a value that plays from min to max (Mathematica's Animator), with a scrub track,
   play/pause, step back, step forward, a speed menu and a loop mode button.
   { type:'animator', name, label, init=min, min=0, max=1, step=(max-min)/50 (step buttons and arrow keys),
     duration=6 (seconds per sweep at 1×), speed=1, speeds=[0.25,0.5,1,2,4], loop:'repeat'|'bounce'|'once' (default 'repeat'),
     playing=false (autoplay; ignored when the reader prefers reduced motion), format?(v, state) }
   While playing: state.time = seconds of playback (scaled by speed); animation ticks do NOT add the name to
   state.changed (so heavy work keyed on state.changed is skipped); steps, scrubbing and reset do.
   Pauses while the figure is offscreen or disposed and resumes when it returns. */
import { TB, h, icon, clamp, snap } from './_core.js';
import { stepKeys } from './slider.js';

const LOOPS = ['repeat', 'bounce', 'once'];
const LOOP_TEXT = { repeat: 'Loop: repeat', bounce: 'Loop: back and forth', once: 'Loop: play once' };

TB.registerControl('animator', {
  create(el, o, api) {
    const min = +(o.min ?? 0), max = +(o.max ?? 1), step = +(o.step || (max - min) / 50);
    Object.assign(this, { min, max, step, api, o });
    this.cfg = { min, max, step, pageStep: step * 10 };
    this.v = clamp(+(o.init ?? min), min, max);
    this.dir = 1; this.loop = LOOPS.includes(o.loop) ? o.loop : 'repeat';
    this.speeds = o.speeds || [0.25, 0.5, 1, 2, 4];
    this.speed = o.speed || 1; this.duration = +(o.duration || 6);
    this.playing = false; this.suspended = false; this.time = 0; this.raf = 0;
    const id = api.uid('range'), outId = api.uid('out');
    this.out = h('output', { class: 'tb-readout', id: outId, for: id });
    this.range = h('input', { type: 'range', id, class: 'tb-range tb-target', min, max, step: 'any', value: this.v, 'aria-describedby': outId });
    const btn = (cls, ic, label) => { const b = h('button', { type: 'button', class: `tb-button tb-button--icon tb-target ${cls}`, 'aria-label': label, title: label }); b.append(icon(ic)); return b; };
    this.back = btn('tb-anim__back', 'stepBack', 'Step back');
    this.play = btn('tb-anim__play', 'play', 'Play'); this.play.setAttribute('aria-pressed', 'false');
    this.fwd = btn('tb-anim__fwd', 'stepFwd', 'Step forward');
    this.loopBtn = btn('tb-anim__loop', this.loop, LOOP_TEXT[this.loop]);
    const sid = api.uid('speed');
    this.speedSel = h('select', { id: sid, class: 'tb-select tb-select--speed tb-target', 'aria-label': `${o.label} speed` },
      this.speeds.map((s) => h('option', { value: String(s), text: `${s}×`, selected: s === this.speed })));
    el.append(
      h('div', { class: 'tb-ctrl__head' }, h('label', { class: 'tb-ctrl__label', for: id, text: o.label }), this.out),
      this.range,
      h('div', { class: 'tb-anim__buttons', role: 'group', 'aria-label': `${o.label} playback` }, this.back, this.play, this.fwd, this.loopBtn, this.speedSel));
    const user = (v) => { v = clamp(+v, min, max); if (v === this.v) return; this.v = v; this.sync(); api.emit(v); };
    this.range.addEventListener('input', () => user(this.range.value));
    this.range.addEventListener('keydown', (e) => { const n = stepKeys(e, this.v, this.cfg); if (n == null) return; e.preventDefault(); this.pause(); user(snap(n, step, min)); });
    this.play.addEventListener('click', () => (this.playing ? this.pause() : this.start()));
    this.back.addEventListener('click', () => { this.pause(); user(this.stepped(-1)); });
    this.fwd.addEventListener('click', () => { this.pause(); user(this.stepped(1)); });
    this.loopBtn.addEventListener('click', () => { this.loop = LOOPS[(LOOPS.indexOf(this.loop) + 1) % LOOPS.length]; this.syncLoop(); });
    this.speedSel.addEventListener('change', () => { this.speed = +this.speedSel.value; });
    api.onVisibility((vis) => { if (this.playing) (vis ? this.resume() : this.suspend()); });
    this.sync(); this.syncLoop();
    if (o.playing && !api.reducedMotion()) this.start();
    el.dataset.playing = String(this.playing);
  },
  stepped(d) {
    let v = snap(this.v + d * this.step, this.step, this.min);
    if (this.loop === 'repeat') { if (v > this.max + 1e-9) v = this.min; else if (v < this.min - 1e-9) v = this.max; }
    return clamp(v, this.min, this.max);
  },
  start() {
    if (this.loop === 'once' && this.v >= this.max) { this.v = this.min; this.sync(); this.api.emit(this.v); }
    this.playing = true; this.time = 0; this.api.setTime(0);
    this.el.dataset.playing = 'true';
    this.play.replaceChildren(icon('pause')); this.play.setAttribute('aria-pressed', 'true'); this.play.setAttribute('aria-label', 'Pause'); this.play.title = 'Pause';
    if (this.api.isVisible()) this.resume(); else this.suspend();
  },
  pause() {
    if (!this.playing) return;
    this.playing = false; cancelAnimationFrame(this.raf); this.raf = 0; this.suspended = false;
    this.el.dataset.playing = 'false'; this.el.dataset.suspended = 'false';
    this.play.replaceChildren(icon('play')); this.play.setAttribute('aria-pressed', 'false'); this.play.setAttribute('aria-label', 'Play'); this.play.title = 'Play';
    this.api.setTime(undefined); this.api.requestRender();
  },
  suspend() { cancelAnimationFrame(this.raf); this.raf = 0; this.suspended = true; this.el.dataset.suspended = 'true'; },
  resume() {
    if (!this.playing || this.raf) return;
    this.suspended = false; this.el.dataset.suspended = 'false';
    let last = performance.now();
    const tick = (now) => {
      this.raf = 0; if (!this.playing) return;
      const dt = Math.min(0.1, (now - last) / 1000) * this.speed; last = now;
      this.time += dt; this.api.setTime(this.time);
      let v = this.v + this.dir * dt * (this.max - this.min) / this.duration;
      if (v > this.max) { if (this.loop === 'repeat') v = this.min + (v - this.max); else if (this.loop === 'bounce') { v = 2 * this.max - v; this.dir = -1; } else { v = this.max; } }
      if (v < this.min) { if (this.loop === 'bounce') { v = 2 * this.min - v; this.dir = 1; } else v = this.min; }
      this.v = clamp(v, this.min, this.max); this.sync();
      this.api.emit(this.v, { silent: true });
      if (this.loop === 'once' && this.v >= this.max) { this.pause(); return; }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  },
  sync() {
    const f0 = this.api.format(this.v), t = TB.utils.readoutText(f0);
    this.range.value = this.v; this.range.setAttribute('aria-valuetext', t); TB.utils.setReadout(this.out, f0);
    this.range.style.setProperty('--tb-fill', (((this.v - this.min) / ((this.max - this.min) || 1)) * 100).toFixed(2) + '%');
  },
  syncLoop() { this.loopBtn.replaceChildren(icon(this.loop)); this.loopBtn.setAttribute('aria-label', LOOP_TEXT[this.loop]); this.loopBtn.title = LOOP_TEXT[this.loop]; this.el.dataset.loop = this.loop; },
  refresh() { this.sync(); },
  get() { return this.v; },
  set(v) { this.v = clamp(+v, this.min, this.max); this.sync(); },
  reset(init) {
    this.pause(); this.dir = 1; this.time = 0; this.set(init);
    this.speed = this.o.speed || 1; this.speedSel.value = String(this.speed);
    this.loop = LOOPS.includes(this.o.loop) ? this.o.loop : 'repeat'; this.syncLoop();
  }
});
