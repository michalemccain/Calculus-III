/* figlib/theme.js: THE single theme reader for Calc III figures.
   Every visual value (colours, line widths, point/arrow/tick sizes, fonts and font sizes, opacities, lighting)
   comes from --fig-* custom properties defined by the site (assets/theme.css, already loaded by the page; this module never fetches it,
   it only reads computed style). This file holds NO styling
   of its own and NO colour literals:
     * a missing colour token falls back along ALIASES to other tokens that theme.css does define
       (by name, never by value), and finally to the root element's computed text colour;
     * DEFAULTS (generated from theme.css by tools/sync_theme.py) holds only non-colour values
       (lengths, numbers, keywords, font lists) for when a token is missing.

     import { readTheme } from '../figlib/theme.js';   // e.g. from assets/; tb-controls.js loads it as ../../figlib/theme.js from assets/controls/
     const T = readTheme(document.documentElement);
     T.colors.bg, .ink, .muted, .highlight, .point, .axes, .grid, .wireframe, .region_fill, .slice_fill, .slice_edge,
              .axis_x/.axis_y/.axis_z, .curve1…curve6        T.curves -> [6 colours]
     T.colormap(t) -> [r,g,b] 0..255, t in [0,1]            T.colormapStops -> ['#…', …]
     T.opacity.region / plane / surface / wireframe / grid
     T.sizes.line / thin / axes / point / arrow / tick / label / tickLabel   (CSS px)
     T.fonts.family / math       T.light.ambient / directional / direction [x,y,z] / specular / shininess (Phong exponent from --fig-surface-specularity)
     T.shading 'smooth'|'flat'   T.axes {x,y,z,color,width}  T.highlight  T.ui {fontFamily,fontSize,ink,bg}
     style-brief roles: T.colors.surface_top / surface_bottom / surface_bottom_light / normal / curl / vector_3d / stream / field /
       tangent / position / contour / surface_mesh / plane / glyph / region_fill_negative;  T.sizes.stream / contour;
       T.style {box 'none'|'edges'|'full', azimuth, elevation, boxRatioZ, dash [on, off] x line width};
       3D blocks: T.colors.vector_u / vector_v / vector_w / vector_result / plane_xy / plane_yz / plane_xz;  T.light.preset
       T.colorAlpha[key]: alpha of a colour token that carries one (e.g. --fig-plane at 50%); colours themselves are opaque hex   */

/* ---- token names (change a name here and nowhere else) ---- */
/* Agreed with Textbook Site Builder */
export const TOKENS = {
  colors: { bg: '--fig-bg', highlight: '--fig-highlight', region_fill: '--fig-region-fill', axes: '--fig-axes-color',
    grid: '--fig-grid-color', wireframe: '--fig-wireframe-color',
    curve1: '--fig-curve-1', curve2: '--fig-curve-2', curve3: '--fig-curve-3', curve4: '--fig-curve-4', curve5: '--fig-curve-5', curve6: '--fig-curve-6' },
  colormap: '--fig-surface-colormap',                       /* comma-separated colour stops */
  opacity: { region: '--fig-region-opacity', surface: '--fig-surface-opacity', wireframe: '--fig-wireframe-opacity', grid: '--fig-grid-opacity' },
  sizes: { line: '--fig-line-width', thin: '--fig-line-width-thin', point: '--fig-point-size', arrow: '--fig-arrow-size',
    axes: '--fig-axes-width', tick: '--fig-tick-size', label: '--fig-label-size', tickLabel: '--fig-tick-label-size' },
  fonts: { family: '--fig-font-family' },
  light: { ambient: '--fig-light-ambient', directional: '--fig-light-directional', direction: '--fig-light-direction', specular: '--fig-specular' },
  shading: '--fig-shading'
};
/* Needed by figlib but NOT in the agreed list: to request from Site Builder */
export const REQUESTED_TOKENS = {
  colors: { ink: '--fig-ink', muted: '--fig-muted', point: '--fig-point', slice_fill: '--fig-slice-fill', slice_edge: '--fig-slice-edge',
    axis_x: '--fig-axis-x', axis_y: '--fig-axis-y', axis_z: '--fig-axis-z' },
  opacity: { plane: '--fig-plane-opacity', solid: '--fig-solid-opacity' },
  fonts: { math: '--fig-font-math' },
  light: { shininess: '--fig-surface-specularity', color: '--fig-light-color' }
};
REQUESTED_TOKENS.colors.region_edge = '--fig-region-edge';
/* Style-brief roles (style-brief.md section 12 + Additions). Read when theme.css defines them; otherwise the ALIASES chain below
   (token NAMES only). Components: surfaces (top/bottom faces), vector fields (vector_3d, stream), contours, level plane, etc. */
Object.assign(REQUESTED_TOKENS.colors, {
  surface_top: '--fig-surface-top', surface_bottom: '--fig-surface-bottom', surface_bottom_light: '--fig-surface-bottom-light',
  normal: '--fig-normal', curl: '--fig-curl', vector_3d: '--fig-vector-3d', stream: '--fig-stream', field: '--fig-field',
  tangent: '--fig-tangent', position: '--fig-position', contour: '--fig-contour', surface_mesh: '--fig-surface-mesh',
  plane: '--fig-plane', plane_with_surface: '--fig-plane-with-surface', glyph: '--fig-glyph-accent', region_fill_negative: '--fig-region-fill-negative'
});
REQUESTED_TOKENS.sizes = { stream: '--fig-stream-width', contour: '--fig-contour-width' };
/* 3D building blocks (core/shapes3d.js): vector roles, optional per-plane colours for the coordinate planes */
Object.assign(REQUESTED_TOKENS.colors, {
  vector_u: '--fig-vector-u', vector_v: '--fig-vector-v', vector_w: '--fig-vector-w', vector_result: '--fig-vector-result',
  plane_xy: '--fig-plane-xy', plane_yz: '--fig-plane-yz', plane_xz: '--fig-plane-xz'
});
/* keywords / numbers: --fig-3d-box none|edges|full · --fig-light-preset neutral|… · default camera · z box ratio */
REQUESTED_TOKENS.style = { box: '--fig-3d-box', azimuth: '--fig-view-azimuth', elevation: '--fig-view-elevation', boxRatioZ: '--fig-box-ratio-z', dash: '--fig-dash' };
REQUESTED_TOKENS.light.preset = '--fig-light-preset';
/* Fallback chains for tokens theme.css does not (yet) define: names of tokens it DOES define, tried in order. */
export const ALIASES = {
  '--fig-ink': ['--fig-axes-color'],
  '--fig-muted': ['--ctrl-label-color', '--fig-axes-color'],
  '--fig-point': ['--fig-highlight'],
  '--fig-slice-fill': ['--fig-highlight'],
  '--fig-slice-edge': ['--fig-curve-1'],
  '--fig-region-edge': ['--color-area-border', '--fig-wireframe-color'],
  '--fig-axis-x': ['--fig-axes-color'], '--fig-axis-y': ['--fig-axes-color'], '--fig-axis-z': ['--fig-axes-color'],
  '--fig-plane-opacity': ['--fig-region-opacity'],
  '--fig-font-math': ['--fig-font-family'],
  /* style-brief roles: closest existing site tokens by name (see figlib/README.md "Style-brief tokens") */
  '--fig-surface-top': ['--color-surface-top', '--fig-highlight'],
  '--fig-surface-bottom': ['--color-surface-bottom', '--fig-region-fill'],
  '--fig-surface-bottom-light': ['--color-surface-bottom-light', '--fig-surface-bottom', '--fig-region-fill'],
  '--fig-normal': ['--color-normal', '--color-definition', '--fig-curve-4'],
  '--fig-curl': ['--color-curl', '--color-table', '--fig-curve-2'],
  '--fig-vector-3d': ['--fig-curve-1'],
  '--fig-stream': ['--fig-curve-2'],
  '--fig-field': ['--color-field', '--color-exercise', '--fig-curve-1'],
  '--fig-tangent': ['--fig-curve-3'],
  '--fig-position': ['--fig-curve-4'],
  '--fig-contour': ['--fig-ink', '--fig-axes-color'],
  '--fig-surface-mesh': ['--fig-curve-3'],
  '--fig-plane': ['--fig-surface-top', '--color-surface-top', '--fig-highlight'],
  '--fig-plane-with-surface': ['--fig-plane'],
  '--fig-glyph-accent': ['--color-glyph-purple', '--fig-curve-1'],
  '--fig-region-fill-negative': ['--color-area-fill-negative', '--fig-region-fill'],
  '--fig-stream-width': ['--fig-line-width-thin'],
  '--fig-contour-width': ['--fig-line-width'],
  '--fig-vector-u': ['--fig-curve-1'], '--fig-vector-v': ['--fig-curve-2'], '--fig-vector-w': ['--fig-curve-3'], '--fig-vector-result': ['--fig-highlight'],
  '--fig-plane-xy': ['--fig-plane'], '--fig-plane-yz': ['--fig-plane'], '--fig-plane-xz': ['--fig-plane']
};
/* BEGIN GENERATED DEFAULTS (tools/sync_theme.py from theme.css; non-colour only) */
export const DEFAULTS = {
 "region-opacity": "0.55",
 "line-width": "2px",
 "line-width-thin": "1px",
 "point-size": "7px",
 "arrow-size": "8px",
 "axes-width": "1px",
 "tick-size": "4px",
 "grid-opacity": "1",
 "font-family": "\"Tinos\", \"Source Serif 4\", \"Liberation Serif\", \"Times New Roman\", Times, serif",
 "label-size": "13px",
 "tick-label-size": "12px",
 "surface-opacity": "0.5",
 "wireframe-opacity": "0.15",
 "light-ambient": "0.55",
 "light-directional": "0.45",
 "light-direction": "0.4 0.3 0.8",
 "shading": "smooth",
 "specular": "0.08",
 "solid-opacity": "0.4",
 "plane-opacity": "0.35",
 "font-math": "\"Tinos\", \"Source Serif 4\", \"Liberation Serif\", \"Times New Roman\", Times, serif",
 "stream-width": "1px",
 "contour-width": "2px",
 "surface-specularity": "100",
 "3d-box": "none",
 "view-azimuth": "37deg",
 "view-elevation": "17deg",
 "box-ratio-z": "0.4",
 "light-preset": "neutral",
 "dash": "3 2"
};
/* END GENERATED DEFAULTS */
/* hand-kept non-colour defaults for style-brief tokens (not generated; used only when theme.css lacks the token):
   Boxed -> False; ViewPoint {4, 3, 1.5} ~ azimuth 37 deg, elevation 17 deg; Lighting -> "Neutral". */
export const STYLE_DEFAULTS = {
 "3d-box": "none",
 "view-azimuth": "37",
 "view-elevation": "17",
 "light-preset": "neutral",
 "surface-specularity": "100",
 "dash": "3 2",
 "solid-opacity": "0.4"
};

const cache = new Map();
/* ---- robust colour resolution --------------------------------------------------------------------------------------
   A token value can be any CSS colour, including color-mix(), oklch(), lab() or a var() chain. THREE.Color and older
   canvases cannot parse all of these. The browser resolves it on a hidden probe element (the value arrives through a
   custom property, so no inline colour styles are set). We parse the computed colour, which is the legacy rgb/rgba form,
   color() in srgb, srgb-linear or display-p3, oklab/oklch or lab/lch depending on the engine. A 1x1 canvas is the last resort.
   Result: [r,g,b] 0..255 with .alpha 0..1, or null if the value is not a colour. */
let probe = null;
function computedColor(c, root) {
  if (typeof document === 'undefined' || !document.body || typeof getComputedStyle === 'undefined') return '';
  if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('color', c)) return '';
  if (!probe) {
    const st = document.createElement('style'); st.dataset.figlib = 'color-probe';
    st.textContent = '.fl-color-probe{display:none;color:var(--fl-probe-color);}'; document.head.append(st);
    probe = document.createElement('span'); probe.className = 'fl-color-probe'; probe.setAttribute('aria-hidden', 'true');
  }
  const host = root && root.nodeType === 1 && root !== document.documentElement ? root : document.body;
  probe.style.setProperty('--fl-probe-color', c); host.append(probe);
  const out = getComputedStyle(probe).color; probe.remove(); probe.style.removeProperty('--fl-probe-color');
  return out || '';
}
const num01 = (t, scale = 1) => { t = String(t).trim(); if (t === 'none') return 0; return t.endsWith('%') ? parseFloat(t) / 100 : parseFloat(t) / scale; };
const enc = (v) => { const a = Math.abs(v), e = a <= 0.0031308 ? 12.92 * a : 1.055 * Math.pow(a, 1 / 2.4) - 0.055; return Math.sign(v) * e; };
const dec = (v) => { const a = Math.abs(v), d = a <= 0.04045 ? a / 12.92 : Math.pow((a + 0.055) / 1.055, 2.4); return Math.sign(v) * d; };
const mat = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const XYZ_SRGB = [[3.2409699419045226, -1.537383177570094, -0.4986107602930034], [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559], [0.05563007969699366, -0.20397695888897652, 1.0569715142428786]];
const P3_XYZ = [[0.4865709486482162, 0.26566769316909306, 0.1982172852343625], [0.2289745640697488, 0.6917385218365064, 0.079286914093745], [0, 0.04511338185890264, 1.043944368900976]];
const D50_D65 = [[0.9554734527042182, -0.023098536874261423, 0.0632593086610217], [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008], [0.012314001688319899, -0.020507696433477912, 1.3303659366080753]];
function oklabToLin(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
function labToLin(L, a, b) {
  const k = 24389 / 27, e = 216 / 24389, fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200, f = (t) => (t ** 3 > e ? t ** 3 : (116 * t - 16) / k);
  return mat(XYZ_SRGB, mat(D50_D65, [f(fx) * 0.96422, L > k * e ? fy ** 3 : L / k, f(fz) * 0.82521]));
}
/* parse a CSS colour string (the forms computed styles use, plus hex) -> [r,g,b,a] with r,g,b 0..255, or null */
export function parseCssColor(str) {
  const s = String(str || '').trim().toLowerCase(); if (!s) return null;
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map((c) => c + c).join(''); if (h.length !== 6 && h.length !== 8) return null;
    const v = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2) || 'ff', 16)); return [v[0], v[1], v[2], v[3] / 255]; }
  m = s.match(/^([a-z-]+)\((.*)\)$/); if (!m) return null;
  const fn = m[1], [body, al] = m[2].split('/'), parts = body.replace(/,/g, ' ').trim().split(/\s+/);
  let alpha = al != null ? num01(al) : 1, lin = null, rgb = null;
  if ((fn === 'rgb' || fn === 'rgba') && parts.length >= 3) {
    rgb = parts.slice(0, 3).map((t) => (t.endsWith('%') ? parseFloat(t) * 2.55 : t === 'none' ? 0 : parseFloat(t))); if (al == null && parts[3] != null) alpha = num01(parts[3]);
  } else if (fn === 'color' && parts.length >= 4) {
    const sp = parts[0], v = parts.slice(1, 4).map((t) => num01(t));
    if (sp === 'srgb') rgb = v.map((x) => x * 255);
    else if (sp === 'srgb-linear') lin = v;
    else if (sp === 'display-p3') lin = mat(XYZ_SRGB, mat(P3_XYZ, v.map(dec)));
    else if (sp === 'xyz' || sp === 'xyz-d65') lin = mat(XYZ_SRGB, v);
    else if (sp === 'xyz-d50') lin = mat(XYZ_SRGB, mat(D50_D65, v));
    else return null;
  } else if (fn === 'oklab' && parts.length >= 3) lin = oklabToLin(num01(parts[0]), num01(parts[1], 1) * (parts[1].endsWith('%') ? 0.4 : 1), num01(parts[2], 1) * (parts[2].endsWith('%') ? 0.4 : 1));
  else if (fn === 'oklch' && parts.length >= 3) { const L = num01(parts[0]), C = parts[1].endsWith('%') ? num01(parts[1]) * 0.4 : num01(parts[1]), h = (parseFloat(parts[2]) || 0) * Math.PI / 180; lin = oklabToLin(L, C * Math.cos(h), C * Math.sin(h)); }
  else if (fn === 'lab' && parts.length >= 3) lin = labToLin(parseFloat(parts[0]) || 0, num01(parts[1], 1) * (parts[1].endsWith('%') ? 125 : 1), num01(parts[2], 1) * (parts[2].endsWith('%') ? 125 : 1));
  else if (fn === 'lch' && parts.length >= 3) { const L = parseFloat(parts[0]) || 0, C = parts[1].endsWith('%') ? num01(parts[1]) * 150 : parseFloat(parts[1]) || 0, h = (parseFloat(parts[2]) || 0) * Math.PI / 180; lin = labToLin(L, C * Math.cos(h), C * Math.sin(h)); }
  else return null;
  if (lin) rgb = lin.map((x) => enc(x) * 255);
  if (!rgb || rgb.some((x) => !isFinite(x))) return null;
  return [...rgb.map((x) => Math.max(0, Math.min(255, x))), Math.max(0, Math.min(1, isFinite(alpha) ? alpha : 1))];
}
function canvasColor(c) {
  try {
    if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('color', c)) return null;
    const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); g.fillStyle = c;
    g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
  } catch (e) { return null; }
}
/* any CSS colour -> [r,g,b] (0..255) with .alpha (0..1); '' or invalid -> null.  root: element whose context resolves var()s */
export function cssColorToRgb(c, root) {
  c = String(c || '').trim(); if (!c) return null; if (cache.has(c)) return cache.get(c);
  let v = parseCssColor(c);
  if (!v && typeof document !== 'undefined') { const comp = computedColor(c, root); v = parseCssColor(comp) || (comp && canvasColor(comp)) || canvasColor(c); }
  let out = null; if (v) { out = [Math.round(v[0]), Math.round(v[1]), Math.round(v[2])]; out.alpha = v[3]; }
  cache.set(c, out); return out;
}
export const rgbToHex = (r) => '#' + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/* split "a, f(1, 2, 3), b" on top-level commas */
export function splitList(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of String(s)) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch; }
  if (cur.trim()) out.push(cur.trim()); return out;
}
export function stopsColormap(stops) {
  const S = stops.map(cssColorToRgb).filter(Boolean);
  if (S.length === 1) S.push(S[0]);
  return (t) => {
    t = Math.max(0, Math.min(1, isFinite(t) ? t : 0)) * (S.length - 1);
    const k = Math.min(S.length - 2, Math.floor(t)), f = t - k, a = S[k], b = S[k + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };
}

export function readTheme(root = (typeof document !== 'undefined' ? document.documentElement : null)) {
  const cs = root && typeof getComputedStyle !== 'undefined' ? getComputedStyle(root) : null;
  const def = (prop) => { const k = prop.replace(/^--fig-/, ''); return DEFAULTS[k] ?? STYLE_DEFAULTS[k]; };
  const live = (prop) => (cs ? cs.getPropertyValue(prop).trim() : '');
  const raw = (prop) => { let v = live(prop); for (const a of ALIASES[prop] || []) { if (v) break; v = live(a); } return v || def(prop) || ''; };
  const textColor = cs ? cssColorToRgb(cs.color) : null;
  const rootPx = cs ? parseFloat(cs.fontSize) || 16 : 16;
  const length = (prop) => {
    const p = (s) => { const v = parseFloat(s); if (!isFinite(v)) return NaN; return /r?em\s*$/.test(s) ? v * rootPx : v; };
    const v = p(raw(prop)); return isFinite(v) ? v : p(def(prop) || '');
  };
  const number = (prop) => { const v = parseFloat(raw(prop)); return isFinite(v) ? v : parseFloat(def(prop)); };
  const color = (prop) => { const c = cssColorToRgb(raw(prop)) || textColor; return c ? rgbToHex(c) : ''; };
  const group = (name) => Object.assign({}, TOKENS[name] || {}, REQUESTED_TOKENS[name] || {});

  const colors = {}, colorAlpha = {}, colorGiven = {};
  for (const [k, p] of Object.entries(group('colors'))) if (k !== 'color') {
    colorGiven[k] = !!live(p);     // the token itself is set (not via an alias / default)
    colors[k] = color(p); const c = cssColorToRgb(raw(p)); if (c && c.alpha < 0.999) colorAlpha[k] = Math.round(c.alpha * 1000) / 1000;
  }
  let stops = splitList(raw(TOKENS.colormap)).map(cssColorToRgb).filter(Boolean).map(rgbToHex);
  if (stops.length < 2) stops = [colors.curve6, colors.curve1].filter(Boolean);     // no colormap token: span two curve colours
  const opacity = {}, opacityGiven = {}; for (const [k, p] of Object.entries(group('opacity'))) { opacity[k] = number(p); opacityGiven[k] = !!live(p); }
  const sizes = {}; for (const [k, p] of Object.entries(group('sizes'))) sizes[k] = length(p);
  const fonts = {}; for (const [k, p] of Object.entries(group('fonts'))) fonts[k] = raw(p) || (cs ? cs.fontFamily : '');
  const L = group('light');
  let direction = raw(L.direction).split(/[\s,]+/).map(Number).filter(isFinite);
  if (direction.length !== 3) direction = String(def(L.direction)).split(/[\s,]+/).map(Number);
  const lc = cssColorToRgb(raw(L.color));        // optional; null -> three.js default (white) light
  const light = { ambient: number(L.ambient), directional: number(L.directional), direction, specular: number(L.specular), shininess: number(L.shininess), color: lc ? rgbToHex(lc) : null,
    preset: (raw(L.preset) || def(L.preset)).toLowerCase() };
  const ST = REQUESTED_TOKENS.style, bx = raw(ST.box).toLowerCase();
  const style = { box: ['none', 'edges', 'full'].includes(bx) ? bx : def(ST.box), azimuth: number(ST.azimuth), elevation: number(ST.elevation),
    boxRatioZ: number(ST.boxRatioZ),
    /* --fig-dash "on off" as multiples of the line width (same reading as vectors2d) */
    dash: (() => { const d = String(raw(ST.dash) || def(ST.dash) || '').split(/[\s,]+/).map(Number).filter((v) => v > 0); return d.length >= 2 ? d.slice(0, 2) : [3, 2]; })() };      /* boxRatioZ NaN when unset: each component keeps its own default */
  const sh = raw(TOKENS.shading); const shading = sh === 'flat' || sh === 'smooth' ? sh : def(TOKENS.shading);
  const curves = [1, 2, 3, 4, 5, 6].map((i) => colors['curve' + i]);
  return {
    colors, curves, colormap: stopsColormap(stops), colormapStops: stops, opacity, opacityGiven, colorGiven, sizes, fonts, light, shading, style, colorAlpha,
    /* keys from the agreed ctx.theme shape {ui, axes, highlight, colormap} */
    axes: { x: colors.axis_x, y: colors.axis_y, z: colors.axis_z, color: colors.axes, width: sizes.axes },
    highlight: colors.highlight,
    ui: { fontFamily: fonts.family, fontSize: sizes.label, ink: colors.ink, bg: colors.bg },
    lightDirection: direction
  };
}
/* internal: view used by components (T.C colours, T.S sizes, T.A opacities). Accepts readTheme() output or nothing. */
export function themeForCtx(ctx) {
  const t = ctx && ctx.theme && ctx.theme.colors && ctx.theme.sizes ? ctx.theme : readTheme((ctx && ctx.el) || undefined);
  /* fillOpacity(colourKey, opacityKey): the opacity token when the theme sets it; otherwise the colour token's own alpha
     (e.g. --fig-plane: color-mix(… 35%, transparent)); otherwise the opacity default */
  const fillOpacity = (ck, ok) => { const g = t.opacityGiven || {}, a = (t.colorAlpha || {})[ck]; return g[ok] || a == null ? t.opacity[ok] : a; };
  return Object.assign({}, t, { C: t.colors, S: t.sizes, A: t.opacity, fillOpacity });
}
export default readTheme;
