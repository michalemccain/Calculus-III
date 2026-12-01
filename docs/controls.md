# Interactive figure control library

`assets/tb-controls.js` drives every interactive figure in the Interactive Textbook (Calculus III, MATH V21C, Ventura College). It's an ES module. It exports `TB`, and when it loads it boots every `[data-tb-figure]` element on the page.

| File | Role |
|---|---|
| `assets/tb-controls.js` | Public entry point: re-exports `TB` and boots the page |
| `assets/controls/_core.js` | Registry, figure lifecycle, layout, gestures, theme, `ctx` and `state` |
| `assets/controls/<type>.js` | One file per control type (`slider.js`, `animator.js`, …) |
| `assets/controls.css` | All control, panel and overlay styles. Reads only `var(--ctrl-*)`, `var(--fig-*)` and site tokens |
| `assets/theme.css` | The single theme file. The `--ctrl-*` tokens added by this library are in the marked "tb-controls tokens" block |
| `figures/interactive/ch0/fig-0-0-1.js` | Demo figure that uses every built-in control (svg panel plus canvas panel) |
| `figures/interactive/ch0/fig-0-0-2.js` | Minimal WebGL figure used by the lifecycle test |
| `harness/*.html` | Local test pages (controls demo, lifecycle, figlib integration) |
| `scripts/check_figures.py` | Playwright check (desktop, phone, five iPad sizes, the LaTeX test page) |

## URLs: everything is relative

The site is hosted under a project subpath (for example `https://user.github.io/repo/`), so **no file may use a root-absolute URL (`/...`)**.

- **Page:** `<script type="module" src="assets/tb-controls.js"></script>`, with the path relative to the page (for example `../assets/...` one level down).
- **Figure markup:** `data-tb-module` is relative to the page, for example `./figures/interactive/ch0/fig-0-0-1.js`. The library resolves it with `new URL(el.dataset.tbModule, document.baseURI)` before calling `import()`.
- **Library files:** the library loads `controls/<type>.js`, `controls.css` and the optional `figlib/theme.js` relative to itself, using `new URL(…, import.meta.url)`.
- **Figure modules:** these import TB relatively. From `figures/interactive/chC/` that is `import { TB } from '../../../assets/tb-controls.js';`. A page and its figures must resolve to the same `tb-controls.js` URL. As a safety net, the library also keeps one shared instance on `globalThis.__TB`.

## Page markup (emitted by the build for `\interactivefigure{ID}{caption}`)

```html
<figure class="tb-figure tb-figure--interactive" id="fig-2-3-1" data-tb-figure="fig-2-3-1"
        data-tb-module="./figures/interactive/ch2/fig-2-3-1.js">
  <div class="tb-figure__mount"></div>
  <noscript>…static fallback…</noscript>
  <figcaption>Figure 2.3.1 …</figcaption>
</figure>
```

**Lazy loading:** an IntersectionObserver calls `import()` on the module once the figure comes within about 600 px of the viewport. The module then calls `TB.defineFigure(id, def)`. If `controls.css` isn't already linked, the library injects a `<link>` to it.

## `TB.defineFigure(id, def)`

```js
import { TB } from '../../../assets/tb-controls.js';

TB.defineFigure('fig-2-3-1', {
  alt: 'Long description for screen readers and print',
  fallback: { src: new URL('../../static/ch2/fig-2-3-1.png', import.meta.url).href, alt: '…', exists: true },  // shown if the figure fails
  tapToInteract: 'corner',   // 'corner' (default) | 'center' | false; a panel may override it
  panels: [{ name: 'curve', kind: 'svg' }, { name: 'graph', kind: 'canvas', tapToInteract: false }],   // kind: 'svg' | 'canvas' | 'webgl'
  controls: [
    { type: 'slider', name: 'a', label: 'Frequency a', min: 1, max: 6, step: 1, init: 3 },
    { type: 'reset' }
  ],
  init(ctx) { /* build drawing objects in ctx.panels[name].el; register projections */ },
  render(state, ctx) { /* draw from state; check state.changed to skip heavy work */ },
  dispose(ctx) { /* free WebGL contexts, listeners, etc. */ }
});
```

- **Fallback:** shown only when the figure fails to load or init. The `<img>` is added only when `exists: true` confirms the file is there, because any request for a missing file (img, `Image()`, even `fetch` HEAD) logs a 404 in the console. Without `exists: true` the alt text is shown instead. `check_figures.py` lists fallback PNGs.
- **`init` value:** each control's starting value is `init`. `value` is accepted as an alias, so figlib configs work unchanged.
- **Panels:** `ctx.panels[name].el` is an empty `<div>` sized by the layout, and the figure appends its own `<svg>`, `<canvas>` or WebGL canvas. Panels sit side by side only when the figure's own panel area is at least `--ctrl-panel-row-min` wide (640 px by default, set in theme.css; `def.rowMinWidth` overrides it for one figure). A ResizeObserver on the figure decides this, not the viewport, so the 42rem desktop column stacks two panels at full width instead of squeezing them. The current layout is exposed as `data-tb-panels="row"|"stack"` on the figure. Controls sit in a left column inside the rounded `--fig-frame-bg` frame at 1100 px and wider, and above the panels below that.
- **Panel height cap:** no panel is taller than `--ctrl-panel-max-vh` (85) percent of the viewport (`dvh` where supported, `vh` otherwise), so stacked panels on an iPhone in landscape (844×390) fit on screen. The aspect ratio gives way to the cap, and `ctx.width`/`height` and `ctx.panels[name].width`/`height` report the capped size.
- **Resize handling:** the ResizeObserver callback only schedules `layout()` for the next animation frame, and `layout()` ignores sizes that haven't changed. Nothing changes layout inside the observer callback, so WebKit's "ResizeObserver loop completed with undelivered notifications" can't happen.

### `state`

- **Control values:** one plain (cloned) value per control, keyed by control name.
- **`state.changed`:** a `Set` of the names that changed since the last render.
  - The first render after `init` lists every control.
  - Animation ticks, and `ctx.requestRender()` calls made while nothing else changed, give an **empty** set.
  - `'__theme'` is in the set after a theme change. `'reset'` (the reset control's name) is in it after a reset, together with every control whose value actually changed.
- **`state.time`:** seconds of playback, present only while an animator is running.

### `ctx`

| Member | Meaning |
|---|---|
| `el` | the `<figure>` element |
| `panels[name]` | `{ el, kind, width, height }` |
| `width`, `height`, `dpr` | size of the panel area and `devicePixelRatio`. These are updated before the `onResize` callbacks run |
| `onResize(cb)` | called whenever the panel area changes size (a re-render follows automatically) |
| `setControl(name, v)` | pushes a value back into a control: updates its UI, adds it to `state.changed`, and re-renders |
| `setControlEnabled(name, on)` | enables or disables a control. While it's disabled, the control gets `aria-disabled="true"` and the `is-disabled` class (opacity `--ctrl-disabled-opacity`). Native inputs, buttons and selects get `disabled`. Custom focusables and the control's plot handles (locators) get `tabindex="-1"`, so they leave the tab order, and pointer and keyboard input is ignored. The value is kept. Also `isControlEnabled(name)`, `TB.setControlEnabled(figId, name, on)`, and `disabled: true` in a control spec to start disabled |
| `requestRender()` | schedules a render (deduplicated per frame) |
| `theme` | from `figlib/theme.js` `readTheme()` when that file exists, otherwise a built-in fallback reader with the same shape: `colors`, `curves[6]`, `colormap(t) -> [r,g,b]`, `sizes`, `opacity`, `fonts`, `light`, `shading`, `axes`, `highlight`, `ui` |
| `registerProjection(panel, { project, unproject })` | `project(p) -> [px, py]` in panel pixels. `unproject(px, py) -> p` or `null`. Locators use it, which is how a locator drags across a 3D surface or plane |
| `reducedMotion`, `touch` | booleans (`touch` is the input mode when the figure went live; see Touch gestures) |

### Lifecycle

- **Init:** runs when the figure comes near the viewport.
- **Dispose:** runs when it is more than about 2400 px away. The panel contents are destroyed. Control values persist and the figure rebuilds when it returns.
- **WebGL cap:** at most **8** WebGL figures are live at once. The oldest is evicted first and shows a 44 px "Show interactive figure" button.
- **Animators:** they pause while their figure is offscreen and resume when it is back in view. With `prefers-reduced-motion: reduce`, an animator never autoplays.

### Theme

- **Events:** a change in theme fires `tb:themechange` on `document`, and every live figure re-renders with `'__theme'` in `state.changed` and a fresh `ctx.theme`.
- **What counts as a change:** the library itself watches `class`, `style` and `data-theme` on `<html>`, plus `prefers-color-scheme`. Other code can call `TB.notifyThemeChange()` or dispatch the event.

### Touch gestures (one shared behavior)

- **Input mode is decided per event, not by guessing the device:**
  - **Before any pointer event:** the starting mode comes from `matchMedia`. A fine pointer anywhere (`any-pointer: fine`) together with a primary pointer that isn't coarse gives **mouse** mode; otherwise the mode is **touch**.
  - **After that:** every `pointerdown`, and every mouse or pen `pointermove`, is seen at the document in the capture phase and sets the mode from `event.pointerType`. `touch` gives touch mode; `mouse` or `pen` gives mouse mode.
  - **Trackpad Chromebook:** it switches back and forth as the student moves between the trackpad and the screen. The first touch after using the trackpad lands on the plot as an interaction (the browser fixes `touch-action` before the event arrives); from then on, touches scroll until "Tap to interact". `TB.utils.isTouchFirst()` and `TB.utils.currentInputMode()` report the current mode.
- **Mouse mode:** plots are always interactive.
- **Touch mode:** each plot panel is in **scroll mode**, with a 44 px **Interact** toggle at the top right and a compact 44 px "Tap to interact" pill at the bottom right that leaves the plot visible. A tap anywhere on the plot enters interact mode, which sets `touch-action: none` on that plot surface only, and the toggle reads **Done**. `tapToInteract: false` (on the figure or one panel) hides the pill while keeping tap to interact and the toggle; `'center'` restores the large centred pill.
- **Back to scroll mode:** tap Done, tap outside the figure, or press Escape.
- **Always available:** the controls column always works, and locator handles stay draggable in scroll mode.

## Built-in controls

All of them use pointer events, so touch, pen and mouse behave the same. Every tap target carries the `tb-target` class and is at least 44 × 44 CSS px. Each control has an ARIA role and label and a visible focus ring.

| type | options | value | keyboard |
|---|---|---|---|
| `slider` | `min, max, step, pageStep, editable, format(v, state)` | number | arrows ±step (Shift ×10), PageUp/PageDown ±10 steps, Home/End; editable box: Enter commits, Escape reverts |
| `animator` | `min, max, step, duration` (s per sweep), `speed, speeds, loop: 'repeat'\|'bounce'\|'once', playing` | number | scrubber like a slider; buttons for step back, play/pause, step forward, loop mode, plus a speed menu; Space/Enter |
| `slider2d` | `min:[x,y], max:[x,y], step` | `[x, y]` | arrows (Shift ×10), PageUp/PageDown (y), Home/End (x) |
| `locator` | `panel` or `panels`, `init` (a point, or an array of points), `min, max, step, snap, constrain(p, state, i), row` | point, or array of points | arrows nudge (Shift ×10), Home returns to start |
| `checkbox` (alias `toggle`) | `title` | boolean | Space |
| `setter` (alias `choice`) | `options, appearance: 'bar'\|'radio'` | option value | arrows, Home/End (bar uses a roving tab stop) |
| `popup` | `options` | option value | native select |
| `input` | `kind: 'number'\|'text', min, max, integer, validate(v, state) -> true\|false\|'message'` | number or string | Enter commits, Escape reverts; invalid entries set `aria-invalid` and show a message |
| `color` | `init: '#rrggbb'`, `'--fig-curve-1'` or `'var(--token)'` | `'#rrggbb'` | native color input, themed |
| `reset` | `label` | none | returns every control to its init value |
| `button` | `label, title` | none | a press puts its name in `state.changed` |

Every control accepts `name`, `label`, `init`, `format(v, state)` (readouts and `aria-valuetext`), `hidden` and `disabled`.

- **`format(v, state)` timing:** it is first called after every control exists, so `state` always holds every control's value, with this control's new value already in it. While the controls are being built, the default formatter is used instead.
- **Return value:** a string, or `{ tex, text }`. TeX is rendered with KaTeX into the readout, using `window.katex` if present, else the vendored `assets/questions/vendor/katex.mjs`, with the book's `\vecb`, `\norm`, `\abs` and `\R` macros. `text` is used for `aria-valuetext` and as the fallback.
- **Locator `color`:** a theme token name, such as `color: '--fig-vector-u'`, or an array with one name per point. It colors the handle through a generated rule (no inline styles). `options` can be `[{ value, label, title }]` or plain values.

## Adding a new control type

To add a type, add **one file**: `assets/controls/<type>.js`. When a figure uses a type that isn't registered yet, the library imports `./controls/<type>.js` (relative to itself) and expects that file to register it. Type names are lowercase letters, digits and hyphens.

```js
// assets/controls/stepper.js: a −/+ number stepper
import { TB, h, clamp } from './_core.js';

TB.registerControl('stepper', {
  // `this` is a fresh per-control instance (Object.create(def)); store per-instance state on it.
  create(el, opts, api) {
    this.v = opts.init ?? 0;
    this.out = h('output', { class: 'tb-readout' });
    const minus = h('button', { type: 'button', class: 'tb-button tb-target', 'aria-label': `Decrease ${opts.label}`, text: '−' });
    const plus = h('button', { type: 'button', class: 'tb-button tb-target', 'aria-label': `Increase ${opts.label}`, text: '+' });
    const bump = (d) => { this.v = clamp(this.v + d, opts.min ?? -Infinity, opts.max ?? Infinity); this.sync(); api.emit(this.v); };
    minus.addEventListener('click', () => bump(-(opts.step || 1)));
    plus.addEventListener('click', () => bump(opts.step || 1));
    el.append(h('span', { class: 'tb-ctrl__label', text: opts.label }), h('div', { class: 'tb-ctrl__row' }, minus, this.out, plus));
    this.api = api; this.sync();
  },
  sync() { this.out.textContent = this.api.format(this.v); },
  get() { return this.v; },          // current value (required unless valueless: true)
  set(v) { this.v = v; this.sync(); },  // update the UI only; do not emit (required unless valueless)
  reset(init) { this.set(init); },   // optional; the default is set(init)
  refresh(state) { this.sync(); }    // optional; called after any control changes (format may depend on state)
});
```

Then use `{ type: 'stepper', name: 'n', label: 'Terms', init: 3, min: 1, max: 20 }` in any figure.

- **Registering from elsewhere:** a control can also be registered from any module that imports `TB` (for example a figure file), with `TB.registerControl(...)`, before the figure needs it.
- **Valueless controls:** set `valueless: true` for controls without a value (buttons). Call `api.pulse()` to announce a press.
- **Styling:** use `tb-target` on every tappable element (it gets the 44 px minimum and the focus ring), plus the existing classes (`tb-button`, `tb-readout`, `tb-ctrl__label`, `tb-ctrl__row`). Any new CSS goes in `assets/controls.css` and uses only `var(--ctrl-*)` and site tokens. New tokens go in the tb-controls block of `assets/theme.css`.

**The `api` passed to `create`:**

| Member | Meaning |
|---|---|
| `emit(v, { silent })` | the user changed the value: stores it, adds it to `state.changed` (unless `silent`), and re-renders |
| `pulse()` | for valueless controls: adds the name to `state.changed` |
| `value()`, `state()`, `initial()` | current value, live figure state, and the control's starting value |
| `format(v, fallback?)` | applies `opts.format(v, state)`, or the default formatter (string or `{tex, text}`) |
| `formatText(v, fallback?)` | the same, always as plain text (for `aria-valuetext`) |
| `setReadout(el, formatted)` | writes a string or renders `{tex}` into a readout element |
| `enabled()` | false while `setControlEnabled(name, false)` is in effect. A control may also define `setEnabled(on)` to react |
| `uid(suffix)` | a unique DOM id |
| `panel(name)` | `{ el, wrap, kind }`; `wrap` is the positioned panel box for overlays such as handles |
| `panelNames()` | names of the figure's panels |
| `projection(name)` | the panel's registered projection, or `null` |
| `onRender(cb)`, `onLayout(cb)`, `onVisibility(cb)`, `onLive(cb)` | hooks for after each render, after layout changes, on visibility changes and on live/dispose |
| `isVisible()`, `isLive()`, `reducedMotion()` | booleans |
| `setTime(t)` | sets `state.time` |
| `requestRender()` | schedules a render |
| `resetAll()` | returns every control to its starting value |

Helpers are exported from `_core.js` and also available as `TB.utils`: `setReadout`, `readoutText`, `tokenColorAttr`, `isTouchFirst`, `currentInputMode`, `h`, `icon`, `clamp`, `snap`, `fmtNumber`, `resolveToken`, `cssColorToHex`, `clone`, `same`.

## Testing

Run the check with:

```bash
venv/bin/python scripts/check_figures.py
```

`scripts/check.py` also runs it after its own checks.

**Where it runs:** pages are served only under `/tb-subpath-test/`. The full control battery runs on the harness at desktop, phone and the five iPad sizes (touch emulation), and again on `site-output/00-00-01-latex-test.html` at desktop, iPad 10 portrait and phone.

**What it checks:**
- every control changes by tap or drag and by keyboard
- reset restores every value
- the animator plays, pauses and steps; ticks have an empty `state.changed`
- tap to interact, Done, and tap outside
- 44 px targets
- panel layout (from the figure's own width) and controls layout
- dispose and rebuild, offscreen pause
- the 8-figure WebGL cap and eviction order
- reduced motion
- library options on `harness/features.html` (`fig-0-0-3`) at desktop, iPad 10 portrait and phone: the corner pill or no pill, `setControlEnabled` (ARIA, tab order, ignored drags, re-enable), token-colored locator handles, `format` never seeing an empty state, `{tex}` readouts, a missing fallback PNG with no HTTP error, and a confirmed PNG that renders
- input mode on a trackpad and touch device (1366×768, `has_touch`): a mouse move switches to mouse mode, a touch switches to touch mode, and tap to interact works after switching
- the panel height cap at 844×390, and that `ctx` panel sizes match the capped surfaces
- the real 13.1 figures on the built `site-output/13-01-*.html` pages at desktop, iPad 10 portrait, phone and phone landscape: live, corner pill, tap to interact, keyboard, reset, 44 px, no console or HTTP errors. Screenshots go to `screenshots-review/ch13/` (set `TB_SKIP_CH13=1` to skip)
- WebKit (if Playwright's webkit is installed): no "ResizeObserver loop" or other console errors on the feature harness, the demo and two 13.1 pages, including after a rotate or resize
- static: no hard-coded colors in our JS and CSS, `figures/interactive/ch*/` or `figlib/` (`figlib/vendor/` is excluded as third-party). Color functions are flagged only when they have color-like arguments, so a helper such as `lab(x, y, text)` isn't flagged
- theme change
- figlib integration
- no console errors, no hard-coded colors, no root-absolute URLs

**Screenshots:** saved as `screenshots-review/fig-0-0-1--<viewport>.png` and `fig-0-0-1--latex-test--<viewport>.png`.

**Previewing the harness by hand:** `python3 -m http.server 8010 -d /workspace/textbook-site`, then open `http://127.0.0.1:8010/harness/controls-demo.html`.
