# figlib: Calc III figure components

Owner: Interactive/figure work (source pipeline in `/workspace/calc3-figures`). Everything is drawn from code. Nothing is copied from OpenStax or any other book.

```
figlib/
  index.js              public exports
  theme.js              THE theme reader: readTheme(root) -> theme object (reads computed --fig-* tokens from assets/theme.css, which the page loads; never fetches; holds no colours). Name and location are fixed: tb-controls.js imports ../../figlib/theme.js from assets/controls/
  core/                 expr.js (safe math parser) · grid.js (sampling, marching squares, ticks)
                        gestures.js (pointer drag / pinch / ctrl-wheel / keys) · scene3d.js (three.js panel)
                        plot2d.js (SVG panel) · fatlines.js (screen-space thick lines) · css.js (labels/readouts)
  components/           surface.js · vectorfield.js · regionslicer.js · common.js (lifecycle, __theme rebuild)
  vendor/three.module.js  three.js r170 (MIT), self-contained ES module, no CDN
  demos/                demo-surface.js · demo-surface-contour.js · demo-field2d.js · demo-field3d.js · demo-slicer.js
                        (ids 'figlib-demo-…'; not textbook figures)
  demos/static/         demo-saddle.png · demo-point-3d.svg|png · demo-plane-region.svg|png (+ .json)
figures/interactive/chC/fig-C-S-N.js   one small config file per textbook figure (chapter 0 is Site Builder's, not figlib's)
figures/static/chC/fig-C-S-N.svg|png|json   static figures (rendered by /workspace/calc3-figures/static)
```

## A figure file

```js
import { TB } from '../../../assets/tb-controls.js';          // from figlib/demos/: '../../assets/tb-controls.js'
import { surfaceFigure } from '../../../figlib/index.js';   // from figlib/demos/: '../index.js'

TB.defineFigure('fig-4-1-3', surfaceFigure({
  f: '(x^2 + 3 y^2) exp(1 - x^2 - y^2)', x: [-2.5, 2.5], y: [-2.5, 2.5], z: [0, 3.2],
  contour: true, levels: [0.5, 1, 1.5, 2, 2.5], level: 1,
  alt: 'Left: the surface …; right: its level curves …',
  fallback: { src: new URL('../../static/ch4/fig-4-1-3.png', import.meta.url).href   /* runtime assets: always new URL(…, import.meta.url) */, alt: '…' }
}));
```

Each factory returns `{ alt, fallback, controls, panels, init(ctx), render(state, ctx), dispose(ctx) }` for `TB.defineFigure`.

| factory | panels | controls (name: type) | main options |
|---|---|---|---|
| `surfaceFigure` | `surface` webgl, plus `contour` svg if `contour:true` | `c`: slider (if linked), `probe`: locator on `contour`+`surface` (if `probe`), `levels`: checkbox, `plane`: checkbox, `reset`: reset | `f, x, y, z?, resolution, levels (array or count), level, probe:[x,y], view:{azimuth,elevation,zoom}, aspect, axes:'edges'\|'box'\|'origin'\|'positive'\|'none', mesh, fLabel` |
| `contourFigure` | `contour` svg | `probe`: locator (if `probe`), `reset` | same as above (no 3D) |
| `vectorFieldFigure` | `field` (svg for 2D, webgl for 3D) | 2D: `probe`: locator; `flow`, `normalize`: checkbox; `reset` | `F:[P,Q]` or `[P,Q,R], x, y, z, density, probe, color:'curve1'…'curve6'\|'magnitude', FLabelHtml` |
| `regionSlicerFigure` | `solid` webgl, `section` svg | `pos`: slider 0..1 (label shows the coordinate), `axis`: setter, `solid`: checkbox, `reset` | `bounds:[[u,a,b],[v,g1(u),g2(u)],[w,h1(u,v),h2(u,v)]]` (outer to inner, any order of x, y, z), `slices`, `slice`, `position`, `axesRange` |

Expressions are strings: `x^2 - 3y + sin(x y)`. They support implicit multiplication, `^`/`**`, `pi`, `e`, and sin…atan2, exp, ln, sqrt, abs, min, max. There is no `eval`.

## URLs: subpath-safe

The site is served under a project subpath (GitHub Pages `/<repo>/`), so figlib, figures and static outputs contain **no root-absolute URLs**: imports are relative (`./`, `../`), runtime assets use `new URL(path, import.meta.url)`, and theme tokens are read from computed style (theme.css is never fetched). `tools/check_no_literals.py` fails on any root-absolute URL, and the test server mounts the site under `/calc3/` and fails on any request outside it.

## Contract with tb-controls.js (as I implement it; verified against Site Builder's real library v1.0.0)

- **Interaction:** pointer events inside each panel. One pointer rotates (3D), two pointers pinch-zoom, ctrl/⌘+wheel zooms, double-tap resets the view, keys are arrows, +/− and 0. Plain wheel is not captured. A tap on a 2D panel places the probe (`ctx.setControl('probe', [x,y])`). Touch scroll-gating, the tap-to-interact overlay and the control column layout belong to tb-controls.
- **Overlay-chrome obstacles.** `figlib/core/chrome.js` measures the live corner "Tap to interact" pill, the corner Done button, and any other overlaid panel button, in plot coordinates, and 2D/3D label placement treats that box as an obstacle. Placement re-runs on `tb:interact` (mode toggle) and on resize. If the button cannot be measured on a phone, a 220×56 CSS-px bottom-right reserve is used (overridable by `--ctrl-overlay-reserve-width` / `--ctrl-overlay-reserve-height` when the Site Builder defines them).
- **Rendering:** `render(state, ctx)` redraws every time. Internal interactions call `ctx.requestRender()` (empty `state.changed`).
- **`__theme`:** when `state.changed` has it, the component re-reads `ctx.theme` and rebuilds every material, line, label and colour. Camera and zoom are preserved.
- **`dispose`:** frees the WebGL renderer (`forceContextLoss()`), all geometries and materials. `stats.liveRenderers` in `core/scene3d.js` tracks this.
- **Projections:** `ctx.registerProjection(panel, { project, unproject })`, registered at init for every panel a locator lists.
  - 3D surface: `project([x,y]) -> [px,py]` of the point (x, y, f(x,y)); `unproject(px,py)` raycasts the surface (null off-surface).
  - 2D: data ↔ panel px.
- **Control types** (Site Builder's set; spec as in the real library). The starting value key is **`init`** (the real library also accepts `value` as an alias; figlib emits `init`):

| type | spec | value |
|---|---|---|
| slider | `{name,label,min,max,step?,init,format?(v,state)}` | number |
| animator | `{name,label,min,max,step?,init,duration?,loop?:'repeat'\|'bounce'\|'once',playing?,format?}` | number; play/pause; `state.time` |
| slider2d | `{name,label,min:[x,y],max:[x,y],step?,init:[x,y],format?}` | `[x,y]` |
| locator | `{name,label,init:[x,y],panels:[…],min?,max?,step?,format?}` | `[x,y]` data coords; a handle on each listed panel at `project(value)`, drag → `unproject` |
| checkbox | `{name,label,init}` | boolean |
| setter | `{name,label,options:[{value,label,title?}],init}` | option value (segmented buttons) |
| popup | `{name,label,options:[{value,label}],init}` | option value (menu) |
| input | `{name,label,init,kind?:'number'\|'text',min?,max?,step?}` | number/string, on commit |
| color | `{name,label,init}` (`init` may be a token name, e.g. `'--fig-curve-2'`) | `#rrggbb` |
| button | `{name,label,title?}` | none (valueless); a press puts its name in `state.changed` (e.g. zoom / view buttons) |
| reset | `{name,label}` | restores all controls; `state.changed` has the reset name + changed controls (figlib also resets the view) |

## Theme tokens

All values come from **`assets/theme.css`** (Site Builder's). figlib holds **no colour literals** (Site Builder's build rejects them); `theme.js` `DEFAULTS` holds only non-colour fallbacks (sizes, opacities, light), generated by `python3 /workspace/calc3-figures/tools/sync_theme.py`. A missing colour token falls back by **name** (`ALIASES`), finally to the root's computed `color`.

Agreed tokens used (all present in theme.css): `--fig-curve-1…6`, `--fig-surface-colormap` (comma list of stops), `--fig-highlight`, `--fig-region-fill`, `--fig-region-opacity`, `--fig-line-width`, `--fig-line-width-thin`, `--fig-point-size`, `--fig-arrow-size`, `--fig-axes-color`, `--fig-axes-width`, `--fig-tick-size`, `--fig-grid-color`, `--fig-grid-opacity`, `--fig-font-family`, `--fig-label-size`, `--fig-tick-label-size`, `--fig-bg`, `--fig-surface-opacity`, `--fig-wireframe-color`, `--fig-wireframe-opacity`, `--fig-light-ambient`, `--fig-light-directional`, `--fig-light-direction` ("x y z", view space), `--fig-shading` (smooth|flat), `--fig-specular`.

Tokens to request from Site Builder (read if present; alias used until then):

| token | used for | fallback now |
|---|---|---|
| `--fig-ink` | labels, region outlines, arrows in static figs | `--fig-axes-color` |
| `--fig-muted` | tick labels, drop/guide lines | `--ctrl-label-color` → `--fig-axes-color` |
| `--fig-point` | probe point / locator | `--fig-highlight` |
| `--fig-slice-fill`, `--fig-slice-edge` | slicer cross-section | `--fig-highlight`, `--fig-curve-1` |
| `--fig-region-edge` | solid edges | `--color-area-border` → `--fig-wireframe-color` |
| `--fig-axis-x/-y/-z` | per-axis colours (labels, P-path) | `--fig-axes-color` |
| `--fig-plane-opacity` | the z = c plane | `--fig-region-opacity` |
| `--fig-font-math` | italic math labels | `--fig-font-family` |
| `--fig-light-color` (optional) | light colour | white (three.js default) |
| `--fig-surface-colormap-0…N` (optional) | live-themed static colormap surfaces | static colormap surfaces are PNG-only |

`readTheme()` returns `colors, curves, colormap(t), colormapStops, opacity, sizes{line,thin,point,arrow,axes,tick,label,tickLabel}, fonts{family,math}, light{ambient,directional,direction,specular,shininess,color}, shading, axes{x,y,z,color,width}, highlight, ui`. `TOKENS`, `REQUESTED_TOKENS` and `ALIASES` are exported.

**Inline styles:** figlib sets `element.style` only for `display` and `transform` (label positioning). All visual properties come from class rules built from `var(--fig-*)` (`core/css.js`).

## Style-brief tokens (style-brief.md section 12 + Additions)

figlib reads each of these tokens from `theme.css`. When one is missing, it falls back along a chain of token names; no colour values are written into figlib.

| token | figlib use | fallback chain (names) |
|---|---|---|
| `--fig-surface-top` / `--fig-surface-bottom` / `--fig-surface-bottom-light` | surfaces: two-sided solid fills. With `fill:'top'` (the default) the upper face is top and the underside is bottom. With `fill:'bottom'` the upper face is bottom and the underside is bottom-light | `--color-surface-*` → `--fig-highlight` / `--fig-region-fill` |
| `--fig-surface-specularity` | Phong shininess for surfaces and solids (Specularity[White, 100]); same units as three.js `shininess`, default 100 | 100 |
| `--fig-light-preset` | `neutral` (default) = white light; any other value uses `--fig-light-color` if it is set | `neutral` |
| `--fig-surface-mesh` | level curves drawn on a surface | `--fig-curve-3` |
| `--fig-contour`, `--fig-contour-width` | 2D level curves (lines only), floor contours (thin), and width of the level curves on a surface | `--fig-ink`; `--fig-line-width` |
| `--fig-plane` | a z = c level plane drawn on its own. If the colour has its own alpha (such as `color-mix(… 35%, transparent)`), that alpha is the opacity; otherwise `--fig-plane-opacity` is used | `--fig-surface-top` → `--fig-highlight` |
| `--fig-plane-with-surface` | the z = c level plane drawn together with a surface (`surfaceFigure`) | `--fig-plane` |
| `--fig-vector-3d` | default arrow colour in 3D vector fields | `--fig-curve-1` |
| `--fig-stream`, `--fig-stream-width` | flow lines (streams), with arrow tips in 2D | `--fig-curve-2`; `--fig-line-width-thin` |
| `--fig-field`, `--fig-normal`, `--fig-curl`, `--fig-tangent`, `--fig-position` | available as `color:'field'` and so on, and as `T.colors.*` | `--color-*` / curve tokens |
| `--fig-glyph-accent`, `--fig-region-fill-negative` | `T.colors.glyph`, `T.colors.region_fill_negative` | curve-1 / region-fill |
| `--fig-3d-box` | default 3D frame when a figure doesn't set `axes`. `none` = Boxed → False (the three front axis edges with ticks), `edges` = adds the floor outline, `full` = the whole box | `none` |
| `--fig-view-azimuth` / `--fig-view-elevation` | default camera when a figure doesn't set `view` | 37 / 17 (ViewPoint {4, 3, 1.5}) |
| `--fig-box-ratio-z` | z box ratio for surfaces when a figure doesn't set `aspect` | 0.4 |

`surfaceFigure` options:
- `colorBy: 'height'` brings back the height colormap (`--fig-surface-colormap`) for the surface, the floor and the contour panel.
- `fill: 'top' | 'bottom'` picks the two-sided colour pair.
- `opacity` overrides `--fig-surface-opacity` for one figure.

The static pipeline (`calc3-figures/static`, `surface3d(…, color_by=, fill=, levels=)`) follows the same rules. Lit surfaces are PNG-only.

## 3D building blocks (for 13.2 onward)

`core/shapes3d.js` draws into a `Scene3D`; `components/space3d.js` wraps it as a whole figure. Both are exported from `index.js`.
Every color, width, dash and opacity comes from a token (the names are listed below). No literals.

**Layer3D** (`new Layer3D(scene, T, key)`) is a retained layer. Call `clear()`, add blocks, then `commit()`. Rebuild it only when its inputs change. `dispose()` frees its GPU objects.

| block | options |
|---|---|
| `axes(o)` | `show:{x,y,z}`, `labels` (default x/y/z in the axis colors), `ticks` (count or false), `arrows`, `octants` (`'all'`, or a list such as `['+++','+-+']`) for faint sign hints like (+, −, +) at the octant centers. Right-handed and drawn through the origin. |
| `coordPlanes(o)` | `xy`, `yz`, `xz` (booleans), `grid`, `labels`. Each plane is a translucent quad in `--fig-plane-xy/-yz/-xz`, falling back to `--fig-plane`. Its alpha comes from the token. |
| `point(o)` | `p:[x,y,z]`, `label`, `coords` (appends the TeX "(3, 2, 2.5)"), `color`, `marker`, `drop` (dashed segment to the xy-plane), `box` (the dashed coordinate box back to the three planes), `projections` (dots at the box's shadows). Dashes use `--fig-dash` in `--fig-muted`. |
| `vector(o)` | `from`, then `to` or `v`; `color` (a theme key such as `vector_3d`, `vector_u`, `vector_v`, `vector_w`, `vector_result` or `normal`), `width`, `label` (bold math), `legs` (dashed x, y and z component legs in the axis colors), `dash`. Heads are `--fig-arrow-size`, capped at 0.6 × length. |
| `sphere(o)` | `center`, `radius`, `fill` (`top` or `bottom`), `opacity`, `mesh` (rings and meridians in `--fig-surface-mesh`), `rings`, `label`. It is two-sided and lit. |
| `plane(o)` | either `{normal, point}` or `{coef:[a,b,c,d]}` for ax+by+cz=d; also `fill`, `opacity`, `mesh`, `lines` (mesh lines per direction), `outline`, `label`, `bounds`. It is clipped to the box and is two-sided. |

The helpers are also exported. `planePolygon(n, d, box)` returns the plane clipped to the box. `clipLine(o, dir, box)` uses the slab method. `rayPlane(ray, n, d)` and `rayLine(ray, q, u)` handle picking. `planeBasis(n)` returns two in-plane unit vectors.

**`Scene3D.ray(px, py)`** returns `{o, d}` in **data** coordinates for a panel pixel, so a locator can unproject with it. **fatLines** takes `dash:[on, off]` in CSS px. It is screen-space and perspective-corrected, and it is used for every dashed 3D line.

**`space3dFigure(cfg)`** returns a full `TB.defineFigure` spec with one WebGL panel, `space`.

```js
TB.defineFigure('fig-13-2-1', space3dFigure({
  alt, fallback: { src: './static/fig-13-2-1.png', alt, exists: true },
  x: [-1, 4], y: [-1, 4], z: [-1, 4], view: { azimuth: 30, elevation: 22, zoom: 1.25 },
  axes: { ticks: 5, octants: 'all', when: 'oct' },
  planes: { xy: true, yz: false, xz: false },                      // a checkbox for each, unless toggle:false
  drag: { name: 'P', init: [3, 2, 2.5], box: true, boxToggle: 'box' },   // free: an "x, y | z" setter picks the drag mode
  // constrained: drag: { name: 'Q', init, plane: { normal, point } }  or  line: { point, dir }
  points: [], vectors: [{ to: 'drag', label: '<b>p</b>', color: 'vector_3d', when: 'vec' }], spheres: [], eqPlanes: [],
  toggles: [{ name: 'box', label: 'Coordinate box' }, { name: 'vec', label: 'Position vector', init: false }],
  readout: (s, fmt) => ({ tex: `P = (${s.P.map((v) => fmt(v)).join(',\\,')})`, text: `P = (${s.P.join(', ')})` }),
}));
```

- Any item can carry `when: '<toggle name>'`. A `from` or `to` of `'drag'` means the dragged point (`from` defaults to the origin).
- The **draggable point** is the library's own `locator` with a 3D value, so touch, mouse, Pencil and the keyboard all go through tb-controls. Unprojection goes through `registerProjection`:
  - with `plane` or `line`, it uses ray ∩ constraint;
  - free in "x, y" mode, it uses the horizontal plane through the point;
  - free in "z" mode, it uses the vertical line through it.
- `constrain` clamps the point to the box and keeps it exactly on the plane. A move that would leave the box is refused, and the point stays where it was.
- The `init` point must lie on its constraint.
- Lifecycle: one WebGL context per figure, created in `init` and released in `dispose`, so it counts against the page's WebGL cap like every other 3D figure. Each layer is rebuilt only when its signature changes. `themeChanged` rebuilds them all.

**Colour resolution (theme.js).** Every colour token is resolved robustly:
- A value the engine can't hand straight to THREE.Color, such as `color-mix()`, `var()` chains, `oklch()`/`lab()` or `color(display-p3 …)`, is applied to a hidden probe element through a custom property, so no inline colour style is set. figlib reads the probe's computed colour.
- `parseCssColor()` parses rgb/rgba, `color(srgb | srgb-linear | display-p3 | xyz …)`, oklab/oklch and lab/lch. A 1×1 canvas is the last resort.
- The result is RGB plus alpha. A colour's alpha (in `T.colorAlpha`) becomes the fill opacity when the theme doesn't set the matching opacity token: `T.fillOpacity(colourKey, opacityKey)` and `Layer3D.planeOpacity()`. If both are set, they are not multiplied.
- `calc3-figures/tools/verify_tokens.py` checks every colour token against the engine's own rendering in Chromium, WebKit and Firefox.

**Translucency and framing.**
- Spheres use `--fig-solid-opacity` (default 0.4), with no depth writes and two passes: back faces at 0.6×, then front faces. The inside and the far side show through.
- Equation planes default to `fill:'plane'`: the flat `--fig-plane` colour, unlit, so it matches the token exactly. Use `fill:'top'|'bottom'` for the lit two-sided surface colours.
- Vectors default to `front:true`. They are drawn after the translucent surfaces, so a surface never washes them out. Vector and point names get a stronger `--fig-bg` halo.
- `Scene3D.fitTo(points, {fill})` frames and centres the home view on the visible objects. `space3dFigure` calls it once with the axes, planes, spheres and starting point/vectors at fill 0.9. Turn it off with `cfg.fit:false`, or pass a number to change the fill.

**Labels and readout (3D).**
- `Scene3D` option `avoidLabels` (on in `space3dFigure`) runs screen-space label avoidance after projection.
  - Point and vector names (`prio:3`) are placed first and nudged off each other, off `scene.avoid` (the drag handle), and off the live corner pill / Done button.
  - Axis names (`prio:2`) come next.
  - Tick labels (`prio:1`, grouped by `tick`/`ti`) are thinned to every other one, or every third, when the axis is short on screen. Any tick label that still overlaps something is hidden.
  - Halos stay.
  - On phone-width screens, negative tick labels are hidden.
- The readout wraps at its `·` separators first. The dot ends a line and never starts one.
- The readout keeps clear of the library's Interact toggle. Its measured footprint, when it is shown and level with the readout, becomes right padding through `--fl-readout-reserve`. A shared overlay-chrome watcher (cover / pill / toggle, plus `tb:interact`) keeps this and label placement current.
- **Fit:** `fitTo(core, {fill: 0.9, soft})` fits the projected screen bounds of the core points (objects, plus the axes inside the box) to 90% of the limiting dimension below the readout, and centres them. Soft points (axis tips beyond the box, axis names) only have to stay one label size inside the panel edge.

**Static PNGs for lit 3D figures.** These are rendered from the interactive three.js scene itself, so static and interactive cannot drift apart.
- `calc3-figures/static/webgl_render.py` drives headless Chromium with the real library and `theme.css`. It opens the figure in its starting state in mouse mode with the readout hidden, re-fits, captures the plot canvas, crops to the drawn content and adds a 5% margin of `--fig-bg`.
- A static module opts in with `WEBGL = '<interactive figure path>'`. Line-only SVG figures stay on matplotlib.
- Surfaces get a depth pre-pass in `surfaceFigure` (turn it off with `cfg.seeThrough: true`). A translucent surface still hides its far side, far-side level curves and the floor contours under it, per pixel, in both outputs.
- Frame tick labels take part in label avoidance.

Demos: `demos/demo-space-point.js` (`figlib-demo-space-point`) and `demos/demo-sphere-plane.js` (`figlib-demo-sphere-plane`). Their `exists:true` fallbacks are rendered by `calc3-figures/static/figures/demo_space_point.py` and `demo_sphere_plane.py`. The `c3style.py` helpers for those are `sphere_faces`, `plane_faces`, `plane_polygon`, `clip_line`, `draw_split`, `draw_faces` and `arrow3d`.

**Tokens read here:**
- `--fig-vector-u`, `--fig-vector-v`, `--fig-vector-w` and `--fig-vector-result`. Until they are defined, they alias to `--fig-curve-1`, `--fig-curve-2`, `--fig-curve-3` and `--fig-highlight`.
- `--fig-plane-xy`, `--fig-plane-yz` and `--fig-plane-xz`, now in theme.css. Each is tinted with its perpendicular axis's colour at 16–18%, and that alpha is used as its opacity, ahead of `--fig-plane-opacity`. When one is unset it falls back to `--fig-plane`.
- `--fig-dash`, a pair of multiples of the line width (default `3 2`). It is never read as px. figlib 3D (`dashPx = d × width`), vectors2d and the static pipeline (matplotlib `lines.dashed_pattern`, scaled by line width) all use the same rule.
- `--fig-solid-opacity`, the opacity of closed translucent solids such as spheres (default 0.4).
- Existing tokens: `--fig-vector-3d`, `--fig-normal`, `--fig-surface-mesh`, `--fig-axis-x/y/z`, `--fig-muted`, `--fig-point-size` and `--fig-arrow-size`.

## Device matrix

`/workspace/calc3-figures/tools/verify_matrix.py [name-substring …]` runs every demo against the real `tb-controls.js` under `/calc3/` on 16 device profiles:
iPad (portrait, portrait two-panel, landscape, mini, Pro 12.9; touch and pen), iPhone (SE, 15, 15 landscape), Pixel 7, an Android tablet, Chromebook (mouse, touch and keyboard), Windows/Edge 1366 and 1920, MacBook (Safari and Chrome) and Firefox.
Results go to `calc3-figures/screenshots/devices/summary.md|json`, with one screenshot per device class.
WebKit and Firefox touch is synthetic (PointerEvents); real iOS and iPadOS devices still need a hands-on check.
