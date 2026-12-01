/* Interactive Textbook: control library core (Calculus III, MATH V21C, Ventura College).
   Public entry point is assets/tb-controls.js (always loaded by a relative URL), which re-exports TB from here and boots the page.
   See docs/controls.md for the full API.

   - TB.registerControl(type, def)   add a control type (built-ins live in assets/controls/<type>.js)
   - TB.defineFigure(id, def)        called by a figure module (figures/interactive/chC/fig-C-S-N.js)
   - TB.boot(root?)                  find [data-tb-figure] hosts and lazy-load them (runs automatically)
   - TB.notifyThemeChange(detail?)   fire 'tb:themechange' and re-render every live figure with '__theme'

   Styling lives in assets/controls.css (loaded relative to this module) and reads only var(--ctrl-*) / site tokens from theme.css. */

const G = globalThis;
const CORE_URL = import.meta.url;
const NEAR_MARGIN = '600px 0px';      // init when the figure is this close to the viewport
const FAR_MARGIN = '2400px 0px';      // dispose when it is farther than this
const MAX_WEBGL = 8;
const ROW_MIN = 640;                  // px of panel area needed before panels sit side by side
const LEFT_MIN = 800;                 // px of figure width needed before controls sit to the left of the plot
const TYPE_RE = /^[a-z][a-z0-9-]*$/;
const ALIASES = { toggle: 'checkbox', choice: 'setter', menu: 'popup' };

/* ---------------- small utilities (exported for control files) ---------------- */
export const clone = (v) => (Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' ? Object.assign({}, v) : v);
export function same(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  return a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-12);
}
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function decimals(step) {
  const s = String(step); if (/e-/.test(s)) return +s.split('e-')[1];
  const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1;
}
export function snap(v, step, min = 0) {
  if (!step || !isFinite(step)) return v;
  return +(min + Math.round((v - min) / step) * step).toFixed(Math.min(10, decimals(step) + 2));
}
export function fmtNumber(v, digits = 3) {
  if (typeof v !== 'number' || !isFinite(v)) return String(v);
  const s = Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(digits);
  return s.replace(/\.?0+$/, '').replace(/^-0$/, '0').replace('-', '\u2212');
}
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k in el && !k.startsWith('aria') && !k.startsWith('data') && k !== 'role' && k !== 'for') el[k] = v;
    else el.setAttribute(k === 'for' ? 'for' : k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
/* Simple stroke icons (currentColor, no color literals). */
const ICONS = {
  play: 'M7 4.5v15l12-7.5z', pause: 'M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z',
  stepBack: 'M6 5h2.5v14H6zM19 5v14L9.5 12z', stepFwd: 'M15.5 5H18v14h-2.5zM5 5v14l9.5-7z',
  repeat: 'M5 9h11l-3-3M19 15H8l3 3', bounce: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4', once: 'M4 12h13M13 7l5 5-5 5M20 6v12'
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'tb-icon tb-icon--' + name);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name] || ''); svg.appendChild(p);
  return svg;
}
let uidN = 0;
export const uid = (p = 'tb') => `${p}-${++uidN}`;
const reducedMotionQ = G.matchMedia ? G.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
export const prefersReducedMotion = () => !!reducedMotionQ.matches;

/* ---------------- input mode (touch vs mouse/pen), decided per event ----------------
   Not a device guess. Before any pointer event, the starting mode comes from matchMedia: a fine pointer anywhere
   (any-pointer: fine) and a primary pointer that is not coarse means 'mouse'; otherwise 'touch'. After that, every
   pointerdown (and every mouse/pen pointermove) at the document, in the capture phase, sets the mode from
   event.pointerType: 'touch' -> touch mode (plots scroll the page until "Tap to interact"), 'mouse'/'pen' -> mouse
   mode (plots are directly interactive). A trackpad Chromebook therefore switches back and forth as the user moves
   between the trackpad and the screen. */
const mq = (q) => (G.matchMedia ? G.matchMedia(q) : { matches: false, addEventListener() {} });
const anyFineQ = mq('(any-pointer: fine)'), coarseQ = mq('(pointer: coarse)'), anyCoarseQ = mq('(any-pointer: coarse)');
let inputMode = null;           // null until the first pointer event
const modeFromMedia = () => (anyFineQ.matches && !coarseQ.matches ? 'mouse' : (anyCoarseQ.matches || coarseQ.matches ? 'touch' : 'mouse'));
export const currentInputMode = () => inputMode || modeFromMedia();
export const isTouchFirst = () => currentInputMode() === 'touch';
const modeListeners = new Set();
function setInputMode(m) {
  if (m === currentInputMode() && inputMode) return;
  const before = currentInputMode(); inputMode = m;
  if (before !== m) for (const cb of modeListeners) cb(m);
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => { if (e.pointerType) setInputMode(e.pointerType === 'touch' ? 'touch' : 'mouse'); }, true);
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') { if (inputMode !== 'mouse' && (e.movementX || e.movementY || e.pointerType === 'pen')) setInputMode('mouse'); } }, true);
  const mediaChange = () => { if (!inputMode) for (const cb of modeListeners) cb(modeFromMedia()); };
  for (const q of [anyFineQ, coarseQ, anyCoarseQ]) q.addEventListener && q.addEventListener('change', mediaChange);
}

/* ---------------- theme ---------------- */
/* Fallback reader with the same shape as figlib/theme.js readTheme(); used only if figlib/theme.js is missing. */
const colorCache = new Map();
export function cssColorToHex(c) {
  c = String(c || '').trim(); if (!c) return ''; if (colorCache.has(c)) return colorCache.get(c);
  let out = '';
  if (typeof CSS !== 'undefined' && CSS.supports('color', c)) {
    const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data;
    out = '#' + [d[0], d[1], d[2]].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  colorCache.set(c, out); return out;
}
/* Resolve a CSS custom property (or 'var(--x)') to its computed value on an element. */
export function resolveToken(value, el = document.documentElement) {
  const m = /^\s*(?:var\(\s*)?(--[\w-]+)\s*\)?\s*$/.exec(String(value || ''));
  if (!m) return value;
  return getComputedStyle(el).getPropertyValue(m[1]).trim();
}
export function fallbackReadTheme(root = document.documentElement) {
  const cs = getComputedStyle(root);
  const raw = (p) => cs.getPropertyValue(p).trim();
  const px = (p) => { const s = raw(p), v = parseFloat(s); return /rem$/.test(s) ? v * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) : /em$/.test(s) ? v * (parseFloat(cs.fontSize) || 16) : v; };
  const num = (p) => parseFloat(raw(p));
  const col = (p) => cssColorToHex(raw(p)) || cssColorToHex(cs.color);
  const colors = {
    bg: col('--fig-bg'), highlight: col('--fig-highlight'), region_fill: col('--fig-region-fill'), axes: col('--fig-axes-color'),
    grid: col('--fig-grid-color'), wireframe: col('--fig-wireframe-color'), ink: col('--fig-axes-color'), muted: col('--ctrl-label-color'),
    point: col('--fig-highlight'), axis_x: col('--fig-axes-color'), axis_y: col('--fig-axes-color'), axis_z: col('--fig-axes-color')
  };
  for (let i = 1; i <= 6; i++) colors['curve' + i] = col('--fig-curve-' + i);
  const stops = raw('--fig-surface-colormap').split(/,(?![^(]*\))/).map((s) => cssColorToHex(s)).filter(Boolean);
  const rgb = stops.map((s) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16)));
  const colormap = (t) => {
    if (rgb.length < 2) return rgb[0] || [0, 0, 0];
    t = clamp(isFinite(t) ? t : 0, 0, 1) * (rgb.length - 1); const k = Math.min(rgb.length - 2, Math.floor(t)), f = t - k;
    return rgb[k].map((a, j) => a + (rgb[k + 1][j] - a) * f);
  };
  const sizes = { line: px('--fig-line-width'), thin: px('--fig-line-width-thin'), point: px('--fig-point-size'), arrow: px('--fig-arrow-size'),
    axes: px('--fig-axes-width'), tick: px('--fig-tick-size'), label: px('--fig-label-size'), tickLabel: px('--fig-tick-label-size') };
  const opacity = { region: num('--fig-region-opacity'), surface: num('--fig-surface-opacity'), wireframe: num('--fig-wireframe-opacity'), grid: num('--fig-grid-opacity'), plane: num('--fig-region-opacity') };
  const fonts = { family: raw('--fig-font-family'), math: raw('--fig-font-family') };
  const direction = raw('--fig-light-direction').split(/[\s,]+/).map(Number);
  const light = { ambient: num('--fig-light-ambient'), directional: num('--fig-light-directional'), direction, specular: num('--fig-specular'), shininess: 30, color: null };
  const curves = [1, 2, 3, 4, 5, 6].map((i) => colors['curve' + i]);
  return { colors, curves, colormap, colormapStops: stops, opacity, sizes, fonts, light, shading: raw('--fig-shading') === 'flat' ? 'flat' : 'smooth',
    axes: { x: colors.axis_x, y: colors.axis_y, z: colors.axis_z, color: colors.axes, width: sizes.axes }, highlight: colors.highlight,
    ui: { fontFamily: fonts.family, fontSize: sizes.label, ink: colors.ink, bg: colors.bg }, lightDirection: direction, source: 'tb-controls-fallback' };
}
let themeReaderP = null;
function themeReader() {
  if (!themeReaderP) {
    themeReaderP = import(new URL('../../figlib/theme.js', CORE_URL).href)
      .then((m) => (typeof (m.readTheme || m.default) === 'function' ? m.readTheme || m.default : fallbackReadTheme))
      .catch(() => fallbackReadTheme);
  }
  return themeReaderP;
}

/* ---------------- registry ---------------- */
const controlDefs = new Map();
const figureDefs = new Map();
const figureWaiters = new Map();
const typeLoads = new Map();
const instances = [];
const byHost = new WeakMap();
const liveWebGL = [];

function registerControl(type, def) {
  if (!TYPE_RE.test(type)) throw new Error(`TB.registerControl: bad type name "${type}" (use lowercase letters, digits, hyphens)`);
  if (!def || typeof def.create !== 'function') throw new Error(`TB.registerControl("${type}"): def.create(el, opts, api) is required`);
  controlDefs.set(type, def);
  return def;
}
function loadControlType(type) {
  type = ALIASES[type] || type;
  if (controlDefs.has(type)) return Promise.resolve(controlDefs.get(type));
  if (!TYPE_RE.test(type)) return Promise.reject(new Error(`Unknown control type "${type}"`));
  if (!typeLoads.has(type)) {
    typeLoads.set(type, import(new URL(`./${type}.js`, CORE_URL).href).then(() => {
      if (!controlDefs.has(type)) throw new Error(`assets/controls/${type}.js loaded but did not call TB.registerControl("${type}", …)`);
      return controlDefs.get(type);
    }, (e) => { throw new Error(`Unknown control type "${type}" (no assets/controls/${type}.js): ${e.message}`); }));
  }
  return typeLoads.get(type);
}

function defineFigure(id, def) {
  if (!def || typeof def.render !== 'function') throw new Error(`TB.defineFigure("${id}"): def.render(state, ctx) is required`);
  figureDefs.set(id, def);
  const w = figureWaiters.get(id); if (w) { w.resolve(def); figureWaiters.delete(id); }
  // Mount any host for this id that is already on the page (e.g. a module imported directly).
  if (typeof document !== 'undefined') {
    const go = () => document.querySelectorAll(`[data-tb-figure="${CSS.escape(id)}"]`).forEach((host) => { if (!byHost.has(host)) mount(host, id); });
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go, { once: true }) : go();
  }
  return def;
}
function waitForFigure(id) {
  if (figureDefs.has(id)) return Promise.resolve(figureDefs.get(id));
  if (!figureWaiters.has(id)) { let resolve; const p = new Promise((r) => { resolve = r; }); figureWaiters.set(id, { p, resolve }); }
  return figureWaiters.get(id).p;
}

/* ---------------- observers ---------------- */
const pendingHosts = new WeakSet();
let nearIO, farIO, visIO;
function observers() {
  if (nearIO) return;
  nearIO = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const host = e.target, inst = byHost.get(host);
    if (inst) { inst.near = true; inst.init(); } else loadHost(host);
  }), { rootMargin: NEAR_MARGIN });
  farIO = new IntersectionObserver((es) => es.forEach((e) => {
    const inst = byHost.get(e.target); if (!inst) return;
    if (!e.isIntersecting) { inst.near = false; inst.dispose('far'); }
  }), { rootMargin: FAR_MARGIN });
  visIO = new IntersectionObserver((es) => es.forEach((e) => {
    const inst = byHost.get(e.target); if (inst) inst.setVisible(e.isIntersecting);
  }), { rootMargin: '0px' });
}
function loadHost(host) {
  if (pendingHosts.has(host)) return; pendingHosts.add(host);
  const id = host.dataset.tbFigure;
  if (figureDefs.has(id)) { mount(host, id); return; }
  const src = host.dataset.tbModule;
  if (!src) { showFailure(host, `No data-tb-module for ${id}`); return; }
  const url = new URL(src, document.baseURI).href;
  host.dataset.tbState = 'loading';
  import(url).then(() => {
    if (!figureDefs.has(id)) throw new Error(`${src} did not call TB.defineFigure("${id}", …)`);
    if (!byHost.has(host)) mount(host, id);
  }).catch((err) => { console.error('[tb-controls]', err); showFailure(host, err.message); });
}
function showFailure(host, msg) {
  host.dataset.tbState = 'error';
  const mountEl = host.querySelector('.tb-figure__mount') || host;
  const def = figureDefs.get(host.dataset.tbFigure);
  mountEl.replaceChildren(fallbackNode(def, msg));
}
function fallbackNode(def, msg) {
  const box = h('div', { class: 'tb-fallback' });
  const fb = def && def.fallback;
  const src = fb && (typeof fb === 'string' ? fb : fb.src);
  const alt = (fb && fb.alt) || (def && def.alt) || '';
  const msgEl = h('p', { class: 'tb-fallback__msg', text: 'The interactive version of this figure could not load.' });
  if (src) addFallbackImage(box, src, alt, fb && fb.exists);
  else if (alt) box.append(h('p', { class: 'tb-fallback__alt', text: alt }));
  box.append(msgEl);
  if (msg) box.dataset.reason = msg;
  return box;
}

/* A missing fallback PNG must fail quietly. Any request for a missing file (img, Image(), fetch HEAD) logs a
   404 in the console, so the library never requests an unconfirmed file: the <img> is added only when the
   figure confirms the file exists with fallback: { src, alt, exists: true }. Otherwise the alt text is shown.
   scripts/check_figures.py verifies every exists:true file is really there (and lists PNGs that could be marked). */
function addFallbackImage(box, src, alt, exists) {
  if (exists === true) box.append(h('img', { src, alt }));
  else if (alt) box.append(h('p', { class: 'tb-fallback__alt', text: alt }));
}

/* Token-named colors (e.g. locator color:'--fig-vector-u') without inline style attributes:
   one constructed stylesheet holds a rule per token, keyed by a data attribute. */
let tokenSheet = null; const tokenRules = new Set();
export function tokenColorAttr(token) {
  if (!token) return null;
  let t = String(token).trim();
  if (!t.startsWith('--')) t = '--' + t;
  if (!/^--[A-Za-z0-9_-]+$/.test(t)) { console.warn(`[tb-controls] color must be a token name like '--fig-vector-u', got "${token}"`); return null; }
  if (!tokenRules.has(t)) {
    tokenRules.add(t);
    const rule = `[data-tb-color="${t}"] { --ctrl-locator-color: var(${t}); --tb-token-color: var(${t}); }`;
    try {
      if (!tokenSheet && typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) {
        tokenSheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, tokenSheet];
      }
      if (tokenSheet) tokenSheet.insertRule(rule, tokenSheet.cssRules.length);
      else { const st = document.createElement('style'); st.dataset.tbTokens = ''; st.textContent = rule; document.head.append(st); }
    } catch (e) { console.warn('[tb-controls] token color rule', e); }
  }
  return t;
}

/* Readouts: format() may return a string or { tex, text }. TeX renders with KaTeX when available
   (window.katex, else the vendored copy at assets/questions/vendor/katex.mjs, relative to this module);
   text (or the raw TeX) is used for aria-valuetext and as the fallback. */
let katexP = null;
function loadKatex() {
  if (G.katex && G.katex.render) return Promise.resolve(G.katex);
  if (!katexP) katexP = import(new URL('../questions/vendor/katex.mjs', CORE_URL).href).then((m) => m.default || m).catch(() => null);
  return katexP;
}
export function readoutText(v) {
  if (v && typeof v === 'object' && 'tex' in v) return v.text != null ? String(v.text) : String(v.tex).replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}^_]/g, '');
  return v == null ? '' : String(v);
}
export function setReadout(el, v) {
  if (!(v && typeof v === 'object' && 'tex' in v)) { el.textContent = v == null ? '' : String(v); delete el.dataset.tex; return; }
  const tex = String(v.tex);
  if (el.dataset.tex === tex) return;
  el.dataset.tex = tex;
  el.textContent = readoutText(v);
  loadKatex().then((k) => {
    if (!k || el.dataset.tex !== tex) return;
    try { k.render(tex, el, { throwOnError: false, displayMode: false, macros: Object.assign({}, TEX_MACROS) }); el.setAttribute('aria-label', readoutText(v)); }
    catch { el.textContent = readoutText(v); }
  });
}
const TEX_MACROS = { '\\R': '\\mathbb{R}', '\\norm': '\\left\\lVert #1\\right\\rVert', '\\vecb': '\\mathbf{#1}', '\\abs': '\\left\\lvert #1\\right\\rvert' };

function boot(root = document) {
  if (typeof IntersectionObserver === 'undefined') return;
  observers();
  root.querySelectorAll('[data-tb-figure]').forEach((host) => { if (!host.dataset.tbBooted) { host.dataset.tbBooted = '1'; nearIO.observe(host); } });
}

/* ---------------- theme change ---------------- */
let themeQueued = false;
function notifyThemeChange(detail = {}) {
  document.dispatchEvent(new CustomEvent('tb:themechange', { detail }));
}
function onThemeChange() {
  themeQueued = false;
  for (const inst of instances) inst.retheme();
}
if (typeof document !== 'undefined') {
  document.addEventListener('tb:themechange', () => { if (!themeQueued) { themeQueued = true; requestAnimationFrame(onThemeChange); } });
  // Theme switches done by toggling a class / data-theme / inline vars on <html>, or the OS color scheme.
  const mo = new MutationObserver(() => notifyThemeChange({ reason: 'root-attributes' }));
  const start = () => mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
  start();
  if (G.matchMedia) G.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => notifyThemeChange({ reason: 'color-scheme' }));
  // Tap outside an interactive plot returns it to scroll mode.
  document.addEventListener('pointerdown', (e) => {
    for (const inst of instances) if (inst.interacting && !inst.host.contains(e.target)) inst.setInteract(false);
  }, true);
}

/* ---------------- one figure on the page ---------------- */
function mount(host, id) {
  if (byHost.has(host)) return byHost.get(host);
  const def = figureDefs.get(id);
  const inst = new FigureInstance(host, id, def);
  byHost.set(host, inst); instances.push(inst);
  inst.build().then(() => {
    observers();
    host.dataset.tbBooted = '1';
    nearIO.unobserve(host); nearIO.observe(host);   // re-observe so the initial callback fires for this instance
    farIO.observe(host); visIO.observe(host);
  }).catch((err) => { console.error('[tb-controls]', err); showFailure(host, err.message); });
  return inst;
}

class FigureInstance {
  constructor(host, id, def) {
    this.host = host; this.id = id; this.def = def;
    this.controls = []; this.byName = new Map(); this.state = {}; this.initial = {};
    this.pending = new Set(); this.raf = 0; this.ctx = null; this.live = false; this.visible = false; this.near = false;
    this.hooks = { render: [], layout: [], visibility: [], live: [], state: [] };
    this.projections = {}; this.resizeCbs = []; this.interacting = false; this.time = undefined;
    this.webgl = (def.panels || []).some((p) => p.kind === 'webgl');
  }

  async build() {
    const { host, def, id } = this;
    host.classList.add('tb-figure', 'tb-figure--interactive');
    host.dataset.tbState = 'mounting';
    ensureStyles();
    const mountEl = this.mountEl = host.querySelector('.tb-figure__mount') || host.insertBefore(h('div', { class: 'tb-figure__mount' }), host.firstChild);
    const specs = (def.controls || []).map(normalizeSpec);
    await Promise.all(specs.map((s) => loadControlType(s.type)));
    const cap = host.querySelector('figcaption');
    if (cap && !cap.id) cap.id = `${id}-caption`;
    const altId = `${host.id || id}-alt`;
    this.frame = h('div', { class: 'tb-frame', role: 'group', 'aria-labelledby': cap ? cap.id : null, 'aria-label': cap ? null : `Interactive figure ${id}`, 'aria-describedby': def.alt ? altId : null });
    this.controlsEl = h('div', { class: 'tb-controls', role: 'group', 'aria-label': 'Figure controls' });
    this.panelsEl = h('div', { class: 'tb-panels', 'data-count': String((def.panels || []).length) });
    this.panels = {};
    for (const p of def.panels || [{ name: 'main', kind: 'svg' }]) this.panels[p.name] = this.makePanel(p);
    if (!def.panels || !def.panels.length) def.panels = [{ name: 'main', kind: 'svg' }];
    this.frame.append(this.controlsEl, this.panelsEl);
    const kids = [this.frame];
    if (def.alt) kids.push(h('p', { class: 'tb-sr-only', id: altId, text: def.alt }));
    mountEl.replaceChildren(...kids);
    mountEl.classList.add('tb-figure__mount--live');   // controls.css drops the placeholder box styles once the frame is built

    // Controls
    this.building = true;
    try { for (const spec of specs) this.addControl(spec); } finally { this.building = false; }
    if (!this.controls.length) this.controlsEl.hidden = true;
    for (const c of this.controls) if (!c.valueless) this.initial[c.name] = clone(this.state[c.name]);
    this.refreshAll();   // first call of user format functions, with every control's value in state
    for (const spec of specs) if (spec.disabled) this.setControlEnabled(spec.name, false);

    // Size tracking
    // Defer to the next frame (never change layout inside the RO callback: WebKit reports
    // "ResizeObserver loop completed with undelivered notifications"); layout() ignores no-op sizes.
    this.ro = new ResizeObserver(() => {
      if (this.layoutRaf) return;
      this.layoutRaf = requestAnimationFrame(() => { this.layoutRaf = 0; this.layout(); });
    });
    this.ro.observe(this.panelsEl);
    this.onMode = () => this.applyPointerMode();
    modeListeners.add(this.onMode);
    this.applyPointerMode();
    host.dataset.tbState = 'idle';
  }

  makePanel(p) {
    // tapToInteract (panel overrides figure): 'corner' (default, compact pill bottom-right),
    // 'center' (large centred pill), false / 'none' (no pill; a single Interact button in a
    // toolbar row below the readout is the entry point).
    let pill = p.tapToInteract !== undefined ? p.tapToInteract : this.def.tapToInteract;
    pill = pill === false || pill === 'none' ? 'none' : pill === 'center' ? 'center' : 'corner';
    const wrap = h('div', { class: `tb-panel tb-panel--${p.kind || 'svg'} tb-panel--pill-${pill}`, 'data-panel': p.name });
    const surface = h('div', { class: 'tb-panel__surface' });
    const toolbar = h('div', { class: 'tb-panel__toolbar', hidden: true });
    const pillBtn = pill === 'none' ? null : h('button', { type: 'button', class: 'tb-panel__pill tb-target',
      text: 'Tap to interact', 'aria-label': `Tap to interact with ${p.label || p.name} plot` });
    const cover = h('div', { class: 'tb-panel__cover', hidden: true }, pillBtn);
    const toggle = h('button', { type: 'button', class: 'tb-panel__toggle tb-target', hidden: true, 'aria-pressed': 'false',
      'aria-label': `Interact with ${p.label || p.name} plot`, text: 'Interact' });
    wrap.append(toolbar, surface, cover, toggle);
    this.panelsEl.append(wrap);
    // Tap (short, small movement) on the cover enters interact mode; a mouse/pen enters at once.
    let down = null;
    cover.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') { this.setInteract(true); return; }
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    });
    cover.addEventListener('pointerup', (e) => {
      if (!down || e.pointerId !== down.id) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
      if (moved < 12 && dt < 600) { e.preventDefault(); this.setInteract(true); }
    });
    cover.addEventListener('pointercancel', () => { down = null; });
    if (pillBtn) pillBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.setInteract(true);
      if (this.interacting) surface.focus && surface.focus({ preventScroll: true });
    });
    toggle.addEventListener('click', () => { this.setInteract(!this.interacting); if (this.interacting) surface.focus && surface.focus({ preventScroll: true }); });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.interacting && this.touchMode) {
        this.setInteract(false);
        const focusEl = (pillBtn && !cover.hidden) ? pillBtn : toggle;
        focusEl.focus();
      }
    });
    return { name: p.name, kind: p.kind || 'svg', label: p.label, wrap, surface, cover, toggle, toolbar, pill: pillBtn };
  }

  applyPointerMode() {
    this.touchMode = isTouchFirst();
    this.host.classList.toggle('tb-touch', this.touchMode);
    this.setInteract(!this.touchMode, true);
  }
  setInteract(on, quiet) {
    const touch = this.touchMode;
    this.interacting = !!on;
    this.host.classList.toggle('is-interacting', this.interacting);
    for (const p of Object.values(this.panels)) {
      const noPill = p.wrap.classList.contains('tb-panel--pill-none');
      p.wrap.classList.toggle('is-interact', this.interacting);
      p.wrap.classList.toggle('is-scroll', !this.interacting);
      p.toggle.setAttribute('aria-pressed', String(this.interacting));
      p.toggle.textContent = this.interacting ? 'Done' : 'Interact';
      p.toggle.setAttribute('aria-label', this.interacting
        ? `Done interacting with ${p.label || p.name} plot`
        : `Interact with ${p.label || p.name} plot`);
      if (!touch) {
        // Mouse/pen: plots are simply always interactive; no cover, pill, or toggle.
        p.cover.hidden = true;
        p.toggle.hidden = true;
        p.toolbar.hidden = true;
        if (p.toggle.parentElement !== p.wrap) p.wrap.append(p.toggle);
      } else if (noPill) {
        // Single entry point: the Interact/Done button in a toolbar row below the readout.
        p.cover.hidden = true;
        p.toolbar.hidden = false;
        p.toggle.hidden = false;
        p.toolbar.append(p.toggle);
      } else if (this.interacting) {
        // One Done button in the same bottom-right corner the pill used, not over the readout.
        p.cover.hidden = true;
        p.toolbar.hidden = true;
        p.toggle.hidden = false;
        if (p.toggle.parentElement !== p.wrap) p.wrap.append(p.toggle);
      } else {
        // Scroll mode: only the corner pill is visible. It is a real focusable button
        // (keyboard and screen-reader entry). The Interact toggle stays in the DOM
        // but is hidden so it is not a second, redundant control on the plot.
        p.cover.hidden = false;
        p.toolbar.hidden = true;
        p.toggle.hidden = true;
        if (p.toggle.parentElement !== p.wrap) p.wrap.append(p.toggle);
      }
    }
    if (!touch) this.interacting = false;   // with a mouse the plots are simply always interactive
    if (touch) this.syncPanelChrome();
    if (!quiet) this.host.dispatchEvent(new CustomEvent('tb:interact', { detail: { on: !!on } }));
  }

  // For tapToInteract:false, sit the toolbar row just below the panel readout so the
  // Interact/Done button is never overlaid on that line.
  syncPanelChrome() {
    for (const p of Object.values(this.panels)) {
      if (!p.toolbar || p.toolbar.hidden) { if (p.toolbar) p.toolbar.style.top = ''; continue; }
      const ro = p.surface.querySelector('.fl-readout');
      const h = (ro && ro.offsetParent !== null) ? ro.offsetHeight : 0;
      p.toolbar.style.top = h ? `${h}px` : '0px';
    }
  }

  addControl(spec) {
    const def = controlDefs.get(spec.type);
    const el = h('div', { class: `tb-ctrl tb-ctrl--${spec.type}`, 'data-control': spec.name, 'data-type': spec.type });
    this.controlsEl.append(el);
    const inst = Object.create(def);
    inst.type = spec.type; inst.name = spec.name; inst.opts = spec; inst.el = el;
    inst.valueless = !!def.valueless;
    const api = this.apiFor(inst);
    inst.api = api;
    const ret = inst.create(el, spec, api);
    if (ret && typeof ret === 'object' && ret !== inst) for (const k of ['get', 'set', 'reset', 'refresh', 'destroy']) if (typeof ret[k] === 'function') inst[k] = ret[k];
    this.controls.push(inst); this.byName.set(spec.name, inst);
    if (!inst.valueless) {
      if (typeof inst.get !== 'function' || typeof inst.set !== 'function') throw new Error(`Control type "${spec.type}" needs get() and set(v)`);
      this.state[spec.name] = clone(inst.get());
    }
    if (spec.hidden) el.hidden = true;
    return inst;
  }

  apiFor(c) {
    const self = this;
    return {
      name: c.name, figureId: this.id, host: this.host, uid: (s = '') => uid(`${this.id}-${c.name}${s ? '-' + s : ''}`),
      /* user changed the value: store it, add to state.changed (unless silent), re-render */
      emit(v, o = {}) { self.state[c.name] = clone(v); if (!o.silent) self.pending.add(c.name); self.refreshAll(c); self.request(); },
      /* a valueless control (button/reset) announces a press */
      pulse() { self.pending.add(c.name); self.request(); },
      value: () => self.state[c.name],
      state: () => self.state,
      initial: () => clone(self.initial[c.name]),
      /* user format(v, state) runs only once every control exists (state fully populated); during
         build it falls back to the default text. May return a string or { tex, text }. */
      format: (v, fallback) => (typeof c.opts.format === 'function' && !self.building ? c.opts.format(v, Object.assign({}, self.state, { [c.name]: v }))
        : fallback ? fallback(v) : defaultFormat(v)),
      formatText: (v, fallback) => readoutText(self.apiFor(c).format(v, fallback)),
      setReadout,
      enabled: () => !c.disabled,
      panel: (name) => self.panels[name] && { name, kind: self.panels[name].kind, el: self.panels[name].surface, wrap: self.panels[name].wrap },
      panelNames: () => Object.keys(self.panels),
      projection: (name) => self.projections[name] || null,
      resetAll: () => self.resetAll(c.name),
      setTime: (t) => { self.time = t; },
      onRender: (cb) => self.hooks.render.push(cb),
      onLayout: (cb) => self.hooks.layout.push(cb),
      onVisibility: (cb) => self.hooks.visibility.push(cb),
      onLive: (cb) => self.hooks.live.push(cb),
      isVisible: () => self.visible && self.live,
      isLive: () => self.live,
      reducedMotion: prefersReducedMotion,
      requestRender: () => self.request()
    };
  }

  refreshAll() { for (const c of this.controls) if (typeof c.refresh === 'function') c.refresh(this.state); }

  resetAll(resetName) {
    for (const c of this.controls) {
      if (c.valueless) continue;
      if (typeof c.reset === 'function') c.reset(clone(this.initial[c.name])); else c.set(clone(this.initial[c.name]));
      const v = clone(c.get());
      if (!same(v, this.state[c.name])) this.pending.add(c.name);
      this.state[c.name] = v;
    }
    this.time = undefined;
    if (resetName) this.pending.add(resetName);
    this.refreshAll(); this.request();
  }

  setControl(name, v) {
    const c = this.byName.get(name);
    if (!c || c.valueless) { console.warn(`[tb-controls] setControl: no control named "${name}" in ${this.id}`); return; }
    c.set(clone(v)); this.state[name] = clone(c.get()); this.pending.add(name); this.refreshAll(); this.request();
  }

  /* Enable / disable a control. Disabled: aria-disabled on the group, native disabled on inputs/buttons/selects,
     custom focusables (tabindex) and the control's plot handles leave the tab order, pointer input is ignored. */
  setControlEnabled(name, on) {
    const c = this.byName.get(name);
    if (!c) { console.warn(`[tb-controls] setControlEnabled: no control named "${name}" in ${this.id}`); return; }
    on = !!on;
    if (c.disabled === !on) return;
    c.disabled = !on;
    const els = [c.el, ...this.host.querySelectorAll(`.tb-panel [data-locator="${CSS.escape(name)}"]`)];
    for (const root of els) {
      root.classList.toggle('is-disabled', !on);
      if (on) root.removeAttribute('aria-disabled'); else root.setAttribute('aria-disabled', 'true');
      const all = [root, ...root.querySelectorAll('input, button, select, textarea, [tabindex]')];
      for (const f of all) {
        if (/^(INPUT|BUTTON|SELECT|TEXTAREA)$/.test(f.tagName)) {
          if (!on) { if (f.disabled) f.dataset.tbWasDisabled = '1'; f.disabled = true; }
          else if (!f.dataset.tbWasDisabled) f.disabled = false; else delete f.dataset.tbWasDisabled;
        } else if (f.hasAttribute('tabindex') || f.dataset.tbTabindex !== undefined) {
          if (!on) { if (f.dataset.tbTabindex === undefined) f.dataset.tbTabindex = f.getAttribute('tabindex'); f.setAttribute('tabindex', '-1'); if (f !== root) f.setAttribute('aria-disabled', 'true'); }
          else if (f.dataset.tbTabindex !== undefined) { f.setAttribute('tabindex', f.dataset.tbTabindex); delete f.dataset.tbTabindex; if (f !== root) f.removeAttribute('aria-disabled'); }
        }
      }
      if (!on && root.contains(document.activeElement)) document.activeElement.blur();
    }
    if (typeof c.setEnabled === 'function') c.setEnabled(on);
    this.host.dispatchEvent(new CustomEvent('tb:controlenabled', { detail: { name, enabled: on } }));
  }

  layout(force) {
    // Controls on the left when the figure itself is wide enough (not the viewport),
    // so a wide desktop figure gets a left rail with the plot beside it, while a
    // phone or iPad-portrait figure (still on the text measure) stays stacked.
    const hostW = this.host.getBoundingClientRect().width;
    const leftMin = parseFloat(getComputedStyle(this.host).getPropertyValue('--ctrl-controls-left-min')) || LEFT_MIN;
    const left = hostW >= leftMin;
    if (left !== this.frame.classList.contains('tb-frame--controls-left')) {
      this.frame.classList.toggle('tb-frame--controls-left', left);
    }
    this.host.dataset.tbControls = left ? 'left' : 'stack';

    let r = this.panelsEl.getBoundingClientRect();
    const sizeKey = () => [this.host, this.panelsEl, ...Object.values(this.panels).map((p) => p.surface)]
      .map((e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.width)}x${Math.round(b.height)}`; }).join('|') + (left ? '|L' : '|S');
    const key = sizeKey();
    if (!force && key === this.lastLayoutKey && this.host.dataset.tbPanels) return;   // no-op size
    this.lastLayoutKey = key;
    // Side by side only when the figure's own panel area is wide enough (not the viewport):
    // --ctrl-panel-row-min (theme.css, default 640px), or def.rowMinWidth for one figure.
    const n = Object.keys(this.panels).length;
    const min = +this.def.rowMinWidth || parseFloat(getComputedStyle(this.host).getPropertyValue('--ctrl-panel-row-min')) || ROW_MIN;
    const row = n > 1 && r.width >= min;
    if (row !== this.panelsEl.classList.contains('tb-panels--row')) {
      this.panelsEl.classList.toggle('tb-panels--row', row);
      this.host.dataset.tbPanels = row ? 'row' : 'stack';
      r = this.panelsEl.getBoundingClientRect();
      this.lastLayoutKey = sizeKey();
    } else if (!this.host.dataset.tbPanels) this.host.dataset.tbPanels = row ? 'row' : 'stack';
    if (this.touchMode) this.syncPanelChrome();
    if (this.ctx) {
      this.ctx.width = Math.round(r.width); this.ctx.height = Math.round(r.height); this.ctx.dpr = G.devicePixelRatio || 1;
      for (const [n, p] of Object.entries(this.panels)) { const pr = p.surface.getBoundingClientRect(); Object.assign(this.ctx.panels[n], { width: Math.round(pr.width), height: Math.round(pr.height) }); }
      for (const cb of this.resizeCbs) { try { cb(this.ctx); } catch (e) { console.error('[tb-controls] onResize', e); } }
      this.request();
    }
    for (const cb of this.hooks.layout) cb();
  }

  setVisible(v) {
    if (this.visible === v) return; this.visible = v;
    for (const cb of this.hooks.visibility) cb(v && this.live);
  }

  async init() {
    if (this.live || this.initializing || this.evicted) return;
    this.initializing = true;
    try {
      const readTheme = await themeReader();
      if (!this.near) { this.initializing = false; return; }
      if (this.webgl) {
        while (liveWebGL.length >= MAX_WEBGL) liveWebGL[0].dispose('evicted');
        liveWebGL.push(this);
      }
      // fresh panel surfaces each time (destroy and rebuild)
      const panels = {};
      for (const [n, p] of Object.entries(this.panels)) {
        const fresh = h('div', { class: 'tb-panel__surface' });
        p.surface.replaceWith(fresh); p.surface = fresh;
        const pr = fresh.getBoundingClientRect();
        panels[n] = { name: n, kind: p.kind, el: fresh, width: Math.round(pr.width), height: Math.round(pr.height) };
      }
      this.projections = {}; this.resizeCbs = [];
      const r = this.panelsEl.getBoundingClientRect();
      const self = this;
      this.ctx = {
        id: this.id, el: this.host, panels, width: Math.round(r.width), height: Math.round(r.height), dpr: G.devicePixelRatio || 1,
        theme: readTheme(this.host), reducedMotion: prefersReducedMotion(), touch: this.touchMode,
        onResize(cb) { self.resizeCbs.push(cb); },
        setControl(name, v) { self.setControl(name, v); },
        setControlEnabled(name, on) { self.setControlEnabled(name, on); },
        isControlEnabled: (name) => !!(self.byName.get(name) && !self.byName.get(name).disabled),
        requestRender() { self.request(); },
        registerProjection(panel, proj) { self.projections[panel] = proj; self.request(); },
        getState: () => Object.assign({}, self.state)
      };
      this.readTheme = readTheme;
      this.live = true; this.initializing = false;
      this.host.dataset.tbState = 'live';
      this.pending = new Set(this.controls.filter((c) => !c.valueless).map((c) => c.name));
      if (typeof this.def.init === 'function') this.def.init(this.ctx);
      for (const cb of this.hooks.live) cb(true);
      for (const cb of this.hooks.visibility) cb(this.visible);
      this.request();
    } catch (err) {
      this.initializing = false;
      console.error(`[tb-controls] ${this.id} init failed`, err);
      this.dispose('error');
      this.panelsEl.replaceChildren(fallbackNode(this.def, err.message));
      this.host.dataset.tbState = 'error';
    }
  }

  dispose(reason = 'far') {
    if (!this.live) return;
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.live = false;
    for (const cb of this.hooks.live) cb(false);
    for (const cb of this.hooks.visibility) cb(false);
    try { if (typeof this.def.dispose === 'function') this.def.dispose(this.ctx); } catch (e) { console.error(`[tb-controls] ${this.id} dispose`, e); }
    const i = liveWebGL.indexOf(this); if (i >= 0) liveWebGL.splice(i, 1);
    for (const p of Object.values(this.panels)) { const fresh = h('div', { class: 'tb-panel__surface' }); p.surface.replaceWith(fresh); p.surface = fresh; }
    this.ctx = null; this.projections = {}; this.resizeCbs = [];
    this.host.dataset.tbState = reason === 'evicted' ? 'evicted' : 'disposed';
    if (reason === 'evicted') this.showEvicted();
  }

  showEvicted() {
    this.evicted = true;
    const first = Object.values(this.panels)[0];
    const btn = h('button', { type: 'button', class: 'tb-reload tb-target', text: 'Show interactive figure' });
    const note = h('div', { class: 'tb-panel__notice' }, btn);
    first.wrap.append(note);
    btn.addEventListener('click', () => { note.remove(); this.evicted = false; this.near = true; this.init(); });
  }

  retheme() {
    if (!this.live || !this.ctx) return;
    this.ctx.theme = this.readTheme(this.host);
    this.pending.add('__theme'); this.request();
  }

  request() {
    if (!this.live || this.raf) return;
    this.raf = requestAnimationFrame(() => this.flush());
  }
  flush() {
    this.raf = 0;
    if (!this.live || !this.ctx) return;
    const st = Object.assign({}, this.state);
    for (const k of Object.keys(st)) st[k] = clone(st[k]);
    st.changed = this.pending; this.pending = new Set();
    if (this.time !== undefined) st.time = this.time;
    if (G.__tbTrace) G.__tbTrace.push({ id: this.id, host: this.host.id, changed: [...st.changed], time: st.time });   // test hook (off unless a test sets window.__tbTrace = [])
    try { this.def.render(st, this.ctx); }
    catch (err) { console.error(`[tb-controls] ${this.id} render`, err); }
    for (const cb of this.hooks.render) cb(st);
  }
}

function normalizeSpec(s) {
  if (!s || !s.type) throw new Error('Each control needs a type');
  const o = Object.assign({}, s);
  o.type = ALIASES[o.type] || o.type;
  if (o.init === undefined && o.value !== undefined) o.init = o.value;
  if (!o.name) o.name = o.type === 'reset' ? 'reset' : uid(o.type);
  if (o.label == null) o.label = o.name;
  return o;
}
function defaultFormat(v) {
  if (Array.isArray(v)) return Array.isArray(v[0]) ? v.map(defaultFormat).join(', ') : `(${v.map((x) => fmtNumber(x)).join(', ')})`;
  if (typeof v === 'number') return fmtNumber(v);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
}

let stylesAdded = false;
function ensureStyles() {
  if (stylesAdded) return; stylesAdded = true;
  if (document.querySelector('link[data-tb-controls-css], link[href$="controls.css"]')) return;
  const link = h('link', { rel: 'stylesheet', href: new URL('../controls.css', CORE_URL).href, 'data-tb-controls-css': '' });
  document.head.append(link);
}

function createTB() {
  return {
    version: '1.0.0',
    registerControl, defineFigure, boot, notifyThemeChange,
    loadControlType,
    controlTypes: () => [...controlDefs.keys()],
    /* debugging / test hooks (read-only views) */
    figures: () => instances.map((i) => ({ id: i.id, host: i.host, state: i.state, live: i.live })),
    getState(idOrHost) { const i = findInst(idOrHost); return i ? JSON.parse(JSON.stringify(i.state)) : null; },
    getInitial(idOrHost) { const i = findInst(idOrHost); return i ? JSON.parse(JSON.stringify(i.initial)) : null; },
    setControl(idOrHost, name, v) { const i = findInst(idOrHost); if (i) i.setControl(name, v); },
    setControlEnabled(idOrHost, name, on) { const i = findInst(idOrHost); if (i) i.setControlEnabled(name, on); },
    liveWebGLCount: () => liveWebGL.length,
    maxWebGL: MAX_WEBGL,
    utils: { setReadout, readoutText, tokenColorAttr, h, icon, clone, same, clamp, snap, decimals, fmtNumber, uid, resolveToken, cssColorToHex, prefersReducedMotion, isTouchFirst, currentInputMode }
  };
}
function findInst(x) { return typeof x === 'string' ? instances.find((i) => i.id === x || i.host.id === x) : byHost.get(x); }

/* One shared TB object per page (tb-questions.js adds registerQuestion etc. to the same object). */
export const TB = G.__TB || (G.__TB = {});
for (const [k, v] of Object.entries(createTB())) if (!(k in TB)) TB[k] = v;
export default TB;
