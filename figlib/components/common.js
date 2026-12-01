/* Shared plumbing for component definitions (per-instance state, sizing, view buttons). */
import * as THREE from '../vendor/three.module.js';
import { themeForCtx } from '../theme.js';

const inst = new WeakMap();
export const getInst = (ctx) => inst.get(ctx);
export function setInst(ctx, I) {
  inst.set(ctx, I);
  if (typeof window !== 'undefined') { const d = (window.__figlib = window.__figlib || { live: [] }); d.live.push({ ctx, I }); }   // debug/test hook only
  return I;
}
export function dropInst(ctx) {
  const I = inst.get(ctx);
  if (I && I._onInteract && I._host && I._host.removeEventListener) I._host.removeEventListener('tb:interact', I._onInteract);
  inst.delete(ctx); if (typeof window !== 'undefined' && window.__figlib) window.__figlib.live = window.__figlib.live.filter((e) => e.ctx !== ctx);
}
export const themeFor = (ctx) => themeForCtx(ctx);

/* Build views with the current theme, size them to their panels, register projections, and support
   a full theme rebuild: on state.changed.has('__theme') call I.retheme() (camera/zoom are preserved).
   build(I) must create every theme-dependent object and return { panelName: view }. */

/* The control library renders format() {tex} with KaTeX but may not link katex.css.
   Without it, .katex-mathml (accessibility MathML + TeX annotation) is visible next to the HTML render.
   Official visually-hidden clip; skipped if a katex stylesheet is already on the page. */
function ensureKatexReadoutCSS() {
  if (typeof document === 'undefined' || document.getElementById('figlib-katex-mathml')) return;
  if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => /katex/i.test(l.href))) return;
  const st = document.createElement('style'); st.id = 'figlib-katex-mathml';
  st.textContent = '.katex-mathml{position:absolute;clip:rect(1px,1px,1px,1px);clip-path:inset(50%);width:1px;height:1px;overflow:hidden;padding:0;border:0}';
  document.head.appendChild(st);
}

export function lifecycle(ctx, I, build) {
  ensureKatexReadoutCSS(); I.T = themeFor(ctx); I.views = build(I) || {};
  const size = () => {
    for (const [name, v] of Object.entries(I.views)) {
      if (!v || !ctx.panels[name]) continue; const el = ctx.panels[name].el;
      v.resize(el.clientWidth, el.clientHeight, ctx.dpr || window.devicePixelRatio || 1);
    }
    ctx.requestRender();
  };
  ctx.onResize(size); size();
  /* Re-place labels when scroll/interact mode toggles (the corner pill and Done button swap). */
  const onInteract = () => ctx.requestRender();
  I._onInteract = onInteract; I._host = ctx.el;
  if (ctx.el && ctx.el.addEventListener) ctx.el.addEventListener('tb:interact', onInteract);
  /* projections for locator controls: a component may override a panel's mapping in I.proj[name]
     (e.g. the surface maps [x, y] <-> the point (x, y, f(x, y)) on the surface). Looked up lazily so a rebuild is safe. */
  if (ctx.registerProjection) for (const name of Object.keys(I.views)) ctx.registerProjection(name, {
    project: (p) => { const o = I.proj && I.proj[name], v = I.views[name]; return o ? o.project(p) : v ? v.project(p) : null; },
    unproject: (x, y, ...r) => { const o = I.proj && I.proj[name], v = I.views[name]; return o ? o.unproject(x, y, ...r) : v ? v.unproject(x, y, ...r) : null; } });
  I.retheme = () => {
    const snap = {};
    for (const [n, v] of Object.entries(I.views)) if (v) snap[n] = v.view ? Object.assign({}, v.view) : { x: v.vr.x.slice(), y: v.vr.y.slice() };
    for (const v of Object.values(I.views)) v && v.dispose();
    I.T = themeFor(ctx); I.views = build(I) || {};
    for (const [n, v] of Object.entries(I.views)) if (v && snap[n]) { if (v.view) v.view = snap[n]; else v.vr = snap[n]; }
    I.first = true; size();
  };
}
export const themeChanged = (state) => !!(state.changed && state.changed.has('__theme'));
/* 'reset' control: the controls library restores every control to its initial value and puts 'reset' in
   state.changed; figures also return their camera / 2D view to the starting view. */
export const resetControl = (label = 'Reset') => ({ name: 'reset', type: 'reset', label });
export function handleReset(state, ...views) {
  if (!state.changed || !state.changed.has('reset')) return;
  for (const v of views) v && v.reset();
}
/* sRGB 0..255 triple -> linear THREE.Color (for vertex / instance colors under sRGB output) */
export const lin = (rgb) => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
export const has = (state, ...names) => !state.changed || state.changed.size === 0 ? false : names.some((n) => state.changed.has(n));
