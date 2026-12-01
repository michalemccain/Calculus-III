#!/usr/bin/env python3
"""Check the interactive-figure control library (assets/tb-controls.js) in a real browser.

Loads harness/controls-demo.html (demo figure fig-0-0-1 uses every built-in control),
harness/lifecycle.html (WebGL cap, eviction, reduced motion), harness/figlib-integration.html (WebGL
panel + locator through a 3D projection) and, if built, site-output/00-00-01-latex-test.html, where the
full fig-0-0-1 battery runs again. Pages are served only under a subpath (/tb-subpath-test/), like a
GitHub Pages project site, so any root-absolute URL fails.

At desktop, phone and the five iPad sizes (touch emulation) it verifies that every control changes
state by tap/drag and by keyboard, reset restores every value, the animator plays/pauses/steps,
tap-to-interact + Done + tap-outside work, every control target is at least 44x44 CSS px, the panel
and control layout, dispose/rebuild, theme-change re-render, and that there are no console errors.

Screenshots: screenshots-review/fig-0-0-1--<viewport>.png
Exit code 0 = pass. Run:  venv/bin/python scripts/check_figures.py
"""
from __future__ import annotations

import http.server
import json
import math
import os
import re
import sys
import threading
import traceback
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "site-output"
SHOT_DIR = ROOT / "screenshots-review"
LATEX_PAGE = "00-00-01-latex-test.html"
FIG = "fig-0-0-1"
MIN = 44
IPAD_UA = ("Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 "
           "(KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1")
PHONE_UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1")

VIEWPORTS_ALL = [
    ("desktop", 1280, 800, False),
    ("phone", 390, 844, True),
    ("ipad-mini-portrait", 744, 1133, True),
    ("ipad-10-portrait", 820, 1180, True),
    ("ipad-10-landscape", 1180, 820, True),
    ("ipad-pro-13-portrait", 1032, 1376, True),
    ("ipad-pro-13-landscape", 1376, 1032, True),
]
VIEWPORTS = [v for v in VIEWPORTS_ALL if not os.environ.get("TB_ONLY") or v[0] in os.environ["TB_ONLY"].split(",")]

TAU = math.pi * 2


def curve_point(st, s):
    a, k, d = st["a"], st["k"], st["phase"]
    if st["family"] == "rose":
        r, th = math.cos(TAU * a * s + d), TAU * k * s
        p = [r * math.cos(th), r * math.sin(th)]
    elif st["family"] == "trochoid":
        th = TAU * s
        p = [(math.cos(k * th) + 0.5 * math.cos(a * th + d)) / 1.5, (math.sin(k * th) + 0.5 * math.sin(a * th + d)) / 1.5]
    else:
        th = TAU * s
        p = [math.sin(a * th + d), math.sin(k * th)]
    return [st["center"][0] + st["scale"] * p[0], st["center"][1] + st["scale"] * p[1]]


def close(a, b, tol=1e-6):
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(close(x, y, tol) for x, y in zip(a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        return abs(a - b) <= tol
    return a == b


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):  # noqa: D401
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


SUBPATH = "/tb-subpath-test"   # pages are served ONLY under this prefix, like a GitHub Pages project site


class SubpathHandler(Quiet):
    prefix = SUBPATH

    def translate_path(self, path):
        if self.prefix:
            if not (path == self.prefix or path.startswith(self.prefix + "/")):
                return str(Path(self.directory) / "__no_such_file__")
            path = path[len(self.prefix):] or "/"
        return super().translate_path(path)


_SNAPSHOT: Path | None = None


def site_snapshot() -> Path:
    """Private copy of site-output for this run, so a concurrent scripts/build.py (lock + atomic swap) can never
    pull files out from under a check. Copied once per run; removed at exit."""
    global _SNAPSHOT
    if _SNAPSHOT is None:
        import atexit, shutil, tempfile, time
        tmp = Path(tempfile.mkdtemp(prefix="tbfig-site-"))
        for attempt in range(5):
            try:
                shutil.copytree(OUTPUT_DIR, tmp / "site")
                break
            except (shutil.Error, FileNotFoundError):
                shutil.rmtree(tmp / "site", ignore_errors=True); time.sleep(2)
        else:
            raise RuntimeError("could not snapshot site-output (a build kept swapping it)")
        atexit.register(lambda: shutil.rmtree(tmp, ignore_errors=True))
        _SNAPSHOT = tmp / "site"
    return _SNAPSHOT


def serve(directory: Path, prefix: str = SUBPATH):
    handler = type("H", (SubpathHandler,), {"prefix": prefix})
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), partial(handler, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


TARGETS_JS = """(min) => {
  const out = [];
  for (const el of document.querySelectorAll('.tb-figure .tb-target')) {
    if (el.closest('[hidden]')) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue;
    const fig = el.closest('[data-tb-figure]');
    out.push({ fig: fig && fig.id, what: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 50),
      w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, ok: r.width + 0.01 >= min && r.height + 0.01 >= min });
  }
  return out;
}"""


class Run:
    def __init__(self, page, name, touch, problems):
        self.page, self.name, self.touch, self.problems = page, name, touch, problems
        self.cdp = page.context.new_cdp_session(page) if touch else None

    def fail(self, msg):
        self.problems.append(f"[{self.name}] {msg}")

    def expect(self, cond, msg):
        if not cond:
            self.fail(msg)
        return cond

    def state(self, fig=FIG):
        return self.page.evaluate("(id) => window.__TB.getState(id)", fig)

    def initial(self, fig=FIG):
        return self.page.evaluate("(id) => window.__TB.getInitial(id)", fig)

    def settle(self, ms=80):
        self.page.wait_for_timeout(ms)

    def box(self, sel):
        loc = self.page.locator(sel).first
        # centre it, so a sticky site header can never cover the target
        loc.evaluate("e => e.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' })")
        self.settle(60)
        return loc.bounding_box()

    def tap_xy(self, x, y):
        if self.touch:
            # keep taps apart so the emulated touch screen never reads two taps as a double-tap gesture
            self.page.wait_for_timeout(350)
            self.page.touchscreen.tap(x, y)
        else:
            self.page.mouse.click(x, y)
        self.settle()

    def tap(self, sel, fx=0.5, fy=0.5):
        b = self.box(sel)
        x, y = b["x"] + b["width"] * fx, b["y"] + b["height"] * fy
        hit = self.page.locator(sel).first.evaluate("(t, [x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && (t === e || t.contains(e) || e.contains(t) || (t.control && t.control === e))); }", [x, y])
        if not hit:
            what = self.page.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.outerHTML.slice(0, 120) : null; }", [x, y])
            self.fail(f"tap target {sel} is covered at ({x:.0f}, {y:.0f}) by {what}")
        self.tap_xy(x, y)

    def drag_xy(self, x0, y0, x1, y1, steps=10):
        if self.touch:
            send = self.cdp.send
            send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
            for i in range(1, steps + 1):
                t = i / steps
                send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + (x1 - x0) * t, "y": y0 + (y1 - y0) * t}]})
            send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            m = self.page.mouse
            m.move(x0, y0); m.down(); m.move(x1, y1, steps=steps); m.up()
        self.settle(120)

    def focus(self, sel):
        self.page.locator(sel).first.scroll_into_view_if_needed()
        self.page.focus(sel)

    def key(self, sel, k):
        self.focus(sel)
        self.page.keyboard.press(k)
        self.settle()


def ctl(name, inner=""):
    return f"#{FIG} [data-control='{name}'] {inner}".strip()


def check_demo(r: Run, w: int, outside: str = "#outside"):
    page = r.page
    page.wait_for_function(f"document.getElementById('{FIG}') && document.getElementById('{FIG}').dataset.tbState === 'live'", timeout=15000)
    r.settle(300)
    init = r.initial()
    r.expect(init and set(init) >= {"family", "a", "k", "phase", "scale", "center", "t", "mark", "guide", "probe", "grid", "color"},
             f"initial state is missing controls: {init}")
    types = page.evaluate(f"Array.from(document.querySelectorAll('#{FIG} .tb-ctrl')).map(e => e.dataset.type)")
    for t in ["slider", "animator", "slider2d", "locator", "checkbox", "setter", "popup", "input", "color", "reset"]:
        r.expect(t in types, f"demo figure does not use control type {t}")
    page.evaluate("window.__tbTrace = []")

    # ---- layout ----
    lay = page.evaluate(f"""() => {{
      const f = document.getElementById('{FIG}');
      const c = f.querySelector('.tb-controls').getBoundingClientRect();
      const ps = Array.from(f.querySelectorAll('.tb-panel')).map(p => p.getBoundingClientRect());
      const pp = f.querySelector('.tb-panels').getBoundingClientRect();
      return {{ c: [c.left, c.top, c.right, c.bottom], p: ps.map(b => [b.left, b.top, b.right, b.bottom]), pp: [pp.left, pp.top, pp.right, pp.bottom] }};
    }}""")
    p1, p2 = lay["p"][0], lay["p"][1]
    area = lay["pp"][2] - lay["pp"][0]
    row_min = page.evaluate(f"parseFloat(getComputedStyle(document.getElementById('{FIG}')).getPropertyValue('--ctrl-panel-row-min')) || 640")
    if area >= row_min:
        r.expect(abs(p1[1] - p2[1]) < 2 and p2[0] >= p1[2] - 1, f"panels should sit side by side with {area:.0f}px of panel area: {lay['p']}")
    else:
        r.expect(p2[1] >= p1[3] - 1, f"panels should stack with only {area:.0f}px of panel area (< {row_min:.0f}): {lay['p']}")
        r.expect(p1[2] - p1[0] >= area - 2, f"stacked panels should use the full panel width ({p1[2] - p1[0]:.0f} of {area:.0f}px)")
    r.layout_mode = "row" if area >= row_min else "stack"
    r.expect(page.evaluate(f"document.getElementById('{FIG}').dataset.tbPanels") == r.layout_mode, "data-tb-panels should report the panel layout")
    fig_w = page.evaluate(f"document.getElementById('{FIG}').getBoundingClientRect().width")
    left_min = page.evaluate(
        f"parseFloat(getComputedStyle(document.getElementById('{FIG}')).getPropertyValue('--ctrl-controls-left-min')) || 800"
    )
    if fig_w >= left_min:
        r.expect(lay["c"][2] <= lay["pp"][0] + 1, f"controls should be in a left column with {fig_w:.0f}px figure width: {lay}")
    else:
        r.expect(lay["c"][3] <= lay["pp"][1] + 1, f"controls should stack above the plot with {fig_w:.0f}px figure width (< {left_min:.0f}): {lay}")

    # ---- tap targets ----
    targets = page.evaluate(TARGETS_JS, MIN)
    bad = [t for t in targets if not t["ok"]]
    for t in bad:
        r.fail(f"tap target too small: {t}")

    # ---- slider (tap + keyboard) ----
    r.tap(ctl("a", "input[type=range]"), 0.92, 0.5)
    r.expect(r.state()["a"] >= 5, f"slider a: tap near the right end should raise it (a={r.state()['a']})")
    rng = ctl("a", "input[type=range]")
    r.key(rng, "Home"); r.expect(r.state()["a"] == 1, "slider a: Home -> min")
    r.key(rng, "End"); r.expect(r.state()["a"] == 6, "slider a: End -> max")
    r.key(rng, "ArrowLeft"); r.expect(r.state()["a"] == 5, "slider a: ArrowLeft -> -step")
    r.key(rng, "PageDown"); r.expect(r.state()["a"] == 1, "slider a: PageDown -> -10 steps (clamped)")
    r.key(rng, "ArrowUp"); r.expect(r.state()["a"] == 2, "slider a: ArrowUp -> +step")
    # editable number on the phase slider
    num = ctl("phase", "input[type=number]")
    r.tap(num)
    page.fill(num, "1"); page.press(num, "Enter"); r.settle()
    r.expect(abs(r.state()["phase"] - 15 * math.pi / 48) < 1e-6, f"phase: typed 1 should snap to 15π/48 (got {r.state()['phase']})")
    r.key(ctl("phase", "input[type=range]"), "ArrowRight")
    r.expect(abs(r.state()["phase"] - 16 * math.pi / 48) < 1e-6, "phase: ArrowRight -> +π/48")

    # ---- setter bar ----
    r.tap(ctl("k", "button:has-text('4')"))
    r.expect(r.state()["k"] == 4, f"setter k: tap '4' (k={r.state()['k']})")
    r.key(ctl("k", "button[aria-checked=true]"), "ArrowLeft"); r.expect(r.state()["k"] == 3, "setter k: ArrowLeft")
    r.key(ctl("k", "button[aria-checked=true]"), "Home"); r.expect(r.state()["k"] == 1, "setter k: Home")
    r.key(ctl("k", "button[aria-checked=true]"), "End"); r.expect(r.state()["k"] == 4, "setter k: End")
    focused = page.evaluate("document.activeElement && document.activeElement.textContent")
    r.expect(focused == "4", "setter k: focus should follow the selection")

    # ---- setter radio ----
    r.tap(ctl("mark", "label:has-text('Velocity')"))
    r.expect(r.state()["mark"] == "velocity", "setter (radio) mark: tap 'Velocity arrow'")
    r.key(ctl("mark", "input:checked"), "ArrowUp"); r.expect(r.state()["mark"] == "position", "setter (radio) mark: ArrowUp")
    r.key(ctl("mark", "input:checked"), "ArrowDown"); r.expect(r.state()["mark"] == "velocity", "setter (radio) mark: ArrowDown")

    # ---- popup ----
    sel = ctl("family", "select")
    r.tap(sel)
    page.keyboard.press("Escape")
    page.select_option(sel, "1"); r.settle()
    r.expect(r.state()["family"] == "rose", "popup family: choose 'Rose'")
    r.key(sel, "ArrowDown"); r.expect(r.state()["family"] == "trochoid", f"popup family: ArrowDown (got {r.state()['family']})")

    # ---- input with validation ----
    inp = ctl("scale", "input")
    r.tap(inp)
    page.fill(inp, "abc"); page.press(inp, "Enter"); r.settle()
    r.expect(page.get_attribute(inp, "aria-invalid") == "true" and r.state()["scale"] == 1, "input scale: 'abc' must be rejected")
    page.fill(inp, "9"); page.press(inp, "Enter"); r.settle()
    r.expect(page.get_attribute(inp, "aria-invalid") == "true" and r.state()["scale"] == 1, "input scale: 9 is above max and must be rejected")
    page.fill(inp, "1.5"); page.press(inp, "Enter"); r.settle()
    r.expect(r.state()["scale"] == 1.5 and page.get_attribute(inp, "aria-invalid") is None, "input scale: 1.5 should apply")
    msg = page.text_content(ctl("scale", ".tb-input__error"))
    r.expect(not msg, "input scale: error message should clear after a valid entry")

    # ---- slider2d ----
    pad = ctl("center", ".tb-pad")
    r.tap(pad, 0.95, 0.05)
    c = r.state()["center"]; r.expect(c[0] > 0.8 and c[1] > 0.8, f"slider2d: tap top-right (got {c})")
    b = r.box(pad)
    r.drag_xy(b["x"] + b["width"] * 0.9, b["y"] + b["height"] * 0.1, b["x"] + b["width"] * 0.2, b["y"] + b["height"] * 0.8)
    c = r.state()["center"]; r.expect(c[0] < -0.4 and c[1] < -0.4, f"slider2d: drag to lower-left (got {c})")
    x0 = c[0]
    r.key(pad, "ArrowRight"); r.expect(abs(r.state()["center"][0] - (x0 + 0.05)) < 1e-6, "slider2d: ArrowRight")
    y0 = r.state()["center"][1]
    r.key(pad, "ArrowUp"); r.expect(abs(r.state()["center"][1] - (y0 + 0.05)) < 1e-6, "slider2d: ArrowUp")

    # ---- locator on the SVG panel (works in touch scroll mode too) ----
    h0 = f"#{FIG} .tb-locator[data-locator='guide'][data-index='0']"
    g0 = r.state()["guide"]
    b = r.box(h0)
    cx, cy = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    r.drag_xy(cx, cy, cx + 40, cy - 30)
    g1 = r.state()["guide"]
    r.expect(g1[0][0] > g0[0][0] + 0.2 and g1[0][1] > g0[0][1] + 0.2 and close(g1[1], g0[1]), f"locator guide: drag point 1 (before {g0}, after {g1})")
    r.expect(all(abs(v * 20 - round(v * 20)) < 1e-6 for v in g1[0]), f"locator guide: snap to 0.05 ({g1[0]})")
    r.key(h0, "ArrowUp"); r.expect(r.state()["guide"][0][1] > g1[0][1], "locator guide: ArrowUp")
    r.key(h0, "ArrowLeft"); r.expect(r.state()["guide"][0][0] < g1[0][0] + 0.01, "locator guide: ArrowLeft")
    if r.touch:
        r.expect(page.evaluate(f"!document.getElementById('{FIG}').classList.contains('is-interacting')"),
                 "dragging a locator should not switch the plot to interact mode")

    # ---- locator on the canvas panel with a constraint ----
    hp = f"#{FIG} .tb-locator[data-locator='probe']"
    p0 = r.state()["probe"]
    b = r.box(hp)
    cx, cy = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    r.drag_xy(cx, cy, cx + 50, cy + 60)
    st = r.state(); p1 = st["probe"]
    r.expect(p1[0] > p0[0] + 0.05, f"locator probe: drag right should increase t ({p0} -> {p1})")
    r.expect(abs(p1[1] - curve_point(st, p1[0])[0]) < 1e-6, f"locator probe: constraint keeps it on x(t) ({p1})")
    r.key(hp, "ArrowRight"); st = r.state()
    r.expect(st["probe"][0] > p1[0] and abs(st["probe"][1] - curve_point(st, st["probe"][0])[0]) < 1e-6, "locator probe: ArrowRight stays on x(t)")

    # ---- checkbox ----
    r.tap(ctl("grid", "label"))
    r.expect(r.state()["grid"] is False, "checkbox grid: tap toggles off")
    r.key(ctl("grid", "input"), "Space"); r.expect(r.state()["grid"] is True, "checkbox grid: Space toggles on")
    r.key(ctl("grid", "input"), "Space"); r.expect(r.state()["grid"] is False, "checkbox grid: Space toggles off")

    # ---- color ----
    col = ctl("color", "input[type=color]")
    r.expect(page.evaluate(f"document.querySelector(\"{col}\").tabIndex") >= 0, "color: must be keyboard focusable")
    r.box(col)
    page.fill(col, "#00754d"); r.settle()
    r.expect(r.state()["color"] == "#00754d", f"color: set via picker (got {r.state()['color']})")
    r.expect((page.text_content(ctl("color", "output")) or "").strip() == "#00754D", "color: hex readout")
    r.expect(init["color"] == page.evaluate("window.__TB.utils.cssColorToHex(getComputedStyle(document.documentElement).getPropertyValue('--fig-curve-1'))"),
             "color: init should come from the --fig-curve-1 token")

    # ---- animator ----
    play = ctl("t", ".tb-anim__play")
    page.evaluate("window.__tbTrace = []")
    r.tap(play); page.wait_for_timeout(700)
    st = r.state()
    r.expect(page.get_attribute(ctl("t"), "data-playing") == "true" and st["t"] > 0.02, f"animator: tap play (t={st['t']})")
    ticks = page.evaluate(f"window.__tbTrace.filter(e => e.id === '{FIG}')")
    r.expect(len(ticks) >= 5, f"animator: should render every frame while playing ({len(ticks)} renders)")
    r.expect(sum(1 for e in ticks if not e["changed"]) >= len(ticks) - 3, "animator: ticks should have an empty state.changed")
    r.expect(any(e.get("time") is not None and e["time"] > 0 for e in ticks), "animator: state.time while playing")
    r.tap(play); t1 = r.state()["t"]; page.wait_for_timeout(300)
    r.expect(page.get_attribute(ctl("t"), "data-playing") == "false" and r.state()["t"] == t1, "animator: tap pause stops it")
    r.tap(ctl("t", ".tb-anim__fwd"))
    exp = round((t1 + 0.02) / 0.02) * 0.02
    r.expect(abs(r.state()["t"] - min(1, exp)) < 1e-6, f"animator: step forward ({t1} -> {r.state()['t']})")
    t2 = r.state()["t"]
    r.tap(ctl("t", ".tb-anim__back")); r.expect(abs(r.state()["t"] - (t2 - 0.02)) < 1e-6, "animator: step back")
    r.tap(ctl("t", ".tb-anim__loop")); r.expect(page.get_attribute(ctl("t"), "data-loop") == "bounce", "animator: loop button -> bounce")
    page.select_option(ctl("t", ".tb-select--speed"), "2")
    r.key(play, "Space"); page.wait_for_timeout(300)
    r.expect(page.get_attribute(ctl("t"), "data-playing") == "true", "animator: Space on play button starts it")
    r.key(play, "Space")
    r.expect(page.get_attribute(ctl("t"), "data-playing") == "false", "animator: Space again pauses it")
    t3 = r.state()["t"]
    r.key(ctl("t", "input[type=range]"), "End"); r.expect(r.state()["t"] == 1, "animator: End on the scrubber")
    r.key(ctl("t", "input[type=range]"), "ArrowLeft"); r.expect(abs(r.state()["t"] - 0.98) < 1e-6, "animator: ArrowLeft on the scrubber")
    del t3

    # ---- theme change ----
    page.evaluate("window.__tbTrace = []; window.__tbThemeEvents = 0; document.addEventListener('tb:themechange', () => window.__tbThemeEvents++)")
    page.evaluate("document.documentElement.style.setProperty('--fig-grid-color', 'var(--color-raspberry)')")
    page.wait_for_timeout(200)
    tr = page.evaluate(f"window.__tbTrace.filter(e => e.id === '{FIG}')")
    r.expect(page.evaluate("window.__tbThemeEvents") >= 1, "theme: changing a root token should dispatch tb:themechange")
    r.expect(any("__theme" in e["changed"] for e in tr), "theme: re-render with state.changed containing '__theme'")
    page.evaluate("document.documentElement.style.removeProperty('--fig-grid-color'); document.documentElement.removeAttribute('style')")
    page.wait_for_timeout(150)

    # ---- reset ----
    before = r.state()
    differs = [k for k in init if not close(before[k], init[k])]
    r.expect(len(differs) >= 10, f"reset precondition: expected most controls changed, got {differs}")
    r.tap(play); page.wait_for_timeout(150)
    page.evaluate("window.__tbTrace = []")
    r.tap(ctl("reset", "button"))
    after = r.state()
    for k in init:
        r.expect(close(after[k], init[k]), f"reset: {k} should return to {init[k]!r} (got {after[k]!r})")
    r.expect(page.get_attribute(ctl("t"), "data-playing") == "false", "reset: animator should stop")
    r.expect(page.get_attribute(ctl("t"), "data-loop") == "repeat" and page.input_value(ctl("t", ".tb-select--speed")) == "1",
             "reset: animator loop mode and speed return to their starting settings")
    tr = page.evaluate(f"window.__tbTrace.filter(e => e.id === '{FIG}')")
    r.expect(any("reset" in e["changed"] for e in tr), "reset: state.changed should include 'reset'")
    r.expect(page.input_value(ctl("phase", "input[type=number]")) not in ("", None), "reset: editable number shows a value")
    r.expect(page.input_value(ctl("scale", "input")) == "1", "reset: input field shows the init value")

    # ---- tap to interact ----
    panel = f"#{FIG} .tb-panel[data-panel='curve']"
    if r.touch:
        r.expect(page.is_visible(f"{panel} .tb-panel__cover"), "touch: plot starts in scroll mode with a 'Tap to interact' cover")
        r.expect(page.is_visible(f"{panel} .tb-panel__pill"), "touch: scroll mode shows the corner pill, not a second Interact button")
        r.expect((page.text_content(f"{panel} .tb-panel__pill") or "").strip() == "Tap to interact", "touch: pill reads 'Tap to interact'")
        r.expect(not page.is_visible(f"{panel} .tb-panel__toggle"), "touch: Interact toggle is hidden in scroll mode (pill is the entry)")
        r.expect(page.evaluate(f"getComputedStyle(document.querySelector(\"{panel} .tb-panel__surface\")).touchAction") != "none",
                 "touch: scroll mode must not set touch-action:none")
        check_overlay_clearance(r, f"#{FIG}", "demo scroll")
        r.box(panel); page.wait_for_timeout(450)
        spot = page.evaluate(f"""() => {{
          const p = document.querySelector("{panel}"), cover = p.querySelector('.tb-panel__cover'), b = p.getBoundingClientRect();
          for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.42], [0.42, 0.5]]) {{   // the 'Tap to interact' pill; the demo's locators start far from the centre
            const x = b.left + b.width * fx, y = b.top + b.height * fy, e = document.elementFromPoint(x, y);
            if (e === cover || (e && e.classList.contains('tb-panel__pill'))) return [x, y];
          }}
          return null;
        }}""")
        if r.expect(spot is not None, "touch: no free spot on the plot cover to tap"):
            r.tap_xy(spot[0], spot[1])
        r.expect(page.evaluate(f"document.querySelector(\"{panel}\").classList.contains('is-interact')"), "touch: tapping the plot enters interact mode")
        r.expect(page.evaluate(f"getComputedStyle(document.querySelector(\"{panel} .tb-panel__surface\")).touchAction") == "none",
                 "touch: interact mode sets touch-action:none on the plot surface")
        r.expect(page.evaluate("getComputedStyle(document.body).touchAction") != "none", "touch: touch-action:none only on the plot surface")
        r.expect((page.text_content(f"{panel} .tb-panel__toggle") or "").strip() == "Done", "touch: toggle reads 'Done' in interact mode")
        r.expect(page.is_visible(f"{panel} .tb-panel__toggle") and not page.is_visible(f"{panel} .tb-panel__pill"),
                 "touch: interact mode shows a single Done button, not the pill")
        check_overlay_clearance(r, f"#{FIG}", "demo interact")
        r.tap(f"{panel} .tb-panel__toggle")
        r.expect(page.evaluate(f"document.querySelector(\"{panel}\").classList.contains('is-scroll')"), "touch: 'Done' returns to scroll mode")
        r.tap(f"{panel} .tb-panel__pill")
        r.expect(page.evaluate(f"document.querySelector(\"{panel}\").classList.contains('is-interact')"), "touch: the pill also enters interact mode")
        r.tap(outside)
        r.expect(page.evaluate(f"document.querySelector(\"{panel}\").classList.contains('is-scroll')"), "touch: a tap outside returns to scroll mode")
        r.tap(ctl("grid", "label"))
        r.expect(r.state()["grid"] is False, "touch: controls outside the plot work in scroll mode")
        r.tap(ctl("grid", "label"))
    else:
        r.expect(not page.is_visible(f"{panel} .tb-panel__cover") and not page.is_visible(f"{panel} .tb-panel__toggle"),
                 "mouse: no tap-to-interact cover or toggle")
        r.expect(page.evaluate(f"document.querySelector(\"{panel}\").classList.contains('is-interact')"), "mouse: plots are always interactive")
    return targets


def check_lifecycle_demo(r: Run):
    """Dispose/rebuild when far away; animator pauses while offscreen (desktop only)."""
    page = r.page
    page.evaluate("window.scrollTo(0, 0)"); r.settle(300)
    r.tap(ctl("t", ".tb-anim__play")); page.wait_for_timeout(300)
    # offscreen (but still near): animator suspended
    top = page.evaluate(f"document.getElementById('{FIG}').getBoundingClientRect().bottom + window.scrollY")
    page.evaluate(f"window.scrollTo(0, {top} + 200)"); page.wait_for_timeout(400)
    t_a = r.state()["t"]; page.wait_for_timeout(400); t_b = r.state()["t"]
    r.expect(page.get_attribute(ctl("t"), "data-suspended") == "true" and t_a == t_b, f"animator should pause offscreen ({t_a} -> {t_b})")
    r.expect(page.evaluate(f"document.getElementById('{FIG}').dataset.tbState") == "live", "figure just offscreen should stay live")
    # far away: disposed
    page.locator("#end").scroll_into_view_if_needed(); page.wait_for_timeout(600)
    r.expect(page.evaluate(f"document.getElementById('{FIG}').dataset.tbState") == "disposed", "figure far away should be disposed")
    r.expect(page.evaluate(f"document.querySelectorAll('#{FIG} .tb-panel__surface svg, #{FIG} .tb-panel__surface canvas').length") == 0,
             "dispose should free the panel contents")
    # back: rebuilt with state preserved, animator resumes
    st_before = r.state()
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_function(f"document.getElementById('{FIG}').dataset.tbState === 'live'", timeout=10000)
    page.wait_for_timeout(500)
    r.expect(page.evaluate(f"document.querySelectorAll('#{FIG} .tb-panel__surface svg').length") == 1, "figure should rebuild when it returns")
    st_after = r.state()
    r.expect(st_after["t"] > st_before["t"], "animator should resume after the figure returns")
    r.tap(ctl("t", ".tb-anim__play"))
    r.tap(ctl("reset", "button"))


def check_lifecycle_page(browser, base, problems):
    for rm in ("no-preference", "reduce"):
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion=rm)
        page = ctx.new_page(); errs = []
        page.on("console", lambda m, e=errs: e.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e, l=errs: l.append(str(e)))
        page.goto(f"{base}/harness/lifecycle.html")
        try:
            page.wait_for_function("document.querySelectorAll('[data-tb-state=live]').length >= 8 && document.querySelectorAll('[data-tb-state=evicted]').length >= 2", timeout=15000)
        except Exception:  # noqa: BLE001
            pass
        page.wait_for_timeout(500)
        info = page.evaluate("""() => ({
          states: Array.from(document.querySelectorAll('[data-tb-figure]')).map(f => f.id + ':' + f.dataset.tbState),
          live: window.__TB.liveWebGLCount(), gl: window.__tbDemoGL,
          playing: Array.from(document.querySelectorAll('[data-tb-state=live] [data-control=u]')).map(e => e.dataset.playing)
        })""")
        tag = f"[lifecycle {rm}]"
        if info["live"] != 8 or info["gl"] != 8:
            problems.append(f"{tag} expected exactly 8 live WebGL figures, got {info}")
        ev = [s for s in info["states"] if s.endswith(":evicted")]
        if ev != ["gl-1:evicted", "gl-2:evicted"]:
            problems.append(f"{tag} the two oldest figures should be evicted first: {info['states']}")
        if rm == "reduce" and any(p != "false" for p in info["playing"]):
            problems.append(f"{tag} with prefers-reduced-motion the animator must start paused: {info['playing']}")
        if rm == "no-preference" and not all(p == "true" for p in info["playing"]):
            problems.append(f"{tag} autoplay animators should be playing: {info['playing']}")
        if rm == "no-preference":
            if page.locator("#gl-1 .tb-reload").count():
                page.click("#gl-1 .tb-reload", timeout=5000)
            page.wait_for_timeout(400)
            st = page.evaluate("() => [document.getElementById('gl-1').dataset.tbState, document.getElementById('gl-3').dataset.tbState, window.__TB.liveWebGLCount()]")
            if st != ["live", "evicted", 8]:
                problems.append(f"{tag} 'Show interactive figure' should rebuild gl-1 and evict the oldest live one: {st}")
        for e in errs:
            problems.append(f"{tag} console error: {e}")
        ctx.close()


def new_ctx(browser, name, w, hgt, touch, **extra):
    kw = dict(viewport={"width": w, "height": hgt}, device_scale_factor=2 if touch else 1, **extra)
    if touch:
        kw.update(has_touch=True, is_mobile=True, user_agent=IPAD_UA if name.startswith("ipad") else PHONE_UA)
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errs: list[str] = []
    page.on("console", lambda m, e=errs: e.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e, l=errs: l.append(str(e)))
    return ctx, page, errs


def check_figlib(browser, problems, notes):
    """The Figures bot's surface demo on the real library: WebGL panel + locator through the 3D projection."""
    demo = ROOT / "figlib/demos/demo-surface-contour.js"
    if not demo.exists():
        notes.append("figlib demo not present; integration check skipped")
        return
    root_abs = bool(re.search(r"""(?:from|import\()\s*['"]/""", demo.read_text(encoding="utf-8")))
    prefix = "" if root_abs else SUBPATH
    if root_abs:
        notes.append("figlib/demos/*.js still import '/assets/tb-controls.js' (root-absolute, owned by the Figures bot); "
                     "integration checked at the server root instead of a subpath")
    srv, port = serve(ROOT, prefix)
    fid = "figlib-demo-surface-contour"
    try:
        for name, w, hgt, touch in [v for v in VIEWPORTS if v[0] in ("desktop", "ipad-10-portrait")]:
            ctx, page, errs = new_ctx(browser, name, w, hgt, touch)
            r = Run(page, f"figlib {name}", touch, problems)
            page.goto(f"http://127.0.0.1:{port}{prefix}/harness/figlib-integration.html")
            try:
                page.wait_for_function(f"document.getElementById('{fid}').dataset.tbState === 'live'", timeout=15000)
                page.wait_for_timeout(1000)
                n_loc = page.evaluate(f"document.querySelectorAll('#{fid} .tb-locator:not([hidden])').length")
                r.expect(n_loc == 2, f"locator should show on the WebGL surface and the contour panel (visible: {n_loc})")
                hs = f"#{fid} .tb-locator[data-panel='surface']"
                if page.is_visible(hs):
                    p0 = r.state(fid)["probe"]
                    b = r.box(hs); cx, cy = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
                    r.drag_xy(cx, cy, cx - 25, cy + 10)
                    p1 = r.state(fid)["probe"]
                    r.expect(not close(p0, p1, 1e-4), f"dragging the 3D locator should move the point ({p0} -> {p1})")
                if touch:
                    check_overlay_clearance(r, f"#{fid}", f"figlib {fid} scroll")
                for t in page.evaluate(TARGETS_JS, MIN):
                    if not t["ok"]:
                        r.fail(f"tap target too small: {t}")
            except Exception as exc:  # noqa: BLE001
                r.fail(f"check crashed: {type(exc).__name__}: {exc}")
            for e in errs:
                r.fail(f"console error: {e}")
            ctx.close()
    finally:
        srv.shutdown()


LATEX_VIEWPORTS = ("desktop", "ipad-10-portrait", "phone")

FEATURE_VIEWPORTS = ("desktop", "ipad-10-portrait", "phone")
EXPECTED_ERR = re.compile(r"fig-0-0-3-(broken|fallback): intentional failure")


def pill_geometry(page, panel_sel):
    return page.evaluate("""(sel) => {
      const w = document.querySelector(sel); if (!w) return null;
      const pill = w.querySelector('.tb-panel__pill'); const cover = w.querySelector('.tb-panel__cover');
      const r = w.getBoundingClientRect();
      if (!pill || !cover || cover.hidden) return { panel: [r.width, r.height], pill: null, coverHidden: !cover || cover.hidden };
      const p = pill.getBoundingClientRect();
      return { panel: [r.width, r.height], pill: [p.left - r.left, p.top - r.top, p.width, p.height], coverHidden: false };
    }""", panel_sel)


def check_pill_corner(r: Run, panel_sel, label):
    g = pill_geometry(r.page, panel_sel)
    if not g or not g["pill"]:
        return r.fail(f"{label}: no visible Tap to interact pill on {panel_sel}")
    (pw, ph), (x, y, w, hh) = g["panel"], g["pill"]
    r.expect(hh + 0.01 >= MIN, f"{label}: pill height {hh:.1f} < {MIN}")
    r.expect(x + w >= pw - 24 and y + hh >= ph - 24, f"{label}: pill not in the bottom-right corner ({x:.0f},{y:.0f} {w:.0f}x{hh:.0f} in {pw:.0f}x{ph:.0f})")
    r.expect(w <= max(200, pw * 0.5) and not (x < pw / 2 < x + w and y < ph / 2 < y + hh), f"{label}: pill covers the middle of the plot")


def check_overlay_clearance(r: Run, host_sel, label):
    """No visible overlay button (pill or Interact/Done) may intersect a readout or label."""
    hits = r.page.evaluate("""(sel) => {
      const host = document.querySelector(sel);
      if (!host) return [{ reason: 'missing host' }];
      const visible = (el) => {
        if (!el || el.hidden || el.closest('[hidden]')) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
        const b = el.getBoundingClientRect();
        return b.width > 1 && b.height > 1;
      };
      const box = (el) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      };
      const overlap = (a, b) => a.right > b.left + 0.5 && a.left < b.right - 0.5 && a.bottom > b.top + 0.5 && a.top < b.bottom - 0.5;
      const buttons = [...host.querySelectorAll('.tb-panel__toggle, .tb-panel__pill')].filter(visible);
      const texts = [...host.querySelectorAll('.fl-readout, .tb-readout, .tb-ctrl__label, label, .tb-panel__label')]
        .filter((el) => visible(el) && (el.textContent || '').trim());
      const out = [];
      for (const btn of buttons) {
        const bb = box(btn);
        for (const el of texts) {
          if (btn === el || btn.contains(el) || el.contains(btn)) continue;
          const tb = box(el);
          if (overlap(bb, tb)) {
            out.push({
              button: (btn.getAttribute('aria-label') || btn.textContent || btn.className).trim().slice(0, 60),
              text: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 80),
              textClass: el.className,
            });
          }
        }
      }
      return out;
    }""", host_sel)
    r.expect(not hits, f"{label}: overlay button intersects a readout or label: {hits}")



def check_features(browser, base, problems, notes):
    """Library options added for the ch13 figures, on harness/features.html (fig-0-0-3)."""
    F = "feat"
    for name, w, hgt, touch in [v for v in VIEWPORTS if v[0] in FEATURE_VIEWPORTS]:
        ctx, page, errs = new_ctx(browser, name, w, hgt, touch)
        bad_requests: list[str] = []
        page.on("response", lambda resp, b=bad_requests: b.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)
        r = Run(page, f"features {name}", touch, problems)
        n0 = len(problems)
        page.goto(f"{base}/harness/features.html")
        try:
            page.wait_for_function(f"document.getElementById('{F}').dataset.tbState === 'live'", timeout=15000)
            page.wait_for_timeout(300)
            # 4. format() only ever sees a populated state (len is defined by a later control)
            calls = page.evaluate("window.__fmtCalls")
            r.expect(calls and all(c.get("len") is not None for c in calls), f"format() was called before state existed: {calls[:4]}")
            # 6. {tex} readout rendered with KaTeX, text used for aria-valuetext
            page.wait_for_function(f"!!document.querySelector('#{F} [data-control=k] .tb-readout .katex')", timeout=8000)
            vt = page.get_attribute(f"#{F} [data-control=k] input[type=range]", "aria-valuetext")
            r.expect(vt == "k = 1, length 2.0", f"TeX readout aria-valuetext should be the text form, got {vt!r}")
            r.expect(page.locator(f"#{F} [data-control=k] .katex-error").count() == 0, "KaTeX error in the readout")
            # 3. locator handle colors from token names
            cols = page.evaluate(f"""() => [...document.querySelectorAll('#{F} .tb-locator')].map(e => [e.dataset.locator, e.dataset.index, e.dataset.tbColor || null,
                 getComputedStyle(e.querySelector('.tb-locator__dot')).backgroundColor])""")
            want = page.evaluate("""() => { const d = document.createElement('div'); document.body.append(d); const out = {};
                 for (const t of ['--fig-vector-u', '--fig-vector-v', '--fig-vector-result']) { d.className = ''; d.setAttribute('data-tb-probe', ''); d.style.color = `var(${t})`; out[t] = getComputedStyle(d).color; }
                 d.remove(); return out; }""")
            exp = {("u", "0"): "--fig-vector-u", ("pq", "0"): "--fig-vector-v", ("pq", "1"): "--fig-vector-result"}
            for loc, idx, tok, bg in cols:
                t = exp.get((loc, idx))
                r.expect(tok == t, f"locator {loc}[{idx}] color token {tok!r}, want {t!r}")
                if t:
                    r.expect(bg == want[t], f"locator {loc}[{idx}] handle color {bg} should be {t} ({want[t]})")
            # 2. setControlEnabled: Lock u disables locator u (ARIA, tab order, input ignored), then re-enables
            u_sel = f"#{F} .tb-locator[data-locator=u]"
            r.tap(f"#{F} [data-control=lock] input") if not touch else r.tap(f"#{F} [data-control=lock] label")
            page.wait_for_timeout(150)
            st = r.state(F)
            r.expect(st["lock"] is True, "Lock checkbox did not toggle")
            dis = page.evaluate(f"""() => {{ const c = document.querySelector('#{F} [data-control=u]'), hd = document.querySelector('{u_sel}');
                 return {{ ctl: c.classList.contains('is-disabled') && c.getAttribute('aria-disabled') === 'true',
                          hd: hd.getAttribute('aria-disabled') === 'true' && hd.tabIndex === -1,
                          op: getComputedStyle(c).opacity, tok: getComputedStyle(document.documentElement).getPropertyValue('--ctrl-disabled-opacity').trim() }}; }}""")
            r.expect(dis["ctl"] and dis["hd"], f"disabled control/handle lacks aria-disabled or tabindex=-1: {dis}")
            r.expect(abs(float(dis["op"]) - float(dis["tok"])) < 1e-3, f"disabled opacity {dis['op']} should be --ctrl-disabled-opacity {dis['tok']}")
            # tab order skips the disabled handle
            order = page.evaluate(f"""() => {{ const all = [...document.querySelectorAll('#{F} button, #{F} input, #{F} select, #{F} [tabindex]')]
                 .filter(e => e.tabIndex >= 0 && !e.disabled && !e.closest('[hidden]')); return all.map(e => e.dataset.locator || e.closest('[data-control]')?.dataset.control || e.className); }}""")
            r.expect("u" not in order, f"disabled locator u is still in the tab order: {order}")
            u0 = st["u"]
            if page.is_visible(u_sel):
                if touch:
                    r.tap(f"#{F} .tb-panel[data-panel=left] .tb-panel__pill")
                b = r.box(u_sel); cx, cy = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
                r.drag_xy(cx, cy, cx + 60, cy + 40)
                r.expect(r.state(F)["u"] == u0, "dragging a disabled locator moved it")
                if touch:
                    r.tap(f"#{F} .tb-panel[data-panel=left] .tb-panel__toggle")
            r.tap(f"#{F} [data-control=lock] input") if not touch else r.tap(f"#{F} [data-control=lock] label")
            page.wait_for_timeout(150)
            en = page.evaluate(f"""() => {{ const hd = document.querySelector('{u_sel}'); const c = document.querySelector('#{F} [data-control=u]');
                 return !c.classList.contains('is-disabled') && !hd.hasAttribute('aria-disabled') && hd.tabIndex === 0; }}""")
            r.expect(en, "re-enabling locator u did not restore aria-disabled/tabindex")
            r.key(u_sel, "ArrowRight")
            r.expect(r.state(F)["u"] != u0, "re-enabled locator does not respond to the keyboard")
            # TB.setControlEnabled on a slider: native disabled + skip in tab order
            page.evaluate(f"window.__TB.setControlEnabled('{F}', 'len', false)")
            r.expect(page.evaluate(f"document.querySelector('#{F} [data-control=len] input').disabled"), "TB.setControlEnabled did not disable the slider input")
            page.evaluate(f"window.__TB.setControlEnabled('{F}', 'len', true)")
            r.expect(not page.evaluate(f"document.querySelector('#{F} [data-control=len] input').disabled"), "slider not re-enabled")
            # 1. pill: corner by default, none when tapToInteract:false, both panels still enter interact mode
            if touch:
                check_pill_corner(r, f"#{F} .tb-panel[data-panel=left]", "left panel")
                check_overlay_clearance(r, f"#{F}", "features scroll")
                g = pill_geometry(page, f"#{F} .tb-panel[data-panel=right]")
                r.expect(g and g["pill"] is None and g["coverHidden"], f"tapToInteract:false should drop the cover and the pill: {g}")
                right_toggle = f"#{F} .tb-panel[data-panel=right] .tb-panel__toggle"
                r.expect(page.is_visible(right_toggle) and (page.text_content(right_toggle) or "").strip() == "Interact",
                         "tapToInteract:false should show a single Interact button")
                r.tap(right_toggle)
                page.wait_for_timeout(450)
                r.expect(page.evaluate(f"document.getElementById('{F}').classList.contains('is-interacting')"), "Interact button on a pill-less panel did not enter interact mode")
                check_overlay_clearance(r, f"#{F}", "features interact")
                r.tap("#outside")
            # 5. missing fallback PNG: alt text, no request, no 404; confirmed PNG: <img> shown
            page.locator("#broken").scroll_into_view_if_needed()
            page.locator("#withpng").scroll_into_view_if_needed()
            page.wait_for_function("['broken','withpng'].every(id => document.getElementById(id).dataset.tbState === 'error')", timeout=10000)
            page.wait_for_timeout(400)
            fb = page.evaluate("""() => ({ broken: { img: !!document.querySelector('#broken .tb-fallback img'), alt: (document.querySelector('#broken .tb-fallback__alt') || {}).textContent || '' },
                 png: { img: (document.querySelector('#withpng .tb-fallback img') || {}).naturalWidth || 0 } })""")
            r.expect(not fb["broken"]["img"] and "Static fallback text" in fb["broken"]["alt"], f"missing fallback PNG should show alt text, not an img: {fb}")
            r.expect(fb["png"]["img"] > 0, f"confirmed fallback PNG (exists:true) did not render: {fb}")
            r.expect(not bad_requests, f"HTTP errors (fallback PNG must fail quietly): {bad_requests}")
            for t in page.evaluate(TARGETS_JS, MIN):
                if not t["ok"]:
                    r.fail(f"tap target too small: {t}")
        except Exception as exc:  # noqa: BLE001
            r.fail(f"check crashed: {type(exc).__name__}: {str(exc).splitlines()[0]}")
        for e in errs:
            if not EXPECTED_ERR.search(e) and "init failed" not in e:
                r.fail(f"console error: {e}")
        print(f"  features {name:15s} {w}x{hgt}{' touch' if touch else ''}: {'ok' if len(problems) == n0 else str(len(problems) - n0) + ' problem(s)'}")
        ctx.close()


def check_input_mode(browser, base, problems):
    """Chromebook-style device (fine trackpad + touch screen): mode follows each event's pointerType."""
    F = "feat"
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, has_touch=True, is_mobile=False)
    page = ctx.new_page(); errs: list[str] = []
    page.on("console", lambda m, e=errs: e.append(m.text) if m.type == "error" else None)
    r = Run(page, "input-mode chromebook", False, problems)
    page.goto(f"{base}/harness/features.html")
    try:
        page.wait_for_function(f"document.getElementById('{F}').dataset.tbState === 'live'", timeout=15000)
        page.wait_for_timeout(200)
        covers = lambda: page.evaluate(f"[...document.querySelectorAll('#{F} .tb-panel__cover')].filter(c => !c.hidden).length")
        touchcls = lambda: page.evaluate(f"document.getElementById('{F}').classList.contains('tb-touch')")
        media = page.evaluate("['(pointer: coarse)', '(any-pointer: fine)', '(any-pointer: coarse)'].filter(q => matchMedia(q).matches).join(' ')")
        start = page.evaluate("window.__TB.utils.isTouchFirst()")
        r.expect(start == ("(pointer: coarse)" in media or "(any-pointer: fine)" not in media), f"starting mode {start} does not follow matchMedia ({media})")
        b = r.box("#outside")
        page.mouse.move(b["x"] + 10, b["y"] + 5); page.mouse.move(b["x"] + 50, b["y"] + 9); page.wait_for_timeout(150)
        r.expect(not touchcls() and covers() == 0, f"a trackpad/mouse move should switch to mouse mode (covers={covers()})")
        page.touchscreen.tap(b["x"] + 20, b["y"] + b["height"] / 2); page.wait_for_timeout(150)
        r.expect(touchcls() and covers() == 1, f"a touch should switch to touch mode (covers={covers()}, expected 1: only the pill panel keeps a cover)")
        r.expect(page.is_visible(f"#{F} .tb-panel[data-panel=right] .tb-panel__toggle"),
                 "tapToInteract:false panel should show its Interact button in touch mode")
        page.mouse.move(b["x"] + 30, b["y"] + 5); page.mouse.move(b["x"] + 60, b["y"] + 8); page.wait_for_timeout(150)
        r.expect(not touchcls() and covers() == 0, f"moving the trackpad pointer should switch back to mouse mode (covers={covers()})")
        page.touchscreen.tap(b["x"] + 20, b["y"] + b["height"] / 2); page.wait_for_timeout(150)
        lb = r.box(f"#{F} .tb-panel[data-panel=left]")
        page.wait_for_timeout(400)
        page.touchscreen.tap(lb["x"] + lb["width"] * 0.3, lb["y"] + lb["height"] * 0.3); page.wait_for_timeout(450)
        r.expect(page.evaluate(f"document.getElementById('{F}').classList.contains('is-interacting')"), "tap-to-interact did not work after switching to touch")
    except Exception as exc:  # noqa: BLE001
        r.fail(f"check crashed: {type(exc).__name__}: {str(exc).splitlines()[0]}")
    for e in errs:
        if not EXPECTED_ERR.search(e) and "init failed" not in e:
            r.fail(f"console error: {e}")
    print(f"  input-mode chromebook 1366x768 trackpad+touch: {'ok' if not [p for p in problems if 'input-mode' in p] else 'problem(s)'}")
    ctx.close()


def check_panel_cap(browser, base, problems):
    """iPhone landscape (844x390): stacked panels are capped at ~85% of the viewport and ctx sizes follow."""
    F = "feat"
    ctx, page, errs = new_ctx(browser, "phone-landscape", 844, 390, True)
    r = Run(page, "panel-cap iphone-landscape", True, problems)
    page.goto(f"{base}/harness/features.html")
    try:
        page.locator(f"#{F}").scroll_into_view_if_needed()
        page.wait_for_function(f"document.getElementById('{F}').dataset.tbState === 'live'", timeout=15000)
        page.wait_for_timeout(500)
        g = page.evaluate(f"""() => ({{ vh: innerHeight, mode: document.getElementById('{F}').dataset.tbPanels,
             panels: [...document.querySelectorAll('#{F} .tb-panel')].map(p => [p.getBoundingClientRect().width, p.getBoundingClientRect().height]),
             surf: [...document.querySelectorAll('#{F} .tb-panel__surface')].map(p => [Math.round(p.getBoundingClientRect().width), Math.round(p.getBoundingClientRect().height)]),
             ctx: window.__ctxSizes }})""")
        cap = g["vh"] * 0.85 + 1
        for w_, h_ in g["panels"]:
            r.expect(h_ <= cap, f"panel {w_:.0f}x{h_:.0f} taller than 85% of a {g['vh']}px viewport")
            r.expect(h_ >= 150, f"panel {w_:.0f}x{h_:.0f} collapsed")
        c = g["ctx"] or {}
        r.expect(c.get("left") == g["surf"][0] and c.get("right") == g["surf"][1], f"ctx.panels sizes {c} do not match the capped surfaces {g['surf']}")
    except Exception as exc:  # noqa: BLE001
        r.fail(f"check crashed: {type(exc).__name__}: {str(exc).splitlines()[0]}")
    for e in errs:
        if not EXPECTED_ERR.search(e) and "init failed" not in e:
            r.fail(f"console error: {e}")
    print(f"  panel-cap iphone-landscape 844x390 touch: {'ok' if not [p for p in problems if 'panel-cap' in p] else 'problem(s)'}")
    ctx.close()


def check_webkit(p, problems, notes):
    """WebKit: no 'ResizeObserver loop' (or other) console errors on the feature harness and two ch13 pages."""
    try:
        browser = p.webkit.launch()
    except Exception as exc:  # noqa: BLE001
        notes.append(f"WebKit not installable/launchable here ({type(exc).__name__}); ResizeObserver-loop check skipped")
        return
    srv, port = serve(ROOT)
    srv2, port2 = serve(site_snapshot()) if OUTPUT_DIR.is_dir() else (None, None)
    targets = [f"http://127.0.0.1:{port}{SUBPATH}/harness/features.html", f"http://127.0.0.1:{port}{SUBPATH}/harness/controls-demo.html"]
    if srv2:
        targets += [f"http://127.0.0.1:{port2}{SUBPATH}/{n}" for n in ("13-01-03-vector-addition-and-subtraction.html", "13-01-09-applications-of-vectors.html") if (site_snapshot() / n).exists()]
    n0 = len(problems)
    try:
        for vp in ((820, 1180, True), (844, 390, True), (1280, 800, False)):
            kw = dict(viewport={"width": vp[0], "height": vp[1]})
            if vp[2]:
                kw.update(has_touch=True, is_mobile=True)
            ctx = browser.new_context(**kw)
            for url in targets:
                page = ctx.new_page(); errs: list[str] = []
                page.on("console", lambda m, e=errs: e.append(m.text) if m.type in ("error", "warning") and ("ResizeObserver" in m.text or m.type == "error") else None)
                page.on("pageerror", lambda e, l=errs: l.append(str(e)))
                page.goto(url)
                for fid in page.evaluate("[...document.querySelectorAll('[data-tb-figure]')].map(e => e.id)"):
                    page.locator(f"[id='{fid}']").scroll_into_view_if_needed(); page.wait_for_timeout(250)
                page.set_viewport_size({"width": vp[1] if vp[2] else 1000, "height": vp[0] if vp[2] else 700}); page.wait_for_timeout(400)   # rotate / resize
                page.set_viewport_size({"width": vp[0], "height": vp[1]}); page.wait_for_timeout(400)
                for e in errs:
                    if not EXPECTED_ERR.search(e) and "init failed" not in e:
                        problems.append(f"[webkit {vp[0]}x{vp[1]} {url.rsplit('/', 1)[-1]}] console: {e}")
                page.close()
            ctx.close()
    finally:
        browser.close(); srv.shutdown()
        if srv2:
            srv2.shutdown()
    print(f"  webkit (RO loop / console) 3 viewports x {len(targets)} pages: {'ok' if len(problems) == n0 else str(len(problems) - n0) + ' problem(s)'}")


CH13_VIEWPORTS = ("desktop", "ipad-10-portrait", "phone", "phone-landscape")


def check_ch13(browser, problems, notes):
    """The Figures agent's real 13.1 modules on the built pages: load, interact, keyboard, reset, 44px, pill, no errors."""
    pages = sorted(p.name for p in site_snapshot().glob("13-01-*.html") if "data-tb-figure=\"fig-13-" in p.read_text(encoding="utf-8")) if OUTPUT_DIR.is_dir() else []
    if not pages:
        notes.append("no built 13.1 pages with interactive figures; ch13 check skipped")
        return
    srv, port = serve(site_snapshot())
    base = f"http://127.0.0.1:{port}{SUBPATH}"
    shot_dir = SHOT_DIR / "ch13"; shot_dir.mkdir(parents=True, exist_ok=True)
    try:
        for name, w, hgt, touch in [v for v in VIEWPORTS_ALL + [("phone-landscape", 844, 390, True)] if v[0] in CH13_VIEWPORTS]:
            n0 = len(problems); nfig = ntgt = 0
            ctx, page0, _ = new_ctx(browser, name, w, hgt, touch); page0.close()
            for rel in pages:
                page = ctx.new_page(); errs: list[str] = []
                page.on("console", lambda m, e=errs: e.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e, l=errs: l.append(str(e)))
                bad: list[str] = []
                page.on("response", lambda resp, b=bad: b.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)
                r = Run(page, f"ch13 {name} {rel}", touch, problems)
                page.goto(f"{base}/{rel}")
                ids = page.evaluate("[...document.querySelectorAll('[data-tb-figure]')].map(e => e.id || e.dataset.tbFigure)")
                for fid in ids:
                    sel = f"[id='{fid}']"
                    try:
                        page.locator(sel).scroll_into_view_if_needed()
                        page.wait_for_function(f"document.querySelector(\"{sel}\").dataset.tbState === 'live'", timeout=15000)
                        page.wait_for_timeout(250)
                        nfig += 1
                        init = r.initial(fid)
                        if touch:
                            for pn in page.evaluate(f"[...document.querySelectorAll(\"{sel} .tb-panel\")].filter(p => !p.classList.contains('tb-panel--pill-none')).map(p => p.dataset.panel)"):
                                check_pill_corner(r, f"{sel} .tb-panel[data-panel='{pn}']", f"{fid} panel {pn}")
                            if name != "desktop":
                                check_overlay_clearance(r, sel, f"{fid} scroll")
                            # tap where the pill is (bottom-right), so a locator in the middle of the plot is never hit
                            r.tap(f"{sel} .tb-panel__pill" if page.locator(f"{sel} .tb-panel__pill").count() else f"{sel} .tb-panel__cover")
                            page.wait_for_timeout(450)
                            r.expect(page.evaluate(f"document.querySelector(\"{sel}\").classList.contains('is-interacting')"), f"{fid}: tap did not enter interact mode")
                            if name != "desktop":
                                check_overlay_clearance(r, sel, f"{fid} interact")
                        # keyboard on the first enabled range input, else the first locator
                        ksel = None
                        for cand in (f"{sel} .tb-ctrl:not(.is-disabled) input[type=range]", f"{sel} .tb-locator:not([hidden]):not(.is-disabled)"):
                            if page.locator(cand).count() and page.locator(cand).first.is_visible():
                                ksel = cand; break
                        if ksel:
                            s0 = r.state(fid)
                            r.key(ksel, "ArrowRight"); r.key(ksel, "ArrowUp")
                            r.expect(r.state(fid) != s0, f"{fid}: keyboard on {ksel.split(' ', 1)[1]} did not change state")
                        rs = f"{sel} .tb-ctrl--reset button"
                        if page.locator(rs).count():
                            r.tap(rs); page.wait_for_timeout(150)
                            st = r.state(fid)
                            diff = [k for k in init if not close(init[k], st.get(k), 1e-6)]
                            r.expect(not diff, f"{fid}: reset left {diff} changed")
                        for t in page.evaluate(TARGETS_JS, MIN):
                            if t["fig"] == fid:
                                ntgt += 1
                                if not t["ok"]:
                                    r.fail(f"tap target too small: {t}")
                        if name in ("ipad-10-portrait", "phone", "desktop"):
                            page.add_style_tag(content=".site-header { position: static !important; }")
                            page.locator(sel).scroll_into_view_if_needed(); page.wait_for_timeout(200)
                            page.locator(sel).screenshot(path=str(shot_dir / f"{fid}--{name}.png"))
                    except Exception as exc:  # noqa: BLE001
                        st = page.evaluate(f"(document.querySelector(\"{sel}\") || {{dataset: {{}}}}).dataset.tbState")
                        r.fail(f"{fid}: check crashed (state {st!r}): {type(exc).__name__}: {str(exc).splitlines()[0]} @ {traceback.extract_tb(exc.__traceback__)[-1].lineno if False else [f.lineno for f in traceback.extract_tb(exc.__traceback__) if f.filename.endswith('check_figures.py')]}")
                for e in errs:
                    r.fail(f"console error: {e}")
                for b in bad:
                    r.fail(f"HTTP error: {b}")
                page.close()
            ctx.close()
            print(f"  ch13 {name:20s} {w}x{hgt}{' touch' if touch else ''}: {'ok' if len(problems) == n0 else str(len(problems) - n0) + ' problem(s)'}"
                  f"  ({nfig} figures on {len(pages)} pages, {ntgt} targets >= {MIN}px)")
    finally:
        srv.shutdown()
    notes.append(f"ch13 screenshots: {shot_dir.relative_to(ROOT)}/<fig>--<viewport>.png")


def check_latex_page(browser, problems, notes, counts):
    """Run the full fig-0-0-1 battery on the built LaTeX test page, served under a subpath."""
    if not OUTPUT_DIR.is_dir():
        notes.append("site-output not built yet; LaTeX test page skipped")
        return
    page_path = site_snapshot() / LATEX_PAGE
    if not page_path.exists():
        notes.append(f"site-output/{LATEX_PAGE} not built yet; skipped")
        return
    html = page_path.read_text(encoding="utf-8")
    if f'data-tb-figure="{FIG}"' not in html:
        problems.append(f"{LATEX_PAGE}: expected \\interactivefigure{{{FIG}}} markup (data-tb-figure=\"{FIG}\")")
        return
    if "tb-controls.js" not in html:
        problems.append(f"{LATEX_PAGE}: the page does not load assets/tb-controls.js")
        return
    srv, port = serve(site_snapshot())
    try:
        for name, w, hgt, touch in [v for v in VIEWPORTS if v[0] in LATEX_VIEWPORTS]:
            ctx, page, errs = new_ctx(browser, name, w, hgt, touch)
            r = Run(page, f"latex {name}", touch, problems)
            n0 = len(problems)
            page.goto(f"http://127.0.0.1:{port}{SUBPATH}/{LATEX_PAGE}")
            try:
                page.wait_for_function(f"!!document.getElementById('{FIG}')", timeout=10000)
                page.locator(f"#{FIG}").scroll_into_view_if_needed()
                # an element outside the figure for the tap-outside check
                page.evaluate(f"""() => {{
                  const f = document.getElementById('{FIG}');
                  const cands = Array.from(document.querySelectorAll('main p, article p, p'))
                    .filter(p => !f.contains(p) && !p.closest('figure') && p.getBoundingClientRect().height >= 20);
                  const near = cands.find(p => p.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_PRECEDING) || cands[0];
                  if (near) near.setAttribute('data-tb-check-outside', '');
                }}""")
                targets = check_demo(r, w, "[data-tb-check-outside]")
                counts[f"latex {name}"] = len(targets)
                page.evaluate("window.scrollTo(0, 0)")
                page.locator(f"#{FIG}").scroll_into_view_if_needed(); page.wait_for_timeout(400)
                # screenshot only: unstick the site header so it is not stitched into a tall element capture
                page.add_style_tag(content=".site-header { position: static !important; }")
                page.wait_for_timeout(100)
                page.locator(f"#{FIG}").screenshot(path=str(SHOT_DIR / f"{FIG}--latex-test--{name}.png"))
            except Exception as exc:  # noqa: BLE001
                state = page.evaluate(f"(document.getElementById('{FIG}') || {{dataset: {{}}}}).dataset.tbState")
                r.fail(f"check crashed (figure state {state!r}): {type(exc).__name__}: {str(exc).splitlines()[0]}")
            for e in errs:
                r.fail(f"console error: {e}")
            print(f"  latex-test {name:13s} {w}x{hgt}{' touch' if touch else ''}: {'ok' if len(problems) == n0 else str(len(problems) - n0) + ' problem(s)'}"
                  f"  ({counts.get(f'latex {name}', 0)} control targets >= {MIN}px)")
            ctx.close()
    finally:
        srv.shutdown()


def check_static(problems):
    hex_re = re.compile(r"(?<![&\w])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b")
    # a color function is only flagged when its argument looks like a color (number, ${…}, var(), from, none),
    # so helper calls such as figlib's lab(x, y, text) are not false positives
    func_re = re.compile(r"\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\s*\(\s*(?:[\d.+-]|\$\{|var\(|from\b|none\b)", re.I)
    files = [ROOT / "assets/controls.css", ROOT / "assets/tb-controls.js", *sorted((ROOT / "assets/controls").glob("*.js")),
             *sorted((ROOT / "figures/interactive").glob("ch*/*.js")), ROOT / "harness/harness.css"]
    # figlib is scanned too, except figlib/vendor/ (third-party code such as three.module.js, not ours to restyle)
    files += sorted(f for f in (ROOT / "figlib").rglob("*") if f.suffix in (".js", ".css") and "vendor" not in f.relative_to(ROOT / "figlib").parts)
    for f in files:
        txt = re.sub(r"/\*.*?\*/", "", f.read_text(encoding="utf-8"), flags=re.S)
        txt = re.sub(r"(?m)^\s*//.*$", "", txt)
        for m in hex_re.finditer(txt):
            problems.append(f"{f.relative_to(ROOT)}: hard-coded color {m.group(0)}")
        for m in func_re.finditer(txt):
            problems.append(f"{f.relative_to(ROOT)}: hard-coded color function {m.group(0)}")
    for f in sorted((ROOT / "harness").glob("*.html")):
        if re.search(r"\sstyle\s*=", f.read_text(encoding="utf-8"), re.I):
            problems.append(f"{f.relative_to(ROOT)}: inline style= attribute")
    # root-absolute URLs (the site is hosted under a project subpath)
    abs_re = re.compile(r"""(?:\b(?:src|href|data-tb-module)\s*=\s*["']|\bfrom\s*["']|\bimport\s*\(\s*["']|\burl\(\s*["']?|new URL\(\s*["'])/(?!/)""")
    for f in files + sorted((ROOT / "harness").glob("*.html")):
        for m in abs_re.finditer(f.read_text(encoding="utf-8")):
            problems.append(f"{f.relative_to(ROOT)}: root-absolute URL near {m.group(0)!r}")


def main() -> int:
    if not os.environ.get("PLAYWRIGHT_BROWSERS_PATH") and Path("/home/box/.cache/ms-playwright").exists():
        os.environ["PLAYWRIGHT_BROWSERS_PATH"] = "/home/box/.cache/ms-playwright"
    from playwright.sync_api import sync_playwright

    problems: list[str] = []
    notes: list[str] = []
    check_static(problems)
    SHOT_DIR.mkdir(exist_ok=True)
    srv, port = serve(ROOT)
    base = f"http://127.0.0.1:{port}{SUBPATH}"
    total_targets = 0
    per_vp = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for name, w, hgt, touch in VIEWPORTS:
            kw = dict(viewport={"width": w, "height": hgt}, device_scale_factor=2 if touch else 1)
            if touch:
                kw.update(has_touch=True, is_mobile=True, user_agent=IPAD_UA if name.startswith("ipad") else PHONE_UA)
            ctx = browser.new_context(**kw)
            page = ctx.new_page()
            errs: list[str] = []
            page.on("console", lambda m, e=errs: e.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e, l=errs: l.append(str(e)))
            page.goto(f"{base}/harness/controls-demo.html")
            r = Run(page, name, touch, problems)
            n0 = len(problems)
            try:
                targets = check_demo(r, w)
                total_targets += len(targets)
                per_vp[name] = len(targets)
                if name == "desktop":
                    check_lifecycle_demo(r)
                page.evaluate("window.scrollTo(0, 0)")
                page.wait_for_function(f"document.getElementById('{FIG}').dataset.tbState === 'live'", timeout=10000)
                page.locator(f"#{FIG}").scroll_into_view_if_needed(); page.wait_for_timeout(400)
                page.locator(f"#{FIG}").screenshot(path=str(SHOT_DIR / f"{FIG}--{name}.png"))
            except Exception as exc:  # noqa: BLE001
                r.fail(f"check crashed: {type(exc).__name__}: {exc}")
            for e in errs:
                r.fail(f"console error: {e}")
            print(f"  {name:24s} {w}x{hgt}{' touch' if touch else ''}: {'ok' if len(problems) == n0 else str(len(problems) - n0) + ' problem(s)'}"
                  f"  ({per_vp.get(name, 0)} control targets >= {MIN}px, panels {getattr(r, 'layout_mode', '?')})")
            ctx.close()
        check_lifecycle_page(browser, base, problems)
        check_figlib(browser, problems, notes)
        check_latex_page(browser, problems, notes, per_vp)
        check_features(browser, base, problems, notes)
        check_input_mode(browser, base, problems)
        check_panel_cap(browser, base, problems)
        if not os.environ.get("TB_SKIP_CH13"):
            check_ch13(browser, problems, notes)
        total_targets += sum(v for k, v in per_vp.items() if k.startswith("latex "))
        browser.close()
        check_webkit(p, problems, notes)
    srv.shutdown()

    for n in notes:
        print(f"  note: {n}")
    print(f"check_figures: {total_targets} control tap targets measured (harness: {len(VIEWPORTS)} viewports; "
          f"LaTeX test page: {sum(1 for k in per_vp if k.startswith('latex '))} viewports), all served under {SUBPATH}/")
    if problems:
        print(f"check_figures: FAILED ({len(problems)} problem(s))")
        for pr in problems:
            print("  - " + pr)
        return 1
    print(f"check_figures: OK. Screenshots in {SHOT_DIR.relative_to(ROOT)}/{FIG}--<viewport>.png")
    return 0


if __name__ == "__main__":
    sys.exit(main())
