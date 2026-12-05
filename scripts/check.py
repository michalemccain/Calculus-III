#!/usr/bin/env python3
"""Check the built textbook site.

Verifies:
  - no leftover math slots or KaTeX error markup
  - internal links and hash anchors resolve
  - headless screenshots at desktop (1280x800) only; the site is desktop only
  - no style= attributes in the built HTML
  - no hard-coded colors in CSS other than theme.css
  - desktop behavior: sidebar collapse, Example Show/Hide, help tips, collapsible solutions/notes, 44×44 CSS px tap targets, print

Screenshots are saved under screenshots-review/.
"""

from __future__ import annotations

import atexit
import json
import http.server
import importlib.util
import argparse
import shutil
import tempfile
import subprocess
import os
import re
import sys
import threading
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urldefrag, urljoin, urlparse
from pathlib import PurePosixPath

from site_lock import acquire_lock, release_lock
from _timing import T

ROOT = Path(__file__).resolve().parents[1]
SITE_OUTPUT = ROOT / "site-output"
BOOK_PATH = ROOT / "book.yaml"
OUTPUT_DIR = SITE_OUTPUT
SHOT_DIR = ROOT / "screenshots-review"
MAX_SHOT_HEIGHT = 16384

# The site is desktop only (Michael, Dec 3, 2026): every check and screenshot
# runs at 1280x800. The responsive CSS/JS stays in the site but is not tested.
VIEWPORTS = {
    "desktop": {"width": 1280, "height": 800},
}

MIN_TARGET_PX = 44

MATH_SLOT_RE = re.compile(r"(?:@@MATH\d+@@|ZZ(?:HTML|MATH)ZZ\d+ZZ)")
KATEX_ERROR_RE = re.compile(r"katex-error|KatexParseError|ParseError:\s*KaTeX", re.I)

# Chrome interactive elements that must meet the 44×44 CSS px target.
# Inline body links in the article are not included.
TAP_TARGET_SELECTOR_JS = """
  [
    'a.site-title',
    '.toc-toggle',
    '.toc-close',
    '.toc a',
    '.breadcrumb a',
    'a.pager__link:not(.is-disabled)',
    'a.toolbar-nav__btn:not(.is-disabled)',
    '.help-tip__btn:not(.term__trigger)',
    'details.solution > summary',
    'details.note > summary',
    '.box__toggle',
    '.interactive-figure .ctrl',
    '.interactive-figure .ctrl-reset'
  ].join(', ')
"""


class CheckError(Exception):
    pass


class AssetParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ids: set[str] = set()
        self.refs: list[tuple[str, str]] = []

    def handle_starttag(self, tag, attrs):
        data = dict(attrs)
        if "id" in data and data["id"]:
            self.ids.add(data["id"])
        if tag == "a" and data.get("name"):
            self.ids.add(data["name"])
        for attr in ("href", "src", "data-tb-module"):
            if data.get(attr):
                self.refs.append((attr, data[attr]))


def load_pages() -> dict[str, dict]:
    if not OUTPUT_DIR.exists() or not (OUTPUT_DIR / "index.html").exists():
        raise CheckError(
            "site-output/ is missing or has no index.html. Run: python scripts/build.py"
        )
    pages: dict[str, dict] = {}
    for path in OUTPUT_DIR.rglob("*.html"):
        text = path.read_text(encoding="utf-8")
        parser = AssetParser()
        parser.feed(text)
        rel = path.relative_to(OUTPUT_DIR).as_posix()
        pages[rel] = {
            "path": path,
            "text": text,
            "ids": parser.ids,
            "refs": parser.refs,
        }
    return pages


def is_external(url: str) -> bool:
    parsed = urlparse(url)
    return parsed.scheme in {"http", "https", "mailto", "tel"} or url.startswith("//")


def check_math(pages: dict[str, dict]) -> list[str]:
    problems: list[str] = []
    for rel, page in sorted(pages.items()):
        slots = MATH_SLOT_RE.findall(page["text"])
        if slots:
            problems.append(f"{rel}: unresolved math slot(s): {', '.join(slots[:5])}")
        if KATEX_ERROR_RE.search(page["text"]):
            problems.append(f"{rel}: KaTeX error markup found in the built HTML.")
    return problems


def resolve_site_url(page_rel: str, url: str) -> tuple[str, str]:
    """Resolve a URL found in page_rel to a site-root-relative path and fragment."""
    if url.startswith("/"):
        target, frag = urldefrag(url.lstrip("/"))
        return target, frag
    joined = urljoin(page_rel if "/" in page_rel else f"./{page_rel}", url)
    target, frag = urldefrag(joined)
    parts: list[str] = []
    for part in PurePosixPath(target).parts:
        if part in (".",):
            continue
        if part == "..":
            if parts:
                parts.pop()
            continue
        parts.append(part)
    return "/".join(parts), frag


def check_links(pages: dict[str, dict]) -> list[str]:
    problems: list[str] = []
    files_on_disk = {
        p.relative_to(OUTPUT_DIR).as_posix()
        for p in OUTPUT_DIR.rglob("*")
        if p.is_file()
    }

    for rel, page in sorted(pages.items()):
        for attr, raw in page["refs"]:
            url = raw.strip()
            if not url or url.startswith("#") and url == "#":
                continue
            if url.startswith("javascript:"):
                problems.append(f"{rel}: disallowed javascript: URL")
                continue
            if is_external(url) or url.startswith("data:"):
                continue

            target, frag = resolve_site_url(rel, url)
            if not target:
                target = rel

            # The control library is owned by another worker and may not be
            # present yet; the template always loads it at this path.
            if target == "assets/tb-controls.js":
                if not (OUTPUT_DIR / target).exists() and target not in files_on_disk:
                    print(f"  warning: {rel}: {attr} → {raw} is not in the output yet")
                    continue

            on_disk = target in files_on_disk or (OUTPUT_DIR / target).exists()
            if attr == "src" or not target.endswith(".html"):
                if not on_disk:
                    problems.append(f"{rel}: broken {attr} → {raw} (missing {target})")
                    continue
            else:
                if target not in pages:
                    problems.append(f"{rel}: broken {attr} → {raw} (missing {target})")
                    continue

            if frag:
                ids = pages[target]["ids"] if target in pages else set()
                if target.endswith(".html") and frag not in ids:
                    problems.append(
                        f"{rel}: broken anchor → {raw} (#{frag} not found in {target})"
                    )
    return problems


class SilentHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A003
        pass


def start_server(directory: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = lambda *args, **kwargs: SilentHandler(  # noqa: E731
        *args, directory=str(directory), **kwargs
    )
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port = server.server_address[1]
    return server, port


def ensure_browsers_path() -> None:
    if not os.environ.get("PLAYWRIGHT_BROWSERS_PATH"):
        default = Path("/home/box/.cache/ms-playwright")
        if default.exists():
            os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(default)


def open_page(browser, size):
    return browser.new_page(viewport=size, device_scale_factor=1)


MEASURE_TARGETS_JS = """
({selector, minPx}) => {
  const nodes = Array.from(document.querySelectorAll(selector));
  const results = [];
  for (const el of nodes) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
      continue;
    }
    if (el.classList.contains('skip-link')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Off-canvas (closed drawer, skipped skip-link, etc.)
    if (r.bottom < 0 || r.right < 0 || r.top > (window.innerHeight + r.height) && r.right < 0) {
      // still measure on-screen or in a scrollable TOC; skip only if fully off to the left
    }
    if (r.right <= 0 || r.bottom <= 0) continue;
    const label = (el.innerText || el.getAttribute('aria-label') || el.className || el.tagName)
      .replace(/\\s+/g, ' ')
      .trim()
      .slice(0, 80);
    results.push({
      label: label || el.tagName,
      width: Math.round(r.width * 10) / 10,
      height: Math.round(r.height * 10) / 10,
      ok: r.width + 0.01 >= minPx && r.height + 0.01 >= minPx,
    });
  }
  return results;
}
"""


def measure_tap_targets(page, rel: str, viewport_name: str) -> tuple[list[str], int, int]:
    """Return (problems, checked_count, failed_count)."""
    selector = page.evaluate(f"() => {TAP_TARGET_SELECTOR_JS}")
    rows = page.evaluate(MEASURE_TARGETS_JS, {"selector": selector, "minPx": MIN_TARGET_PX})
    problems = []
    for row in rows:
        if not row["ok"]:
            problems.append(
                f"{rel} @ {viewport_name}: tap target {row['width']}×{row['height']}px "
                f"(need {MIN_TARGET_PX}×{MIN_TARGET_PX}) — {row['label']!r}"
            )
    return problems, len(rows), sum(1 for r in rows if not r["ok"])


def measure_tap_targets(page, rel: str, viewport_name: str) -> tuple[list[str], int, int]:
    """Return (problems, checked_count, failed_count)."""
    selector = page.evaluate(f"() => {TAP_TARGET_SELECTOR_JS}")
    rows = page.evaluate(MEASURE_TARGETS_JS, {"selector": selector, "minPx": MIN_TARGET_PX})
    problems = []
    for row in rows:
        if not row["ok"]:
            problems.append(
                f"{rel} @ {viewport_name}: tap target {row['width']}×{row['height']}px "
                f"(need {MIN_TARGET_PX}×{MIN_TARGET_PX}) — {row['label']!r}"
            )
    return problems, len(rows), sum(1 for r in rows if not r["ok"])


FIGURE_STATE_JS = """
() => {
  const NEAR = 600;
  function surfacePainted(mount) {
    const svgs = mount.querySelectorAll('svg.fl-svg, .tb-panel__surface svg');
    for (const svg of svgs) {
      const r = svg.getBoundingClientRect();
      if (svg.childElementCount > 0 && r.width > 20 && r.height > 20) return true;
    }
    const canvases = mount.querySelectorAll('canvas');
    for (const c of canvases) {
      if (c.width < 2 || c.height < 2) continue;
      try {
        const url = c.toDataURL('image/png');
        const blank = document.createElement('canvas');
        blank.width = c.width;
        blank.height = c.height;
        if (url && url !== blank.toDataURL('image/png')) return true;
      } catch (e) {
        return true;
      }
    }
    return false;
  }
  function nearViewport(el) {
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight || 0;
    return r.bottom >= -NEAR && r.top <= vh + NEAR;
  }
  // A figure inside a collapsed Example solution is not rendered yet; it is
  // tested after the example is opened (open_example_boxes / check_example_toggles).
  return Array.from(document.querySelectorAll('[data-tb-figure]')).filter((host) => !host.closest('[hidden]')).map((host) => {
    const mount = host.querySelector('.tb-figure__mount');
    const id = host.getAttribute('data-tb-figure') || host.id || '';
    const state = host.dataset.tbState || '';
    const liveClass = !!(mount && mount.classList.contains('tb-figure__mount--live'));
    const painted = mount ? surfacePainted(mount) : false;
    return {
      id, state, liveClass, painted,
      near: nearViewport(host),
      ready: state === 'live' && painted,
    };
  });
}
"""


def scroll_all_figures(page) -> None:
    """Walk every figure through the viewport so lazy loading can start."""
    page.evaluate(
        """async () => {
          const hosts = Array.from(
            document.querySelectorAll('[data-tb-figure], .tb-figure')
          );
          for (const el of hosts) {
            el.scrollIntoView({block: 'center', inline: 'nearest'});
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            await new Promise((r) => setTimeout(r, 80));
          }
        }"""
    )


def wait_figures_rendered(
    page, timeout_ms: int = 20000, near_only: bool = False
) -> list[str]:
    """Wait until interactive figures are live with a painted SVG or canvas.

    Returns a problem string for each figure that is still blank. A blank
    figure after this wait is a real rendering bug, not a screenshot race.
    `--live` on the mount only means the frame chrome was built; the plot
    is ready when data-tb-state is 'live' and the surface has content.
    Off-screen figures are disposed once they leave the far margin, so
    callers that need every figure (full-page shots) must keep them in
    view — typically by expanding the viewport to the page height.
    """
    if page.locator("[data-tb-figure]").count() == 0:
        return []
    deadline = time.monotonic() + timeout_ms / 1000
    last: list[dict] = []
    while time.monotonic() < deadline:
        last = page.evaluate(FIGURE_STATE_JS)
        relevant = [row for row in last if (row["near"] if near_only else True)]
        if not relevant or all(row["ready"] for row in relevant):
            return []
        page.wait_for_timeout(100)
    blanks = [
        row
        for row in last
        if (row["near"] if near_only else True) and not row["ready"]
    ]
    return [
        (
            f"figure {row['id'] or '(unnamed)'} still blank "
            f"(state={row['state']!r}, painted={row['painted']}, "
            f"liveClass={row['liveClass']})"
        )
        for row in blanks
    ]


def prepare_figures(
    page, *, near_only: bool = False, timeout_ms: int = 20000
) -> list[str]:
    if page.locator("[data-tb-figure]").count() == 0:
        return []
    if not near_only:
        scroll_all_figures(page)
    return wait_figures_rendered(page, timeout_ms=timeout_ms, near_only=near_only)


def wait_for_interactive_figures(page, timeout: int = 8000) -> None:
    """Back-compat wrapper used by older call sites."""
    prepare_figures(page, near_only=False, timeout_ms=timeout)


def screenshot_page_with_figures(page, out: Path, rel: str, name: str) -> list[str]:
    """Scroll-load every figure, keep them in-view, then take a full-page shot."""
    problems: list[str] = []
    original = page.viewport_size
    prepare_figures(page, near_only=False)
    dims = page.evaluate(
        """() => ({
          w: Math.max(
            document.documentElement.scrollWidth,
            document.body.scrollWidth,
            window.innerWidth
          ),
          h: Math.max(
            document.documentElement.scrollHeight,
            document.body.scrollHeight,
            window.innerHeight
          ),
        })"""
    )
    width = original["width"]
    height = min(max(int(dims["h"]), original["height"]), MAX_SHOT_HEIGHT)
    if height != original["height"]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(150)
    blanks = prepare_figures(page, near_only=False)
    if blanks:
        problems.extend(f"{rel} @ {name}: {msg}" for msg in blanks)
        print(f"  WARNING {rel} @ {name}: " + "; ".join(blanks))
    page.evaluate("() => window.scrollTo(0, 0)")
    page.screenshot(path=str(out), full_page=True)
    if original and page.viewport_size != original:
        page.set_viewport_size(original)
        page.wait_for_timeout(50)
    return problems


def safe_click(locator, timeout: int = 5000) -> None:
    """Click a control after scrolling it into view and letting nearby figures settle.

    Layout shifts from lazy figure init, and overlapping inline term hit boxes,
    were the real causes of click timeouts — this does not raise the timeout.
    """
    locator.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
    try:
        wait_figures_rendered(locator.page, timeout_ms=4000, near_only=True)
    except Exception:
        pass
    try:
        locator.click(timeout=timeout)
    except Exception:
        locator.scroll_into_view_if_needed()
        locator.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
        try:
            wait_figures_rendered(locator.page, timeout_ms=4000, near_only=True)
        except Exception:
            pass
        locator.click(timeout=timeout, force=True)


def tip_panel_open(page) -> bool:
    return page.evaluate(
        """() => {
          const open = Array.from(document.querySelectorAll('.help-tip__btn[aria-expanded="true"]'));
          if (!open.length) return false;
          return open.every((btn) => {
            const id = btn.getAttribute('aria-controls');
            const panel = id ? document.getElementById(id) : btn.parentElement.querySelector('.help-tip__panel');
            return panel && !panel.hidden;
          });
        }"""
    )


SIDEBAR_STATE_JS = """() => {
  const btn = document.querySelector('[data-toc-toggle]');
  const toc = document.getElementById('toc');
  const main = document.querySelector('.main-col');
  const cs = getComputedStyle(toc);
  const r = toc.getBoundingClientRect();
  const b = btn.getBoundingClientRect();
  return {
    collapsedClass: document.documentElement.classList.contains('toc-collapsed'),
    expanded: btn.getAttribute('aria-expanded'),
    label: btn.getAttribute('aria-label'),
    controls: btn.getAttribute('aria-controls'),
    stored: (() => { try { return localStorage.getItem('tb-toc-collapsed'); } catch (e) { return 'err'; } })(),
    tocVisibility: cs.visibility,
    tocOpacity: parseFloat(cs.opacity),
    tocRight: r.right,
    mainWidth: main.getBoundingClientRect().width,
    btnW: b.width, btnH: b.height,
    btnVisible: getComputedStyle(btn).display !== 'none' && b.width > 0,
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    drawerOpen: document.body.classList.contains('toc-open'),
  };
}"""


def check_sidebar_toggle(browser, base: str, rel: str, other_rel: str, name: str, size) -> list[str]:
    """Collapsible sidebar: toggle, aria, keyboard, persistence across pages, reduced motion."""
    problems: list[str] = []
    prefix = f"{rel} @ {name}"
    desktop = size["width"] >= 1200
    page = open_page(browser, size)
    btn = page.locator("[data-toc-toggle]")

    def press(locator):
        locator.click(timeout=5000)

    def state():
        return page.evaluate(SIDEBAR_STATE_JS)

    try:
        page.goto(base + rel, wait_until="load", timeout=30000)
        st = state()
        if not st["btnVisible"] or st["btnW"] < MIN_TARGET_PX - 0.5 or st["btnH"] < MIN_TARGET_PX - 0.5:
            problems.append(
                f"{prefix}: sidebar toggle not visible or under {MIN_TARGET_PX}px "
                f"({st['btnW']:.0f}×{st['btnH']:.0f})"
            )
            return problems
        if st["controls"] != "toc":
            problems.append(f"{prefix}: sidebar toggle aria-controls is {st['controls']!r}, expected 'toc'")

        if desktop:
            if st["collapsedClass"] or st["expanded"] != "true" or st["label"] != "Hide navigation":
                problems.append(f"{prefix}: default sidebar state wrong: {st}")
            open_width = st["mainWidth"]
            press(btn)
            page.wait_for_timeout(500)
            st = state()
            if not st["collapsedClass"] or st["expanded"] != "false" or st["label"] != "Show navigation":
                problems.append(f"{prefix}: toggle did not collapse the sidebar / update aria: {st}")
            if st["tocVisibility"] != "hidden" or st["tocRight"] > 1:
                problems.append(f"{prefix}: collapsed sidebar is still on screen: {st}")
            if st["mainWidth"] < open_width - 1:
                problems.append(f"{prefix}: content did not widen ({open_width:.0f} → {st['mainWidth']:.0f})")
            if st["stored"] != "1":
                problems.append(f"{prefix}: collapsed state was not saved to localStorage")
            if st["overflowX"]:
                problems.append(f"{prefix}: collapsed sidebar causes horizontal scrolling")

            # Persistence: the next page opens collapsed with no flash.
            page.goto(base + other_rel, wait_until="domcontentloaded", timeout=30000)
            st = state()
            if not st["collapsedClass"] or st["expanded"] != "false" or st["tocVisibility"] != "hidden":
                problems.append(f"{other_rel} @ {name}: collapsed state did not persist to the next page: {st}")
            page.wait_for_load_state("load")

            # Keyboard: Enter opens, Space closes.
            btn.focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(500)
            st = state()
            if st["collapsedClass"] or st["expanded"] != "true" or st["label"] != "Hide navigation" or st["stored"] != "0":
                problems.append(f"{other_rel} @ {name}: Enter on the toggle did not reopen the sidebar: {st}")
            page.keyboard.press("Space")
            page.wait_for_timeout(500)
            st = state()
            if not st["collapsedClass"] or st["expanded"] != "false" or st["stored"] != "1":
                problems.append(f"{other_rel} @ {name}: Space on the toggle did not collapse the sidebar: {st}")
            if page.evaluate("() => document.activeElement && document.activeElement.hasAttribute('data-toc-toggle')") is not True:
                problems.append(f"{other_rel} @ {name}: focus left the sidebar toggle after keyboard use")
            # Leave the sidebar open for anything that follows.
            page.keyboard.press("Enter")
            page.wait_for_timeout(500)
            if state()["collapsedClass"]:
                problems.append(f"{other_rel} @ {name}: could not reopen the sidebar")
    except Exception as exc:
        problems.append(f"{prefix}: sidebar toggle check failed: {exc}")
    finally:
        page.close()

    if desktop:
        # prefers-reduced-motion: the slide completes immediately.
        ctx = browser.new_context(viewport=size, reduced_motion="reduce")
        rpage = ctx.new_page()
        try:
            rpage.goto(base + rel, wait_until="load", timeout=30000)
            rpage.locator("[data-toc-toggle]").click(timeout=5000)
            rpage.wait_for_timeout(60)
            vis = rpage.evaluate("() => getComputedStyle(document.getElementById('toc')).visibility")
            if vis != "hidden":
                problems.append(f"{prefix}: sidebar still animating under prefers-reduced-motion ({vis})")
        except Exception as exc:
            problems.append(f"{prefix}: reduced-motion sidebar check failed: {exc}")
        finally:
            ctx.close()
    return problems


def open_example_boxes(page) -> int:
    """Open every collapsed Example (Show button) so what is inside can be tested.

    Uses the real button handler, so figures, Quick Checks and help tips inside
    start exactly as they do when a reader opens the solution.
    """
    count = page.evaluate(
        """() => {
          const btns = Array.from(document.querySelectorAll('[data-box-toggle][aria-expanded="false"]'));
          btns.forEach((b) => b.click());
          return btns.length;
        }"""
    )
    if count:
        page.wait_for_timeout(300)
        try:
            wait_figures_rendered(page, timeout_ms=4000, near_only=True)
        except Exception:
            pass
    return count


BOX_STATE_JS = """(id) => {
  const btn = document.querySelector('[data-box-toggle][aria-controls="' + id + '"]');
  const panel = document.getElementById(id);
  const b = btn.getBoundingClientRect();
  const p = panel.getBoundingClientRect();
  return {
    expanded: btn.getAttribute('aria-expanded'),
    label: btn.getAttribute('aria-label'),
    text: (btn.querySelector('.box__toggle-text') || {}).textContent,
    hidden: panel.hidden,
    display: getComputedStyle(panel).display,
    panelH: p.height, panelW: p.width,
    btnW: b.width, btnH: b.height,
    isButton: btn.tagName === 'BUTTON',
  };
}"""

BOX_FIGURES_JS = """(id) => {
  const panel = document.getElementById(id);
  return Array.from(panel.querySelectorAll('[data-tb-figure]')).map((f) => {
    const surf = Array.from(f.querySelectorAll('.tb-panel__surface')).map((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    const media = Array.from(f.querySelectorAll('.tb-panel__surface canvas, .tb-panel__surface svg')).map((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    const fr = f.getBoundingClientRect();
    return { id: f.id, state: f.dataset.tbState, w: Math.round(fr.width), surfaces: surf, media: media };
  });
}"""


def activate_button(btn) -> None:
    btn.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
    clear_sticky_header(btn)
    try:
        wait_figures_rendered(btn.page, timeout_ms=3000, near_only=True)
    except Exception:
        pass
    try:
        btn.click(timeout=5000)
    except Exception:
        btn.evaluate("el => el.click()")
    btn.page.wait_for_timeout(250)


def box_toggle_text(btn, open: bool) -> str:
    """Visible toggle label: Exercises use Show/Hide Solution; Examples use Show/Hide."""
    is_exercise = btn.evaluate("el => !!(el.closest && el.closest('.box--exercise'))")
    verb = "Hide" if open else "Show"
    return f"{verb} Solution" if is_exercise else verb


def check_example_toggles(page, rel: str, viewport_name: str, quick: bool = False) -> list[str]:
    """Example/Exercise Show/Hide: aria, 44px target, mouse, keyboard, figures sized after opening.

    quick=True (check.py --quick): every box still gets the initial-state checks (collapsed, Show
    label, aria-controls, 44px); the open/close round trip runs on the first box and on every box
    that holds a figure (the figure mounts when it opens). All boxes share one click handler.
    """
    problems: list[str] = []
    prefix = f"{rel} @ {viewport_name}"
    buttons = page.locator("[data-box-toggle]")
    count = buttons.count()
    try:
        for i in range(count):
            btn = buttons.nth(i)
            panel_id = btn.get_attribute("aria-controls") or ""
            if not panel_id or page.locator(f"[id='{panel_id}']").count() != 1:
                problems.append(f"{prefix}: example toggle {i} has no matching aria-controls panel ({panel_id!r})")
                continue
            st = page.evaluate(BOX_STATE_JS, panel_id)
            if not st["isButton"]:
                problems.append(f"{prefix}: {panel_id} toggle is not a <button>")
            want = box_toggle_text(btn, False)
            if st["expanded"] != "false" or not st["hidden"] or st["text"] != want or not (st["label"] or "").startswith("Show"):
                problems.append(f"{prefix}: {panel_id} should start collapsed with a Show button: {st}")
            if st["btnW"] < MIN_TARGET_PX - 0.5 or st["btnH"] < MIN_TARGET_PX - 0.5:
                problems.append(f"{prefix}: {panel_id} toggle is {st['btnW']:.0f}×{st['btnH']:.0f}px (need {MIN_TARGET_PX})")
            if quick and i > 0 and not page.evaluate(
                "(id) => !!document.getElementById(id).querySelector('[data-tb-figure]')", panel_id
            ):
                continue
            # Open.
            activate_button(btn)
            st = page.evaluate(BOX_STATE_JS, panel_id)
            want = box_toggle_text(btn, True)
            if st["expanded"] != "true" or st["hidden"] or st["text"] != want or not (st["label"] or "").startswith("Hide") or st["panelH"] < 10:
                problems.append(f"{prefix}: {panel_id} did not open on click: {st}")
                continue
            # Figures inside must be laid out at a real size.
            if page.evaluate("(id) => !!document.getElementById(id).querySelector('[data-tb-figure]')", panel_id):
                try:
                    page.wait_for_function(
                        """(id) => Array.from(document.getElementById(id).querySelectorAll('[data-tb-figure]'))
                            .every((f) => f.dataset.tbState === 'live')""",
                        arg=panel_id,
                        timeout=8000,
                    )
                except Exception:
                    pass
                page.wait_for_timeout(300)
                for fig in page.evaluate(BOX_FIGURES_JS, panel_id):
                    sized = fig["w"] > 0 and fig["surfaces"] and all(w > 0 and h > 0 for w, h in fig["surfaces"]) \
                        and fig["media"] and all(w > 0 and h > 0 for w, h in fig["media"])
                    if fig["state"] != "live" or not sized:
                        problems.append(f"{prefix}: figure {fig['id']} inside {panel_id} is not live and sized after opening: {fig}")
            # Close again.
            activate_button(btn)
            st = page.evaluate(BOX_STATE_JS, panel_id)
            if st["expanded"] != "false" or not st["hidden"] or st["text"] != box_toggle_text(btn, False):
                problems.append(f"{prefix}: {panel_id} did not close on click: {st}")
        # Keyboard on the first toggle: Enter opens, Space closes, focus stays on the button.
        if count:
            btn = buttons.first
            panel_id = btn.get_attribute("aria-controls")
            btn.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
            clear_sticky_header(btn)
            btn.focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(250)
            st = page.evaluate(BOX_STATE_JS, panel_id)
            if st["expanded"] != "true" or st["hidden"]:
                problems.append(f"{prefix}: {panel_id} did not open on Enter: {st}")
            page.keyboard.press("Space")
            page.wait_for_timeout(250)
            st = page.evaluate(BOX_STATE_JS, panel_id)
            if st["expanded"] != "false" or not st["hidden"]:
                problems.append(f"{prefix}: {panel_id} did not close on Space: {st}")
            if not page.evaluate("() => document.activeElement && document.activeElement.hasAttribute('data-box-toggle')"):
                problems.append(f"{prefix}: focus left the example toggle after keyboard use")
    except Exception as exc:
        problems.append(f"{prefix}: example toggle check failed: {exc}")
    return problems


def check_example_print(page, rel: str) -> list[str]:
    """In print, solutions are expanded and the Show/Hide buttons are not printed."""
    problems: list[str] = []
    try:
        page.emulate_media(media="print")
        rows = page.evaluate(
            """() => ({
              panels: Array.from(document.querySelectorAll('.example__more, .exercise__more, .box__more')).map((p) => getComputedStyle(p).display),
              toggles: Array.from(document.querySelectorAll('[data-box-toggle]')).map((b) => getComputedStyle(b).display),
            })"""
        )
        if any(d == "none" for d in rows["panels"]):
            problems.append(f"{rel} (print): a collapsed example solution is not expanded in print")
        if any(d != "none" for d in rows["toggles"]):
            problems.append(f"{rel} (print): an example Show/Hide button is still visible in print")
    except Exception as exc:
        problems.append(f"{rel} (print): print check failed: {exc}")
    finally:
        page.emulate_media(media="screen")
    return problems


def check_example_reduced_motion(browser, base: str, rel: str, size) -> list[str]:
    """prefers-reduced-motion: opening an example does not animate."""
    ctx = browser.new_context(viewport=size, reduced_motion="reduce")
    page = ctx.new_page()
    problems: list[str] = []
    try:
        page.goto(base + rel, wait_until="load", timeout=30000)
        page.evaluate("() => document.querySelector('[data-box-toggle]').click()")
        page.wait_for_timeout(50)
        dur = page.evaluate(
            "() => parseFloat(getComputedStyle(document.querySelector('.example__more:not([hidden]), .exercise__more:not([hidden]), .box__more:not([hidden])')).animationDuration)"
        )
        if dur and dur > 0.001:
            problems.append(f"{rel}: example reveal still animates under prefers-reduced-motion ({dur}s)")
    except Exception as exc:
        problems.append(f"{rel}: reduced-motion example check failed: {exc}")
    finally:
        ctx.close()
    return problems


def check_help_tips(page, rel: str, viewport_name: str) -> list[str]:
    """Help tips on desktop: hover opens an inline term, click toggles a box tip,
    Enter on the focused trigger opens it, click outside and Escape close it."""
    problems: list[str] = []
    prefix = f"{rel} @ {viewport_name}"
    count = page.locator(".help-tip__btn").count()
    if count == 0:
        return problems
    try:
        term = page.locator(".help-tip--term > .help-tip__btn")
        is_term = term.count() > 0
        btn = term.first if is_term else page.locator(".help-tip__btn").first
        btn.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
        wait_layout_settled(page)
        clear_sticky_header(btn)

        if is_term:
            # Fine pointer: hovering the term opens it; leaving closes it.
            btn.hover(timeout=5000)
            page.wait_for_timeout(250)
            if not tip_panel_open(page):
                problems.append(f"{prefix}: help tip did not open on hover")
                return problems
            page.mouse.move(2, 2)
            page.wait_for_timeout(250)
            if tip_panel_open(page):
                problems.append(f"{prefix}: help tip did not close when the pointer left")
                return problems
        else:
            safe_click(btn)
            page.wait_for_timeout(200)
            if not tip_panel_open(page):
                problems.append(f"{prefix}: help tip did not open on click")
                return problems
            safe_click(page.locator("#main h1"))
            page.wait_for_timeout(200)
            if tip_panel_open(page):
                problems.append(f"{prefix}: help tip did not dismiss when clicking outside")
                return problems

        # Keyboard: Enter on the focused trigger opens it, Escape closes it.
        btn.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
        clear_sticky_header(btn)
        page.mouse.move(2, 2)
        btn.focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)
        if not tip_panel_open(page):
            problems.append(f"{prefix}: help tip did not open on Enter")
            return problems
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        if tip_panel_open(page):
            problems.append(f"{prefix}: help tip did not close on Escape")
    except Exception as exc:
        problems.append(f"{prefix}: help tip check failed: {exc}")
    return problems


def check_no_inline_styles(pages: dict[str, dict]) -> list[str]:
    problems: list[str] = []
    style_re = re.compile(r"\sstyle\s*=", re.I)
    for rel, page in sorted(pages.items()):
        if style_re.search(page["text"]):
            problems.append(f"{rel}: inline style= attribute found in the output HTML")
    return problems



STYLESHEET_HREF_RE = re.compile(
    r'<link\b[^>]*\brel=["\']stylesheet["\'][^>]*>',
    re.I,
)
HREF_IN_LINK_RE = re.compile(
    r"""\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')""",
    re.I,
)


def stylesheet_hrefs(html: str) -> list[str]:
    hrefs: list[str] = []
    for tag in STYLESHEET_HREF_RE.findall(html):
        m = HREF_IN_LINK_RE.search(tag)
        if m:
            hrefs.append(m.group(1) or m.group(2))
    return hrefs


def check_katex_css_linked(html: str, label: str) -> list[str]:
    """katex.min.css must be linked once, from the local assets copy, before textbook.css."""
    hrefs = stylesheet_hrefs(html)
    katex = [i for i, h in enumerate(hrefs) if "katex.min.css" in h]
    if not katex:
        return [f"{label}: missing katex.min.css stylesheet"]
    problems: list[str] = []
    if len(katex) > 1:
        problems.append(f"{label}: katex.min.css is linked more than once")
    href = hrefs[katex[0]]
    if "node_modules" in href:
        problems.append(
            f"{label}: katex.min.css must be the local assets copy, not {href}"
        )
    textbook = [i for i, h in enumerate(hrefs) if re.search(r"(^|/)textbook\.css$", h)]
    if textbook and katex[0] > textbook[0]:
        problems.append(f"{label}: katex.min.css must be linked before textbook.css")
    return problems


def check_katex_css_sources() -> list[str]:
    """Static link-order check on the template, harness pages, and built HTML."""
    problems: list[str] = []
    problems.extend(
        check_katex_css_linked(
            (ROOT / "templates" / "page.html").read_text(encoding="utf-8"),
            "templates/page.html",
        )
    )
    harness = ROOT / "harness"
    if harness.is_dir():
        for path in sorted(harness.glob("*.html")):
            problems.extend(
                check_katex_css_linked(
                    path.read_text(encoding="utf-8"),
                    f"harness/{path.name}",
                )
            )
    if OUTPUT_DIR.is_dir():
        for path in sorted(OUTPUT_DIR.glob("*.html")):
            problems.extend(
                check_katex_css_linked(
                    path.read_text(encoding="utf-8"),
                    path.relative_to(OUTPUT_DIR).as_posix(),
                )
            )
    css = OUTPUT_DIR / "assets" / "katex.min.css"
    if OUTPUT_DIR.is_dir() and not css.is_file():
        problems.append("site-output/assets/katex.min.css is missing")
    elif css.is_file():
        text = css.read_text(encoding="utf-8")
        if "url(fonts/" not in text and "url('fonts/" not in text and 'url("fonts/' not in text:
            problems.append("site-output/assets/katex.min.css does not use relative url(fonts/...)")
        fonts = OUTPUT_DIR / "assets" / "fonts"
        if not fonts.is_dir() or not list(fonts.glob("KaTeX_*")):
            problems.append("site-output/assets/fonts/ is missing KaTeX font files")
    return problems


KATEX_MATHML_VISIBLE_JS = r"""
() => {
  const bad = [];
  for (const el of document.querySelectorAll('.katex-mathml')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
      continue;
    }
    // KaTeX clips this to about 1px; if it is laid out at text size, the
    // MathML paints next to the HTML math ("c = 1c = 1").
    if (r.width > 2 || r.height > 2) {
      bad.push({
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      });
    }
  }
  return bad;
}
"""


def check_katex_mathml_hidden(page, rel: str, viewport_name: str | None = None) -> list[str]:
    """Fail if a .katex-mathml node is visible instead of clipped to ~1px."""
    try:
        rows = page.evaluate(KATEX_MATHML_VISIBLE_JS)
    except Exception as exc:
        loc = f"{rel} @ {viewport_name}" if viewport_name else rel
        return [f"{loc}: could not measure .katex-mathml visibility: {exc}"]
    if not rows:
        return []
    loc = f"{rel} @ {viewport_name}" if viewport_name else rel
    problems = []
    for row in rows[:5]:
        problems.append(
            f"{loc}: .katex-mathml is visible ({row['w']}×{row['h']}px), "
            f"expected ~1px clipped — {row['text']!r}"
        )
    if len(rows) > 5:
        problems.append(f"{loc}: {len(rows) - 5} more visible .katex-mathml element(s)")
    return problems


def check_harness_katex_mathml() -> list[str]:
    """Load each harness page from the site root and assert MathML stays clipped."""
    harness = ROOT / "harness"
    pages = sorted(harness.glob("*.html")) if harness.is_dir() else []
    if not pages:
        return []
    problems: list[str] = []
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return ["Playwright is required to check harness .katex-mathml visibility"]
    ensure_browsers_path()
    server, port = start_server(ROOT)
    base = f"http://127.0.0.1:{port}/"
    print("  checking .katex-mathml visibility on harness pages")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                for path in pages:
                    rel = path.relative_to(ROOT).as_posix()
                    page = open_page(browser, VIEWPORTS["desktop"])
                    response = page.goto(base + rel, wait_until="load", timeout=30000)
                    if response is None or not response.ok:
                        status = response.status if response else "no response"
                        problems.append(f"{rel}: harness navigation failed ({status})")
                        page.close()
                        continue
                    # Let figures or the question engine add any runtime KaTeX.
                    try:
                        wait_for_interactive_figures(page, timeout=5000)
                    except Exception:
                        pass
                    try:
                        page.wait_for_function(
                            "() => document.documentElement.dataset.tbQuestions === 'ready' "
                            "|| !document.querySelector('section.checkpoint')",
                            timeout=8000,
                        )
                    except Exception:
                        pass
                    # Open a hint, if present, so client-rendered KaTeX is in the DOM.
                    hint = page.locator(".tb-q__btn--hint")
                    if hint.count():
                        try:
                            hint.first.click(timeout=2000)
                            page.wait_for_timeout(250)
                        except Exception:
                            pass
                    problems.extend(check_katex_mathml_hidden(page, rel, "desktop"))
                    print(f"  katex-mathml checked {rel}")
                    page.close()
            finally:
                browser.close()
    except Exception as exc:
        problems.append(f"harness katex-mathml check failed: {exc}")
    finally:
        server.shutdown()
        server.server_close()
    return problems


def check_hardcoded_colors() -> list[str]:

    problems: list[str] = []
    hex_re = re.compile(r"#(?:[0-9a-fA-F]{3,8})\b")
    func_re = re.compile(r"\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklch|color)\s*\(", re.I)
    named = {
        "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque",
        "black", "blanchedalmond", "blue", "blueviolet", "brown", "burlywood",
        "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", "cornsilk",
        "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray",
        "darkgreen", "darkgrey", "darkkhaki", "darkmagenta", "darkolivegreen",
        "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen",
        "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise",
        "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue",
        "firebrick", "floralwhite", "forestgreen", "fuchsia", "gainsboro",
        "ghostwhite", "gold", "goldenrod", "gray", "green", "greenyellow", "grey",
        "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender",
        "lavenderblush", "lawngreen", "lemonchiffon", "lightblue", "lightcoral",
        "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey",
        "lightpink", "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray",
        "lightslategrey", "lightsteelblue", "lightyellow", "lime", "limegreen",
        "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue", "mediumorchid",
        "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen",
        "mediumturquoise", "mediumvioletred", "midnightblue", "mintcream",
        "mistyrose", "moccasin", "navajowhite", "navy", "oldlace", "olive", "olivedrab",
        "orange", "orangered", "orchid", "palegoldenrod", "palegreen", "paleturquoise",
        "palevioletred", "papayawhip", "peachpuff", "peru", "pink", "plum",
        "powderblue", "purple", "rebeccapurple", "red", "rosybrown", "royalblue",
        "saddlebrown", "salmon", "sandybrown", "seagreen", "seashell", "sienna",
        "silver", "skyblue", "slateblue", "slategray", "slategrey", "snow",
        "springgreen", "steelblue", "tan", "teal", "thistle", "tomato", "turquoise",
        "violet", "wheat", "white", "whitesmoke", "yellow", "yellowgreen",
    }
    named_re = re.compile(
        r"(?<![-\w])(" + "|".join(sorted(named, key=len, reverse=True)) + r")(?![-\w])",
        re.I,
    )
    vendor = {"tokens.css", "theme.css", "katex.min.css"}
    for root in (ROOT / "assets", OUTPUT_DIR / "assets"):
        if not root.exists():
            continue
        for path in sorted(root.glob("*.css")):
            if path.name in vendor:
                continue
            css = re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)
            label = str(path)
            for match in hex_re.finditer(css):
                problems.append(f"{label}: hard-coded color {match.group(0)}")
            for match in func_re.finditer(css):
                problems.append(
                    f"{label}: hard-coded color function starting at {match.group(0)}"
                )
            for match in named_re.finditer(css):
                problems.append(f"{label}: hard-coded named color {match.group(0)}")
    return problems


def clear_sticky_header(locator) -> None:
    """If the sticky header covers the target, scroll until the target is clear.

    A long solution that just opened can leave the summary tucked under the
    header; a following tap then hits the toolbar instead of the summary.
    """
    locator.evaluate(
        """el => {
          const header = document.querySelector('.site-header');
          const hh = header ? header.getBoundingClientRect().bottom : 0;
          const r = el.getBoundingClientRect();
          if (r.top < hh + 8) {
            window.scrollBy(0, r.top - hh - 16);
          }
        }"""
    )


def wait_layout_settled(page, timeout_ms: int = 1500) -> None:
    """Wait until the document height is stable after a details toggle or figure init."""
    deadline = time.monotonic() + timeout_ms / 1000
    last = None
    stable = 0
    while time.monotonic() < deadline:
        height = page.evaluate("() => document.documentElement.scrollHeight")
        if height == last:
            stable += 1
            if stable >= 3:
                return
        else:
            stable = 0
            last = height
        page.wait_for_timeout(50)


def activate_summary(summary) -> None:
    """Open or close a <details> summary with a real click."""
    summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
    clear_sticky_header(summary)
    wait_layout_settled(summary.page)
    try:
        summary.click(timeout=5000)
    except Exception:
        summary.evaluate("el => el.click()")
    summary.page.wait_for_timeout(200)


def check_collapsibles(page, rel: str, viewport_name: str) -> list[str]:
    problems: list[str] = []
    prefix = f"{rel} @ {viewport_name}"
    details = page.locator("details.solution, details.note")
    count = details.count()
    if count == 0:
        return problems
    try:
        for index in range(count):
            item = details.nth(index)
            summary = item.locator(":scope > summary")
            kind = item.get_attribute("class") or "details"
            if item.evaluate("el => el.open"):
                summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
                clear_sticky_header(summary)
                wait_layout_settled(page)
                activate_summary(summary)
                page.wait_for_timeout(200)
            summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
            clear_sticky_header(summary)
            wait_layout_settled(page)
            activate_summary(summary)
            page.wait_for_timeout(200)
            if not item.evaluate("el => el.open"):
                problems.append(f"{prefix}: {kind} did not open on click")
                continue
            # Opening a long solution shifts the page and can start nearby figures.
            summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
            wait_layout_settled(page)
            try:
                wait_figures_rendered(page, timeout_ms=4000, near_only=True)
            except Exception:
                pass
            clear_sticky_header(summary)
            wait_layout_settled(page)
            activate_summary(summary)
            page.wait_for_timeout(200)
            if item.evaluate("el => el.open"):
                # Opening a long solution plus nearby figure init can move the
                # summary under the sticky header after the first tap is aimed.
                summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
                clear_sticky_header(summary)
                wait_layout_settled(page)
                activate_summary(summary)
                page.wait_for_timeout(200)
            if item.evaluate("el => el.open"):
                problems.append(f"{prefix}: {kind} did not close on click")

        first = details.first
        summary = first.locator(":scope > summary")
        if first.evaluate("el => el.open"):
            summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
            activate_summary(summary)
            page.wait_for_timeout(200)
        summary.evaluate("el => el.scrollIntoView({block: 'center', inline: 'nearest'})")
        summary.focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)
        if not first.evaluate("el => el.open"):
            problems.append(f"{prefix}: collapsible did not open on Enter")
        else:
            page.keyboard.press("Enter")
            page.wait_for_timeout(200)
            if first.evaluate("el => el.open"):
                problems.append(f"{prefix}: collapsible did not close on Enter")
    except Exception as exc:
        problems.append(f"{prefix}: collapsible click/keyboard check failed: {exc}")
    return problems


def run_browser_checks(
    pages: dict[str, dict],
    *,
    wipe_stale: bool = True,
    quick: bool = False,
    screenshots: bool = True,
) -> tuple[list[str], set[Path]]:
    problems: list[str] = []
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise CheckError(
            "Playwright is not installed in this Python environment. "
            "Install requirements and browsers as described in the README."
        ) from exc

    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    written_shots: set[Path] = set()

    html_pages = sorted(pages)
    server, port = start_server(OUTPUT_DIR)
    base = f"http://127.0.0.1:{port}/"
    ensure_browsers_path()

    tap_checked = 0
    tap_failed = 0

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                all_viewports = list(VIEWPORTS.items())
                for rel in html_pages:
                    stem = Path(rel).stem
                    for name, size in all_viewports:
                        _t_page = time.monotonic()
                        page = open_page(browser, size)
                        url = base + rel
                        page_errors: list[str] = []
                        if quick:  # full mode gets these from check_figures/subpath; quick has to catch them here
                            page.on("console", lambda m, e=page_errors: e.append(m.text) if m.type == "error" else None)
                            page.on("pageerror", lambda x, e=page_errors: e.append(str(x)))
                        with T.span("browser: page load (networkidle)"):
                            response = page.goto(url, wait_until="networkidle", timeout=30000)
                        if response is None or not response.ok:
                            status = response.status if response else "no response"
                            problems.append(
                                f"Screenshot navigation failed for {rel} @ {name} ({status})"
                            )
                            page.close()
                            continue
                        out = SHOT_DIR / f"{stem}--{name}.png"
                        if screenshots:
                            with T.span("browser: full-page screenshot (waits for every figure)"):
                                problems.extend(screenshot_page_with_figures(page, out, rel, name))
                            written_shots.add(out)
                        else:
                            with T.span("browser: figure smoke test (mount + paint, one at a time)"):
                                problems.extend(smoke_figures(page, rel))
                        with T.span("browser: KaTeX MathML hidden check"):
                            problems.extend(check_katex_mathml_hidden(page, rel, name))
                        if screenshots:
                            print(
                                f"  screenshot {out.relative_to(ROOT)}  "
                                f"({size['width']}x{size['height']}, desktop)"
                            )
                        else:
                            print(f"  checked {rel} @ {name} ({size['width']}x{size['height']}, desktop)")

                        # Tap-target size in the default state.
                        with T.span("browser: tap-target sweep (closed examples)"):
                            fails, checked, nfail = measure_tap_targets(page, rel, name)
                        problems.extend(fails)
                        tap_checked += checked
                        tap_failed += nfail

                        # Example Show/Hide, then open every Example so help tips,
                        # figures and Quick Checks inside are tested and measured too.
                        with T.span("browser: example/exercise Show-Hide toggle tests"):
                            problems.extend(check_example_toggles(page, rel, name, quick=quick))
                        if open_example_boxes(page):
                            if quick:
                                with T.span("browser: figure smoke test, all examples open"):
                                    problems.extend(smoke_figures(page, rel))
                            with T.span("browser: tap-target sweep (examples open)"):
                                fails, checked, nfail = measure_tap_targets(
                                    page, rel, f"{name} (examples open)"
                                )
                            problems.extend(fails)
                            tap_checked += checked
                            tap_failed += nfail
                        with T.span("browser: help tips"):
                            problems.extend(check_help_tips(page, rel, name))
                        with T.span("browser: collapsible notes/solutions"):
                            problems.extend(check_collapsibles(page, rel, name))

                        problems.extend(f"{rel} @ {name}: console error: {e}" for e in page_errors)
                        page.close()
                        T.add(f"browser page total: {rel}", time.monotonic() - _t_page)

                # Collapsible sidebar: on the first two pages.
                if len(html_pages) >= 2:
                    for name, size in all_viewports:
                        with T.span("browser: sidebar collapse test"):
                            problems.extend(
                                check_sidebar_toggle(
                                    browser, base, html_pages[0], html_pages[1], name, size
                                )
                            )
                    print(f"  sidebar toggle checked at {len(all_viewports)} viewport(s)")

                # Example toggles with a mouse and keyboard, print and reduced motion:
                # on the first page that has an Example solution.
                example_pages = [
                    rel for rel in html_pages
                    if "data-box-toggle" in (OUTPUT_DIR / rel).read_text(encoding="utf-8")
                ]
                if example_pages:
                    ex_rel = example_pages[0]
                    for name, size in VIEWPORTS.items():
                        page = open_page(browser, size)
                        try:
                            page.goto(base + ex_rel, wait_until="load", timeout=30000)
                            with T.span("browser: extra example toggle + print test (first page)"):
                                problems.extend(check_example_toggles(page, ex_rel, name, quick=quick))
                                if name == "desktop":
                                    problems.extend(check_example_print(page, ex_rel))
                        finally:
                            page.close()
                    with T.span("browser: reduced-motion example test"):
                        problems.extend(
                            check_example_reduced_motion(browser, base, ex_rel, VIEWPORTS["desktop"])
                        )
                    print(f"  example toggles checked on {ex_rel} (mouse, keyboard, print, reduced motion)")
            finally:
                browser.close()
    except Exception as exc:
        problems.append(f"Browser check run failed: {exc}")
    finally:
        server.shutdown()
        server.server_close()

    print(
        f"  tap targets: {tap_checked} measured at desktop, "
        f"{tap_failed} below {MIN_TARGET_PX}×{MIN_TARGET_PX} CSS px"
    )
    if wipe_stale:
        wipe_stale_page_shots(written_shots)
    return problems, written_shots



# Root-absolute site URLs break a GitHub Pages project site under /<repo>/.
# Matches href/src/data-tb-module, CSS url(), and JS import/from/new URL.
ABS_URL_RE = re.compile(
    r"""(?:\b(?:src|href|data-tb-module|poster|action)\s*=\s*["']"""
    r"""|\bfrom\s+["']"""
    r"""|\bimport\s*\(\s*["']"""
    r"""|\burl\(\s*["']?"""
    r"""|\bnew\s+URL\(\s*["'])"""
    r"""/(?!/)"""
)

# Files owned by the controls worker. Hits here are reported, not edited.
CONTROLS_OWNED_PREFIXES = (
    "assets/tb-controls.js",
    "assets/controls/",
    "figures/interactive/",
)


def is_controls_owned(rel: str) -> bool:
    posix = rel.replace("\\", "/")
    return posix == "assets/tb-controls.js" or posix.startswith(CONTROLS_OWNED_PREFIXES[1:])


def check_root_absolute_urls() -> tuple[list[str], list[str]]:
    """Fail on root-absolute URLs in output HTML, CSS, or JS.

    External https:// and protocol-relative // links are ignored.
    Returns (problems, owned_hits) so the report can list the controls
    worker's files separately; both still fail the check.
    """
    problems: list[str] = []
    owned: list[str] = []
    if not OUTPUT_DIR.exists():
        return ["site-output/ is missing; cannot scan for root-absolute URLs."], []
    for path in sorted(OUTPUT_DIR.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in {".html", ".css", ".js", ".mjs"}:
            continue
        rel = path.relative_to(OUTPUT_DIR).as_posix()
        text = path.read_text(encoding="utf-8", errors="replace")
        for match in ABS_URL_RE.finditer(text):
            line = text[: match.start()].count("\n") + 1
            snippet = match.group(0).replace("\n", " ")
            # Show a bit of the URL itself
            end = min(len(text), match.end() + 40)
            snippet = text[match.start() : end].splitlines()[0]
            if len(snippet) > 80:
                snippet = snippet[:77] + "..."
            msg = f"{rel}:{line}: root-absolute URL near {snippet!r}"
            if is_controls_owned(rel):
                owned.append(msg)
            problems.append(msg)
    return problems, owned


def run_subpath_test(pages: dict[str, dict]) -> list[str]:
    """Serve a copy of site-output under /textbook-test/ and check loads."""
    problems: list[str] = []
    parent = Path("/tmp/ghp")
    dest = parent / "textbook-test"
    if parent.exists():
        shutil.rmtree(parent)
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(OUTPUT_DIR, dest, symlinks=False)

    viewports = [
        ("desktop", VIEWPORTS["desktop"], False),
    ]
    html_pages = sorted(pages)
    server, port = start_server(parent)
    base = f"http://127.0.0.1:{port}/textbook-test/"
    ensure_browsers_path()
    print(f"  subpath test at {base}")

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        shutil.rmtree(parent, ignore_errors=True)
        raise CheckError(
            "Playwright is not installed in this Python environment."
        ) from exc

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                for rel in html_pages:
                    for name, size, _unused in viewports:
                        page = open_page(browser, size)
                        responses: list = []
                        failed: list[str] = []
                        console: list[str] = []

                        def on_response(resp):
                            responses.append(resp)

                        def on_request_failed(req):
                            failed.append(f"{req.url} ({req.failure})")

                        def on_console(msg):
                            if msg.type == "error":
                                console.append(msg.text)

                        def on_pageerror(err):
                            console.append(str(err))

                        page.on("response", on_response)
                        page.on("requestfailed", on_request_failed)
                        page.on("console", on_console)
                        page.on("pageerror", on_pageerror)

                        url = base + rel
                        response = page.goto(url, wait_until="networkidle", timeout=30000)
                        if response is None or not response.ok:
                            status = response.status if response else "no response"
                            problems.append(
                                f"subpath {rel} @ {name}: navigation failed ({status})"
                            )
                            page.close()
                            continue

                        # Every request must stay under the subpath (except about:blank).
                        for resp in responses:
                            u = resp.url
                            parsed = urlparse(u)
                            if parsed.scheme in {"data", "blob"}:
                                continue
                            if parsed.netloc and parsed.netloc != f"127.0.0.1:{port}":
                                # External https:// is allowed; nothing in this preview should need it.
                                continue
                            path = parsed.path or "/"
                            if path == "/favicon.ico":
                                continue
                            if not (path == "/textbook-test" or path.startswith("/textbook-test/")):
                                problems.append(
                                    f"subpath {rel} @ {name}: request escaped the subpath: {u}"
                                )
                            if resp.status >= 400:
                                problems.append(
                                    f"subpath {rel} @ {name}: asset {resp.status} {u}"
                                )

                        for item in failed:
                            if "/favicon.ico" in item:
                                continue
                            problems.append(f"subpath {rel} @ {name}: request failed {item}")

                        # Links, anchors, and data-tb-module on this page.
                        info = page.evaluate(
                            """() => {
                              const refs = [];
                              for (const el of document.querySelectorAll('[href], [src], [data-tb-module]')) {
                                const attr = el.hasAttribute('data-tb-module') ? 'data-tb-module'
                                  : el.hasAttribute('href') ? 'href' : 'src';
                                refs.push({attr, raw: el.getAttribute(attr), abs: el[attr === 'href' ? 'href' : (attr === 'src' ? 'src' : el.getAttribute(attr))]});
                              }
                              const ids = new Set(Array.from(document.querySelectorAll('[id]')).map(e => e.id));
                              return {refs, ids: Array.from(ids), base: document.baseURI};
                            }"""
                        )
                        for ref in info["refs"]:
                            raw = (ref.get("raw") or "").strip()
                            if not raw or raw.startswith("javascript:") or raw.startswith("data:"):
                                continue
                            if raw.startswith("mailto:") or raw.startswith("tel:"):
                                continue
                            if raw.startswith("/"):
                                problems.append(
                                    f"subpath {rel} @ {name}: root-absolute {ref['attr']}={raw!r}"
                                )
                                continue
                            if raw.startswith("#"):
                                frag = raw[1:]
                                if frag and frag not in info["ids"]:
                                    problems.append(
                                        f"subpath {rel} @ {name}: missing anchor {raw}"
                                    )
                                continue
                            # Resolve against the page URL
                            abs_url = urljoin(url, raw)
                            parsed = urlparse(abs_url)
                            path = parsed.path or "/"
                            # Off-site http(s) links are allowed (the preview
                            # "Live book" link, OpenStax, Creative Commons,
                            # imported source citations, and other attribution).
                            # Site-relative links must still stay under
                            # /textbook-test/. Root-absolute paths are still
                            # flagged above.
                            if parsed.scheme in ("http", "https") and parsed.netloc and parsed.netloc != f"127.0.0.1:{port}":
                                continue
                            if not path.startswith("/textbook-test/"):
                                problems.append(
                                    f"subpath {rel} @ {name}: {ref['attr']}={raw!r} resolved outside the subpath ({abs_url})"
                                )
                                continue
                            # Site-relative file under the copy
                            rel_file = path[len("/textbook-test/"):]
                            if parsed.fragment:
                                # Only check anchors when the target is an HTML page we have parsed
                                target_name = PurePosixPath(rel_file).name
                                # Fetch ids if same origin file exists
                                target_path = dest / rel_file
                                if target_path.is_file() and target_path.suffix == ".html":
                                    # ids of other pages from the `pages` map, keyed by site-relative path
                                    target_ids = pages.get(rel_file, {}).get("ids")
                                    if target_ids is not None and parsed.fragment not in target_ids:
                                        problems.append(
                                            f"subpath {rel} @ {name}: broken anchor {raw} (#{parsed.fragment} not in {rel_file})"
                                        )
                            else:
                                if not (dest / rel_file).exists() and not path.endswith("/"):
                                    problems.append(
                                        f"subpath {rel} @ {name}: missing asset {ref['attr']}={raw!r} ({rel_file})"
                                    )

                        for err in console:
                            # Missing optional controls file is still an error once the tag is relative
                            # and the file exists; report genuine console failures.
                            problems.append(f"subpath {rel} @ {name}: console error: {err}")

                        print(f"  subpath checked {rel} @ {name}")
                        page.close()
            finally:
                browser.close()
    except Exception as exc:
        problems.append(f"subpath test failed: {exc}")
    finally:
        server.shutdown()
        server.server_close()
        shutil.rmtree(parent, ignore_errors=True)
    return problems


def is_chapter0_page(rel: str) -> bool:
    """Chapter 0 pages may keep legacy names (e.g. 02-02-01-placeholder-...).

    The legacy chapter-0 placeholders all have "placeholder" in their names, so
    real section 2.2 pages (02-02-0N-...) are not treated as chapter 0.
    """
    name = Path(rel).name
    return name.startswith("00-") or "placeholder" in name


def wipe_stale_page_shots(written_shots: set[Path]) -> None:
    """Remove leftover page screenshots, keeping figure-hook shots and crops."""
    if not SHOT_DIR.exists():
        return
    for old in SHOT_DIR.glob("*.png"):
        if old in written_shots:
            continue
        name = old.name
        if name.startswith("fig-") or name.startswith("quick-check") or "crop" in name:
            continue
        if re.search(r"--(phone|tablet|desktop|ipad-.+)\.png$", name):
            old.unlink()


def check_math_ref_spacing(pages: dict[str, dict]) -> list[str]:
    """Fail if a ref or inline math is followed by a space before punctuation."""
    problems: list[str] = []
    try:
        from latex_pipeline import _matching_span_end
    except ImportError:
        _matching_span_end = None
    ref_re = re.compile(r'<a class="tb-ref"[^>]*>.*?</a>', re.S)
    for rel, page in sorted(pages.items()):
        text = page["text"]
        reasons: list[str] = []
        for m in ref_re.finditer(text):
            chunk = m.group(0)
            inner = re.search(r"<a class=\"tb-ref\"[^>]*>(.*)</a>", chunk, re.S)
            body = inner.group(1) if inner else ""
            if body != body.strip():
                reasons.append("space inside a ref link")
                break
            after = text[m.end():m.end() + 8]
            if re.match(r"\s+[.,;!?]", after):
                reasons.append("space before punctuation after a ref")
                break
        if re.search(r"(?:&nbsp;|&#160;|\xa0)\s+<a class=\"tb-ref\"", text):
            reasons.append("space between a nbsp and a ref")
        if _matching_span_end is not None:
            i = 0
            needle = '<span class="katex"'
            while True:
                start = text.find(needle, i)
                if start < 0:
                    break
                end = _matching_span_end(text, start)
                if end < 0:
                    break
                j = end
                while j < len(text) and text[j] in " \t\n\r\f\v\u00a0":
                    j += 1
                if j > end and j < len(text) and text[j] in ".,;:!?":
                    reasons.append("space before punctuation after inline math")
                    break
                i = end
        if reasons:
            problems.append(f"{rel}: stray " + "; ".join(dict.fromkeys(reasons)))
    return problems


def check_chapter0_hidden(pages: dict[str, dict]) -> list[str]:
    """The default (student) site must not show chapter 0 in pages, TOC, or prev/next."""
    problems: list[str] = []
    leaked = sorted(rel for rel in pages if is_chapter0_page(rel))
    if leaked:
        problems.append(
            "default site includes chapter 0 page(s): " + ", ".join(leaked)
        )
    markers = (
        "0.2 Placeholder",
        "Placeholder pages",
        "Pipeline Tests",
        "Tests and Demos",
        "previous subsection: 0.",
        "Previous subsection: 0.",
        "previous section: 0.",
    )
    for rel, page in sorted(pages.items()):
        text = page["text"]
        for marker in markers:
            if marker in text:
                problems.append(
                    f"{rel}: chapter 0 still appears in the TOC or prev/next ({marker!r})"
                )
                break
    return problems


def snapshot_site(src: Path) -> Path:
    """Private copy of a site tree so a later rebuild cannot 404 mid-check."""
    tmp = Path(tempfile.mkdtemp(prefix="tb-check-site-"))
    shutil.copytree(src, tmp / "site", symlinks=False)
    atexit.register(lambda: shutil.rmtree(tmp, ignore_errors=True))
    return tmp / "site"


def set_output_dir(path: Path) -> None:
    global OUTPUT_DIR
    OUTPUT_DIR = path


def ensure_default_build() -> None:
    if (SITE_OUTPUT / "index.html").exists():
        return
    print("site-output/ is missing; running scripts/build.py")
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build.py")], cwd=str(ROOT)
    )
    if proc.returncode != 0 or not (SITE_OUTPUT / "index.html").exists():
        raise CheckError("scripts/build.py failed; cannot run checks.")


def build_dev_site() -> Path:
    parent = Path(tempfile.mkdtemp(prefix="tb-dev-build-", dir=str(ROOT)))
    dest = parent / "site-output"
    print(f"Building chapter 0 (dev) into {dest}")
    proc = subprocess.run(
        [
            sys.executable,
            str(ROOT / "scripts" / "build.py"),
            "--dev",
            "--output",
            str(dest),
        ],
        cwd=str(ROOT),
    )
    if proc.returncode != 0 or not (dest / "index.html").exists():
        raise CheckError(
            "dev build (scripts/build.py --dev) failed; cannot run chapter 0 tests."
        )
    atexit.register(lambda: shutil.rmtree(parent, ignore_errors=True))
    return dest


SEARCH_TYPES = set("SDTEFNM")
PAGE_FILE_RE = re.compile(r"^\d\d-\d\d-\d\d-.*\.html$")


def check_search_index(site: Path, *, preview: bool, label: str) -> list[str]:
    """search-index.json: well formed, every URL and #anchor resolves, and (live build) no drafts."""
    problems: list[str] = []
    path = site / "search-index.json"
    if not path.is_file():
        return [f"{label}: search-index.json is missing"]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        records = data["r"]
    except Exception as exc:  # noqa: BLE001
        return [f"{label}: search-index.json is not valid ({exc})"]
    if data.get("v") != 1 or data.get("n") != len(records):
        problems.append(f"{label}: search-index.json header does not match its records")
    ids_cache: dict[str, set[str]] = {}

    def page_ids(rel: str) -> set[str] | None:
        if rel not in ids_cache:
            f = site / rel
            ids_cache[rel] = set(re.findall(r'\bid="([^"]+)"', f.read_text(encoding="utf-8"))) if f.is_file() else None
        return ids_cache[rel]

    page_urls: set[str] = set()
    for i, r in enumerate(records):
        where = f"{label}: search record {i} ({r.get('t', '?')!r})"
        if not all(isinstance(r.get(k), str) and r.get(k) for k in ("t", "u", "y")) or not isinstance(r.get("x", ""), str):
            problems.append(f"{where} is missing a title, url, or type")
            continue
        if r["y"] not in SEARCH_TYPES:
            problems.append(f"{where} has unknown type {r['y']!r}")
        e = r.get("e", [])
        if not isinstance(e, list) or len(e) > 2 or not all(isinstance(x, str) and x for x in e):
            problems.append(f"{where} has a bad equation list")
        rel, _, frag = r["u"].partition("#")
        ids = page_ids(rel)
        if ids is None:
            problems.append(f"{where} points at {rel}, which is not in the site")
            continue
        if frag and frag not in ids:
            problems.append(f"{where} points at #{frag}, which is not in {rel}")
        if not frag:
            page_urls.add(rel)
        if not preview and r.get("d"):
            problems.append(f"{where} is a draft record in a live build")
    if preview:
        missing = [f.name for f in site.iterdir() if PAGE_FILE_RE.match(f.name) and f.name not in page_urls]
        if missing:
            problems.append(f"{label}: {len(missing)} subsection page(s) have no search record, e.g. {missing[0]}")
    return problems


def check_live_search_index() -> list[str]:
    """Build the live (non-preview) site twice into temp dirs and check the index holds only published pages.

    1. the real book.yaml: no record may point at a draft page (today that means an empty index);
    2. a copy with section 1.1 published: only section 1.1 pages appear, none from draft sections.
    """
    import contextlib
    import io

    import yaml

    import build as build_mod

    problems: list[str] = []
    book = build_mod.load_book()
    all_pages, _, _ = build_mod.load_pages(book, dev=False, drafts=True)
    live_pages, _, _ = build_mod.load_pages(book, dev=False, drafts=False)
    live_hrefs = {p["href"] for p in live_pages}
    draft_hrefs = {p["href"] for p in all_pages} - live_hrefs

    def build_live(book_file: Path, out: Path) -> bool:
        saved = build_mod.BOOK_FILE
        build_mod.BOOK_FILE = book_file
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
                rc = build_mod.main(["--output", str(out)])
        finally:
            build_mod.BOOK_FILE = saved
        if rc != 0:
            problems.append("live search check: the live build failed:\n" + buf.getvalue()[-400:])
        return rc == 0

    tmp = Path(tempfile.mkdtemp(prefix="tb-live-search-"))
    try:
        site = tmp / "real" / "site"
        if build_live(BOOK_PATH, site):
            problems.extend(check_search_index(site, preview=False, label="live build"))
            data = json.loads((site / "search-index.json").read_text(encoding="utf-8"))
            for r in data["r"]:
                rel = r["u"].partition("#")[0]
                if rel in draft_hrefs:
                    problems.append(f"live build: search record {r['t']!r} points at draft page {rel}")
            if live_hrefs and not any(r["u"].partition("#")[0] in live_hrefs for r in data["r"]):
                problems.append("live build: published pages exist but none is in the search index")

        # Synthetic: publish only chapter 1, section 1 and confirm nothing else leaks in.
        raw = yaml.safe_load(BOOK_PATH.read_text(encoding="utf-8"))
        target = None
        for ch in raw.get("toc") or []:
            for sec in ch.get("sections") or []:
                if ch.get("chapter") == 1 and sec.get("section") == 1:
                    sec.pop("draft", None)
                    target = sec
        if target is None:
            problems.append("live search check: could not find section 1.1 in book.yaml for the publish test")
        else:
            fake = tmp / "book-one-published.yaml"
            fake.write_text(yaml.safe_dump(raw, allow_unicode=True, sort_keys=False), encoding="utf-8")
            site2 = tmp / "one" / "site"
            if build_live(fake, site2):
                problems.extend(check_search_index(site2, preview=False, label="live build (1.1 published)"))
                data2 = json.loads((site2 / "search-index.json").read_text(encoding="utf-8"))
                pages2 = {r["u"].partition("#")[0] for r in data2["r"] if not r["u"].startswith("glossary.html")}
                if not pages2:
                    problems.append("live build (1.1 published): section 1.1 is published but not indexed")
                stray = sorted(u for u in pages2 if not u.startswith("01-01-"))
                if stray:
                    problems.append(f"live build (1.1 published): index has pages outside section 1.1, e.g. {stray[0]}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return problems



def run_static_checks(pages: dict[str, dict], *, include_source_links: bool = False) -> list[str]:
    problems: list[str] = []
    problems.extend(check_math(pages))
    problems.extend(check_links(pages))
    problems.extend(check_no_inline_styles(pages))
    problems.extend(check_math_ref_spacing(pages))
    if include_source_links:
        problems.extend(check_katex_css_sources())
    else:
        # Built pages in the current OUTPUT_DIR only (skip template/harness here).
        if OUTPUT_DIR.is_dir():
            for path in sorted(OUTPUT_DIR.glob("*.html")):
                problems.extend(
                    check_katex_css_linked(
                        path.read_text(encoding="utf-8"),
                        path.relative_to(OUTPUT_DIR).as_posix(),
                    )
                )
    return problems


# ---------------------------------------------------------------------------
# --quick mode helpers.  `python scripts/check.py` (== --full) is unchanged.
# ---------------------------------------------------------------------------

# Anything here can change how EVERY figure behaves, so a change to it escalates quick mode
# to the full figure battery (controls-demo, lifecycle, figlib/WebGL, latex page, features, ch13).
FIGURE_SHARED_PREFIXES = (
    "figlib/", "assets/controls/", "assets/tb-controls.js", "assets/controls.css",
    "harness/", "scripts/check_figures.py", "assets/textbook.js", "templates/",
)


def changed_files(base_ref: str) -> list[str] | None:
    """Files that differ from base_ref (committed, uncommitted and untracked). None if unknown."""
    override = os.environ.get("TB_CHANGED")  # space-separated paths, for testing
    if override is not None:
        return override.split()
    try:
        def run(*args: str) -> list[str]:
            out = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout
            return [x for x in out.splitlines() if x]
        return sorted(set(run("diff", "--name-only", base_ref)) | set(run("ls-files", "--others", "--exclude-standard")))
    except Exception:  # noqa: BLE001 - no git / unknown ref: caller treats as "unknown"
        return None


def figure_scope(base_ref: str) -> tuple[str, set[str], list[str]]:
    """('none'|'pages'|'all', page file names to run the full figure tests on, reasons)."""
    files = changed_files(base_ref)
    if files is None:
        return "all", set(), [f"could not diff against {base_ref}; running every figure test"]
    pages: set[str] = set()
    reasons: list[str] = []
    for f in files:
        if any(f.startswith(pre) for pre in FIGURE_SHARED_PREFIXES):
            reasons.append(f"shared figure code changed: {f}")
            return "all", set(), reasons
    for f in files:
        path = Path(f)
        if f.startswith("figures/interactive/") and path.suffix == ".js":
            hits = [t for t in (ROOT / "content").rglob("*.tex") if "{" + path.stem + "}" in t.read_text(encoding="utf-8")]
            if not hits:
                reasons.append(f"{f}: no page uses it yet")
            for t in hits:
                pages.add(t.stem + ".html"); reasons.append(f"{f} -> {t.stem}.html")
        elif f.startswith("content/") and path.suffix == ".tex" and (ROOT / f).is_file():
            if "\\interactivefigure" in (ROOT / f).read_text(encoding="utf-8"):
                pages.add(path.stem + ".html"); reasons.append(f"{f} has interactive figures")
    return ("pages" if pages else "none"), pages, reasons


def smoke_figures(page, rel: str) -> list[str]:
    """Quick-mode figure test: walk the figures one at a time; each must mount (state live) and
    paint a non-blank SVG/canvas of real size. No control clicking, no screenshots."""
    n = page.locator("[data-tb-figure]").count()
    problems: list[str] = []
    for i in range(n):
        host = page.locator("[data-tb-figure]").nth(i)
        if host.evaluate("el => !!el.closest('[hidden]')"):
            continue  # inside a collapsed solution; the Show/Hide toggle test mounts it
        host.evaluate("el => el.scrollIntoView({block: 'center'})")
        problems.extend(f"{rel}: {m}" for m in wait_figures_rendered(page, timeout_ms=20000, near_only=True))
    return sorted(set(problems))


def run_check_figures(site_dir: Path) -> list[str]:
    """Run the figures hook against a site that includes the chapter 0 test page."""
    hook = ROOT / "scripts" / "check_figures.py"
    if not hook.is_file():
        return []
    print(f"Running scripts/check_figures.py against {site_dir}")
    name = "tb_check_figures_hook"
    spec = importlib.util.spec_from_file_location(name, hook)
    if spec is None or spec.loader is None:
        return [f"could not load {hook}"]
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    mod.OUTPUT_DIR = Path(site_dir)
    try:
        code = mod.main()
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 1
    except Exception as exc:
        return [f"scripts/check_figures.py failed: {exc}"]
    if code:
        return [f"scripts/check_figures.py failed (exit {code})"]
    return []

def run_check_questions(site_dir: Path) -> list[str]:
    """Run the Quick Check hook against a site that includes chapter 0 and 13.1 pages."""
    hook = ROOT / "scripts" / "check_questions.py"
    if not hook.is_file():
        return []
    print(f"Running scripts/check_questions.py against {site_dir}")
    name = "tb_check_questions_hook"
    spec = importlib.util.spec_from_file_location(name, hook)
    if spec is None or spec.loader is None:
        return [f"could not load {hook}"]
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    mod.OUTPUT_DIR = Path(site_dir)
    try:
        code = mod.main()
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 1
    except Exception as exc:
        return [f"scripts/check_questions.py failed: {exc}"]
    if code:
        return [f"scripts/check_questions.py failed (exit {code})"]
    return []


def run_quick_hooks(args: argparse.Namespace, student_site: Path) -> list[str]:
    """--quick: figure tests only where figure sources changed; Quick Checks on the built pages only."""
    problems: list[str] = []
    scope, fig_pages, reasons = figure_scope(args.base_ref)
    if args.figures == "full":
        scope, fig_pages, reasons = "all", set(), ["--figures full"]
    elif args.figures == "smoke":
        scope, fig_pages, reasons = "none", set(), ["--figures smoke"]
    print(f"quick: figure tests = {scope}" + (f" {sorted(fig_pages)}" if fig_pages else ""))
    for r in reasons:
        print(f"  quick: {r}")
    saved = {k: os.environ.get(k) for k in ("TB_FIG_SCOPE", "TB_CH13_PAGES", "TB_QUESTIONS_SCOPE")}
    try:
        if scope == "all":
            with T.span("build: chapter-0 dev site (needed by the full figure battery)"):
                dev_site = build_dev_site()
            with T.span("HOOK: check_figures.py (FULL battery: shared figure code changed)"):
                problems.extend(run_check_figures(dev_site))
        elif scope == "pages":
            os.environ["TB_FIG_SCOPE"] = "ch13"
            os.environ["TB_CH13_PAGES"] = ",".join(sorted(fig_pages))
            with T.span("HOOK: check_figures.py (changed figure pages only)"):
                problems.extend(run_check_figures(student_site))
        os.environ["TB_QUESTIONS_SCOPE"] = "site"
        with T.span("HOOK: check_questions.py (Quick Checks on built pages)"):
            problems.extend(run_check_questions(student_site))
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
    return problems


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(
        description="Site checks. Default (--full) is the complete gate for releases; --quick is for small changes.",
    )
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--full", action="store_true", help="everything (default): dev build, all figure tests, screenshots")
    mode.add_argument("--quick", action="store_true", help=(
        "small-change check: build, links/404s, KaTeX/math, console errors, box toggles, sidebar, tap targets, "
        "Quick Checks, and a light figure smoke test (full figure tests only where figure sources changed)"))
    ap.add_argument("--screenshots", action="store_true", help="--quick only: also write full-page screenshots")
    ap.add_argument("--base-ref", default="origin/main", help="--quick only: git ref that decides which figure sources changed")
    ap.add_argument("--figures", choices=("auto", "smoke", "full"), default="auto", help=(
        "--quick only: auto = full figure tests only where figure sources changed vs --base-ref (default); "
        "smoke = never; full = always"))
    return ap.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    quick = args.quick
    if quick:
        print("check.py --quick: small-change mode (use plain `python scripts/check.py` for the full release gate)")
    try:
        with T.span("build: default student site (only if site-output is missing)"):
            ensure_default_build()
        if quick:
            dev_site = None  # chapter-0 dev build skipped in quick mode
        else:
            with T.span("build: chapter-0 dev site (scripts/build.py --dev)"):
                dev_site = build_dev_site()
        lock = acquire_lock()
        try:
            student_site = snapshot_site(SITE_OUTPUT)
        finally:
            release_lock(lock)
    except CheckError as exc:
        print(f"Checks failed: {exc}", file=sys.stderr)
        return 1

    problems: list[str] = []

    set_output_dir(student_site)
    pages = load_pages()
    print(f"Checking {len(pages)} HTML page(s) in the default (student) site")
    with T.span("static: chapter-0 hidden + links/math/inline-style/KaTeX (student site)"):
        problems.extend(check_chapter0_hidden(pages))
        problems.extend(run_static_checks(pages, include_source_links=True))
    with T.span("static: search index (student site + live build has no drafts)"):
        is_preview_site = 'name="robots" content="noindex' in (student_site / "index.html").read_text(encoding="utf-8")
        problems.extend(check_search_index(student_site, preview=is_preview_site, label="site-output"))
        problems.extend(check_live_search_index())
    with T.span("static: hard-coded colors + root-absolute URLs"):
        problems.extend(check_hardcoded_colors())
        abs_problems, owned_hits = check_root_absolute_urls()
    if owned_hits:
        print(
            f"  root-absolute scan: {len(owned_hits)} hit(s) in files owned by the controls worker "
            "(expected until they update; not edited here):"
        )
        for item in owned_hits:
            print(f"    - {item}")
    elif not abs_problems:
        print("  root-absolute scan: no /... site URLs in output HTML, CSS, or JS")
    problems.extend(abs_problems)

    ch0_pages: dict[str, dict] = {}
    if not quick:
        set_output_dir(dev_site)
        dev_pages = load_pages()
        # Pages that exist only in the dev build (legacy names like 02-02-01-placeholder-...).
        ch0_pages = {rel: page for rel, page in dev_pages.items() if rel not in pages}
        if not ch0_pages:
            problems.append(
                "dev build produced no chapter 0 pages; cannot run chapter 0 tests."
            )
        else:
            print(
                f"Checking the dev build ({len(dev_pages)} pages, "
                f"{len(ch0_pages)} chapter 0) so ch0 links resolve"
            )
            with T.span("static: links/math (dev build incl. chapter 0)"):
                problems.extend(run_static_checks(dev_pages))

    if quick:
        problems.extend(run_quick_hooks(args, student_site))
    else:
        with T.span("HOOK: check_figures.py (interactive figures)"):
            problems.extend(run_check_figures(dev_site))
        with T.span("HOOK: check_questions.py (Quick Checks)"):
            problems.extend(run_check_questions(dev_site))
        with T.span("harness KaTeX MathML visibility"):
            problems.extend(check_harness_katex_mathml())

    written: set[Path] = set()
    if ch0_pages:
        print("Browser checks: chapter 0 (dev build)")
        set_output_dir(dev_site)
        with T.span("BROWSER SWEEP: chapter-0 pages (dev build)"):
            ch0_problems, ch0_shots = run_browser_checks(ch0_pages, wipe_stale=False)
        problems.extend(ch0_problems)
        written |= ch0_shots

    print("Browser checks: default (student) site")
    set_output_dir(student_site)
    with T.span("BROWSER SWEEP: student 13.1 pages"):
        student_problems, student_shots = run_browser_checks(
            pages, wipe_stale=False, quick=quick, screenshots=(not quick) or args.screenshots
        )
    problems.extend(student_problems)
    written |= student_shots
    if not quick or args.screenshots:  # a quick run without screenshots must not delete the existing ones
        wipe_stale_page_shots(written)

    with T.span("SUBPATH test (/textbook-test/ console + 404s)"):
        problems.extend(run_subpath_test(pages))

    T.report()
    if problems:
        print("Checks failed:", file=sys.stderr)
        for item in problems:
            print(f"  - {item}", file=sys.stderr)
        return 1
    if quick and not args.screenshots:
        print("All quick checks passed. (No screenshots written in quick mode; add --screenshots, or run the full check before a release.)")
    else:
        print(f"All checks passed. Screenshots are in {SHOT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
