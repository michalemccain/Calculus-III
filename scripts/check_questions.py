#!/usr/bin/env python3
"""Check the Quick Check answer engine (assets/tb-questions.js + assets/questions/) in a real browser.

1. Unit tests, run in Chromium against the real ES modules: the safe parser (precedence, implicit
   multiplication, functions, errors, TeX), and the checker of every type (numeric, expression,
   vector, mc) with edge cases; spec normalization; KaTeX macro fallback == content/macros.tex.
2. End to end on harness/questions-demo.html and on every built site-output page that has a
   <section class="checkpoint"> (13.1 pages, LaTeX test page), at desktop (1280x800; the site is desktop only): a correct answer is marked correct, a wrong one wrong,
   unreadable input is flagged, Enter submits, hint opens/closes, reveal shows answer + explanation,
   Try again resets. Every target inside a Quick Check is at least 44x44 CSS px. No console errors.
   Pages are served only under a subpath (/tb-subpath-test/) so root-absolute URLs fail.
   If a built page does not load assets/tb-questions.js yet, the check runs on a temporary overlay
   copy of site-output with the current engine files and the script tag injected (reported as a note).
3. Static: no inline style attributes, no hard-coded colors, no root-absolute URLs in engine files.

Screenshots: screenshots-review/quick-check--<viewport>--correct.png and --wrong.png
Exit code 0 = pass.   Run:  venv/bin/python scripts/check_questions.py
Hook for scripts/check.py:  from check_questions import main as check_questions_main  (returns 0/1)
"""
from __future__ import annotations

import html as htmllib
import json
import os
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_figures import SUBPATH, new_ctx, serve, Run  # noqa: E402  (same owner; shared helpers)
from _timing import T as TM  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "site-output"
SHOT_DIR = ROOT / "screenshots-review"
MIN = 44
# The site is desktop only (Michael, Dec 3, 2026): Quick Checks are tested at 1280x800.
VIEWPORTS_ALL = [
    ("desktop", 1280, 800, False),
]
VIEWPORTS = [v for v in VIEWPORTS_ALL if not os.environ.get("TB_ONLY") or v[0] in os.environ["TB_ONLY"].split(",")]
ENGINE_FILES = ["assets/tb-questions.js", "assets/questions.css"]
ENGINE_DIRS = ["assets/questions"]

# ---------------------------------------------------------------- unit cases
T = ["t"]
PARSE_CASES = [  # (src, vars, env, expected value)
    ("2+3*4", [], {}, 14), ("2^3^2", [], {}, 512), ("-2^2", [], {}, -4), ("(-2)^2", [], {}, 4),
    ("2^-1", [], {}, 0.5), ("sqrt(2)/2", [], {}, 0.7071067811865476), ("2pi", [], {}, 6.283185307179586),
    ("e^2", [], {}, 7.38905609893065), ("ln(e)", [], {}, 1), ("log(1000)", [], {}, 3), ("abs(-3)", [], {}, 3),
    ("2t", T, {"t": 3}, 6), ("3(t+1)", T, {"t": 2}, 9), ("(t+1)(t-1)", T, {"t": 3}, 8),
    ("tsin(t)", T, {"t": 1}, 0.8414709848078965), ("sin t cos t", T, {"t": 1}, 0.4546487134128409),
    ("sin 2t", T, {"t": 1}, 0.9092974268256817), ("sin^2 t + cos^2 t", T, {"t": 0.3}, 1),
    ("1/2t", T, {"t": 4}, 2), ("t^2 t", T, {"t": 2}, 8), ("2 t ^ 2", T, {"t": 3}, 18),
    ("(-8)^(1/3)", [], {}, -2), ("2**3", [], {}, 8), ("\u22123\u00b7t", T, {"t": 2}, -6),
    ("\u03c0", [], {}, 3.141592653589793), ("\u221a(9)", [], {}, 3), ("[2+1]*2", [], {}, 6),
    ("exp(0)+sec(0)+arctan(1)*4", [], {}, 2 + 3.141592653589793), (" 7 ", [], {}, 7), (".5+1.", [], {}, 1.5),
    ("xy", ["x", "y"], {"x": 2, "y": 5}, 10), ("1e-3", [], {}, 2.718281828459045 - 3),  # no scientific notation: 1·e − 3
    ("theta^2", ["theta"], {"theta": 3}, 9),
]
PARSE_ERRORS = [  # (src, vars, regex on message)
    ("", [], "Enter an answer"), ("2+", [], "ends too early"), ("(2", [], "closing parenthesis"),
    ("2)", [], "extra closing"), ("x", T, "don't know the name"), ("2 3", [], "Two numbers"),
    ("sin", [], "needs an input"), ("()", [], "Empty parentheses"), ("1..2", [], "decimal"),
    ("2,3", [], "comma"), ("2$", [], "character"), ("*3", [], "missing before"), ("sqrt()", [], "needs something"),
    ("alert(1)", [], "don't know the name"), ("constructor", [], "don't know the name"),
    ("__proto__", [], "don't know the name"), ]
TEX_CASES = [  # (src, vars, substring that must appear in toTeX)
    ("sqrt(2)/2", [], "\\frac{\\sqrt{2}}{2}"), ("2t", T, "2 t"), ("sin(t)", T, "\\sin t"),
    ("abs(t)", T, "\\left|t\\right|"), ("pi", [], "\\pi"), ("t^2", T, "{t}^{2}"), ("2*3", [], "2 \\cdot 3"),
    ("exp(t)", T, "e^{t}"), ("sin^2 t", T, "\\sin^{2} t"),
]
CHECK_CASES = [  # (type, response, spec, expected: True | False | "error")
    ("numeric", "sqrt(29)", {"answer": "sqrt(29)", "tol": "0.001"}, True),
    ("numeric", "5.385", {"answer": "sqrt(29)", "tol": "0.001"}, True),
    ("numeric", "5.38", {"answer": "sqrt(29)", "tol": "0.001"}, False),
    ("numeric", "43.3", {"answer": "25*sqrt(3)", "tol": "0.01"}, True),
    ("numeric", "25 sqrt(3)", {"answer": "25*sqrt(3)", "tol": "0.01"}, True),
    ("numeric", "43.2", {"answer": "25*sqrt(3)", "tol": "0.01"}, False),
    ("numeric", "0.7071", {"answer": "sqrt(2)/2"}, False),              # default tolerance is strict
    ("numeric", "0.6", {"answer": "0.6", "tol": "1e-6"}, True),            # tol accepts scientific notation
    ("numeric", "0.61", {"answer": "0.6", "tol": "1e-6"}, False),
    ("numeric", "sqrt(1/2)", {"answer": "sqrt(2)/2"}, True),
    ("numeric", "101", {"answer": "100", "reltol": "0.02"}, True),
    ("numeric", "103", {"answer": "100", "reltol": "0.02"}, False),
    ("numeric", "-5", {"answer": "5"}, False),
    ("numeric", "1/0", {"answer": "5"}, "invalid"),
    ("numeric", "5t", {"answer": "5"}, "error"),
    ("numeric", "5+", {"answer": "5"}, "error"),
    ("numeric", "0", {"answer": "0"}, True),
    ("expression", "2t cos(t^2)", {"answer": "2t cos(t^2)", "vars": "t"}, True),
    ("expression", "cos(t^2)*2*t", {"answer": "2t cos(t^2)", "vars": "{t}"}, True),
    ("expression", "2t cos(t)^2", {"answer": "2t cos(t^2)", "vars": "t"}, False),
    ("expression", "1-sin^2 t", {"answer": "cos(t)^2", "vars": "t"}, True),
    ("expression", "(t^2-1)/(t-1)", {"answer": "t+1", "vars": "t"}, True),
    ("expression", "ln(t^2)", {"answer": "2 ln(t)", "vars": "t", "domain": "{0.1, 3}"}, True),
    ("expression", "sqrt(t^2)", {"answer": "t", "vars": "t"}, False),       # differs for t < 0
    ("expression", "sqrt(t^2)", {"answer": "t", "vars": "t", "domain": "0,2"}, True),
    ("expression", "2 ln(t)", {"answer": "ln(t^2)", "vars": "t"}, False),   # undefined where answer is defined
    ("expression", "e^(2t)", {"answer": "exp(t)^2", "vars": "t"}, True),
    ("expression", "x^2", {"answer": "t^2", "vars": "t"}, "error"),
    ("expression", "x y + 1", {"answer": "1 + y*x", "vars": "x,y"}, True),
    ("expression", "x + y", {"answer": "x*y", "vars": "{x, y}"}, False),
    ("expression", "3", {"answer": "t", "vars": "t"}, False),
    ("expression", "t^2+1e-9", {"answer": "t^2", "vars": "t"}, False),    # 1e-9 reads as 1·e − 9
    ("expression", "t^2 + 0.0000001", {"answer": "t^2", "vars": "t"}, True),  # within default 1e-6
    ("expression", "sin(t)", {"answer": "sin(t)"}, True),                  # default variable t
    ("vector", "<-7, 4>", {"answer": "-7, 4", "tol": "0.001"}, True),
    ("vector", "(-7,4)", {"answer": "-7, 4", "tol": "0.001"}, True),
    ("vector", "-7, 4", {"answer": "-7, 4", "tol": "0.001"}, True),
    ("vector", "[-7, 4]", {"answer": "-7, 4"}, True),
    ("vector", "\u27e8\u22127, 4\u27e9", {"answer": "-7, 4"}, True),
    ("vector", "<-7.0004, 4>", {"answer": "-7, 4", "tol": "0.001"}, True),
    ("vector", "<-7, 5>", {"answer": "-7, 4", "tol": "0.001"}, False),
    ("vector", "<7, -4>", {"answer": "-7, 4"}, False),
    ("vector", "<-7, 4, 0>", {"answer": "-7, 4"}, False),
    ("vector", "<3/5, 4/5>", {"answer": "0.6, 0.8", "tol": "0.001"}, True),
    ("vector", "(sqrt(2)/2, sqrt(2)/2)", {"answer": "1/sqrt(2), 1/sqrt(2)"}, True),
    ("vector", "(1)+(2), 3", {"answer": "3, 3"}, True),
    ("vector", "<-7,>", {"answer": "-7, 4"}, "error"),
    ("vector", "<>", {"answer": "-7, 4"}, "error"),
    ("vector", "<a, 4>", {"answer": "-7, 4"}, "error"),
    ("mc", [1], {"choices": [{"text": "a", "correct": False}, {"text": "b", "correct": True}]}, True),
    ("mc", [0], {"choices": [{"text": "a", "correct": False}, {"text": "b", "correct": True}]}, False),
    ("mc", [0, 1], {"choices": [{"text": "a", "correct": False}, {"text": "b", "correct": True}]}, False),
    ("mc", [1, 3], {"multi": True, "choices": [{"correct": False}, {"correct": True}, {"correct": False}, {"correct": True}]}, True),
    ("mc", [3, 1], {"multi": "true", "choices": [{"correct": False}, {"correct": True}, {"correct": False}, {"correct": True}]}, True),
    ("mc", [1], {"multi": True, "choices": [{"correct": False}, {"correct": True}, {"correct": False}, {"correct": True}]}, False),
    ("mc", [0, 1, 3], {"multi": True, "choices": [{"correct": False}, {"correct": True}, {"correct": False}, {"correct": True}]}, False),
]

UNIT_JS = r"""async (cases) => {
  const base = new URL('../assets/questions/', document.baseURI).href;
  const MP = await import(base + 'mathparse.js');
  const core = await import(base + '_core.js');
  const mods = {};
  for (const t of ['numeric', 'expression', 'vector', 'mc']) mods[t] = await import(base + t + '.js');
  const fn = { numeric: mods.numeric.checkNumeric, expression: mods.expression.checkExpression,
               vector: mods.vector.checkVector, mc: mods.mc.checkMC };
  const out = [];
  const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  for (const [src, vars, env, want] of cases.parse) {
    try { const v = MP.evaluate(MP.parse(src, { vars }), env);
      if (!near(v, want)) out.push(`parse ${JSON.stringify(src)} = ${v}, want ${want}`); }
    catch (e) { out.push(`parse ${JSON.stringify(src)} threw ${e.message}`); }
  }
  for (const [src, vars, re] of cases.errors) {
    try { MP.parse(src, { vars }); out.push(`parse ${JSON.stringify(src)} should fail (${re})`); }
    catch (e) {
      if (!(e instanceof MP.MathError)) out.push(`parse ${JSON.stringify(src)} threw non-MathError ${e}`);
      else if (!new RegExp(re).test(e.message)) out.push(`parse ${JSON.stringify(src)} message "${e.message}" !~ /${re}/`);
    }
  }
  for (const [src, vars, sub] of cases.tex) {
    try { const tex = MP.toTeX(MP.parse(src, { vars })); if (!tex.includes(sub)) out.push(`toTeX ${src} = ${tex}, want ${sub}`); }
    catch (e) { out.push(`toTeX ${src} threw ${e.message}`); }
  }
  // the preview TeX for every parse case must render in KaTeX without errors
  const katex = await core.loadKatex();
  for (const [src, vars] of cases.parse) {
    const tex = MP.toTeX(MP.parse(src, { vars }));
    try { katex.renderToString(tex, { throwOnError: true }); } catch (e) { out.push(`KaTeX cannot render toTeX(${src}) = ${tex}: ${e.message}`); }
  }
  for (const [type, resp, raw, want] of cases.check) {
    const spec = core.normalizeSpec({ type, ...raw });
    let got;
    try { const r = fn[type](resp, spec); got = r.invalid ? 'invalid' : !!r.correct;
      if (!r.correct && typeof r.feedback !== 'string') out.push(`${type} ${JSON.stringify(resp)}: wrong answers need feedback text`); }
    catch (e) { got = e instanceof MP.MathError ? 'error' : 'crash:' + e.message; }
    if (got !== want) out.push(`${type} ${JSON.stringify(resp)} vs ${JSON.stringify(raw)}: got ${got}, want ${want}`);
  }
  // spec normalization
  const s = core.normalizeSpec({ type: 'expression', answer: '{t^2}', vars: '{x, y}', domain: '{0, pi}', tol: '0.01', multi: 'true' });
  if (s.answer !== 't^2' || s.vars.join() !== 'x,y' || !near(s.domain[1], Math.PI) || s.tol !== 0.01 || s.multi !== true)
    out.push('normalizeSpec: ' + JSON.stringify(s));
  if (core.normalizeSpec({ choices: [{ text: 'a', correct: true }] }).type !== 'mc') out.push('normalizeSpec: choices imply mc');
  if (core.normalizeSpec({}).domain.join() !== '-2,2') out.push('normalizeSpec: default domain');
  // rich TeX (hint / explanation payloads) renders without KaTeX error spans
  const rich = await core.richTeX('Use  $\\norm{\\vecb v}$  and $\\abs{x} \\in \\R$ --- done.');
  if (/katex-error/.test(rich) || !/katex/.test(rich)) out.push('richTeX failed: ' + rich.slice(0, 200));
  // registry API
  if (typeof window.__TB.registerQuestion !== 'function') out.push('TB.registerQuestion missing');
  try { window.__TB.registerQuestion('bad', {}); out.push('registerQuestion should reject a def without create/check'); } catch {}
  return { problems: out, macros: core.DEFAULT_MACROS, counts: { parse: cases.parse.length, errors: cases.errors.length,
    tex: cases.tex.length, check: cases.check.length } };
}"""


# Collapsed Examples hold their solution (and any figure in it) under [hidden].
# Open them through the real button before testing what is inside.
OPEN_EXAMPLES_JS = """() => {
  const closed = Array.from(document.querySelectorAll('[data-box-toggle][aria-expanded="false"]'));
  closed.forEach((b) => b.click());
  window.scrollTo(0, 0);
  return closed.length;
}"""

def tex_macros() -> dict:
    src = (ROOT / "content" / "macros.tex").read_text(encoding="utf-8")
    out = {}
    for m in re.finditer(r"\\newcommand\{(\\[A-Za-z]+)\}(?:\[(\d)\])?\{((?:[^{}]|\{[^{}]*\})*)\}", src):
        out[m.group(1)] = m.group(3)
    return out


def check_units(browser, base, problems, notes):
    ctx, page, errs = new_ctx(browser, "unit", 1280, 800, False)
    page.goto(f"{base}/harness/questions-demo.html", wait_until="load")
    page.wait_for_function("document.documentElement.dataset.tbQuestions === 'ready'", timeout=15000)
    res = page.evaluate(UNIT_JS, {"parse": PARSE_CASES, "errors": PARSE_ERRORS, "tex": TEX_CASES, "check": CHECK_CASES})
    problems.extend(f"[unit] {p}" for p in res["problems"])
    want = tex_macros()
    for k, v in want.items():
        if res["macros"].get(k) != v:
            problems.append(f"[unit] DEFAULT_MACROS[{k}] = {res['macros'].get(k)!r} but content/macros.tex has {v!r}")
    problems.extend(f"[unit] console error: {e}" for e in errs)
    c = res["counts"]
    notes.append(f"unit: {c['parse']} parse, {c['errors']} parse-error, {c['tex']} TeX, {c['check']} checker cases; "
                 f"{len(want)} macros in sync; {len(res['problems'])} failure(s)")
    ctx.close()


# ---------------------------------------------------------------- e2e
def answers_for(spec: dict):
    """(correct, wrong, unreadable) responses for a checkpoint payload. For mc: lists of choice indexes."""
    t = spec.get("type") or ("mc" if spec.get("choices") else "numeric")
    if t == "mc":
        good = [i for i, c in enumerate(spec["choices"]) if c.get("correct") in (True, "true")]
        bad = [i for i in range(len(spec["choices"])) if i not in good][:1]
        if spec.get("multi") in (True, "true"):
            bad = bad + good[1:]  # one wrong + not all right
        return good, bad, None
    ans = str(spec.get("answer", "")).strip().strip("{}")
    if t == "vector":
        parts = [p.strip() for p in ans.split(",")]
        wrong = ", ".join([f"({parts[0]})+1"] + parts[1:])
        return f"<{ans}>", f"<{wrong}>", "<1,,2>"
    if t == "expression":
        return ans, f"({ans})+1", "2+*"
    return ans, f"({ans})+1", "2+*"


def q_state(page, sel):
    return page.locator(sel).first.get_attribute("data-tb-q-state")


def bring_checkpoint_into_view(page, sel) -> dict:
    """Scroll a Quick Check to the centre of the viewport and remeasure it.

    A just-opened Example can leave the box below the fold, and
    `html { scroll-behavior: smooth }` can leave a test tap short of the
    control if the scroll is still running. This forces an immediate
    window scroll, waits briefly for layout, then re-reads the box and
    what is under the first control's tap point. Does not click.
    """
    page.locator(sel).first.wait_for(state="attached", timeout=5000)
    # First scroll: bypass smooth scrolling, then wait for figures above
    # the box to finish any remaining layout.
    page.evaluate(
        """(sel) => {
          const el = document.querySelector(sel);
          if (!el) return;
          const html = document.documentElement;
          const prev = html.style.scrollBehavior;
          html.style.scrollBehavior = 'auto';
          if (document.body) document.body.style.scrollBehavior = 'auto';
          el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
          const header = document.querySelector('.site-header');
          const topGuard = header ? header.getBoundingClientRect().bottom : 0;
          const vh = window.innerHeight;
          const r = el.getBoundingClientRect();
          if (r.top < topGuard + 8 || r.bottom > vh - 8) {
            window.scrollBy(0, r.top + r.height / 2 - (vh + topGuard) / 2);
          }
          html.style.scrollBehavior = prev;
        }""",
        sel,
    )
    page.wait_for_timeout(150)
    # Remeasure; if layout shifted the box, scroll once more and read again.
    return page.evaluate(
        """(sel) => {
          const el = document.querySelector(sel);
          if (!el) return { ok: false, onScreen: false, coveredBy: 'missing', reason: 'missing' };
          const html = document.documentElement;
          const header = document.querySelector('.site-header');
          const topGuard = header ? header.getBoundingClientRect().bottom : 0;
          const vh = window.innerHeight;
          let r = el.getBoundingClientRect();
          if (r.top < topGuard + 8 || r.bottom > vh - 8) {
            const prev = html.style.scrollBehavior;
            html.style.scrollBehavior = 'auto';
            if (document.body) document.body.style.scrollBehavior = 'auto';
            window.scrollBy(0, r.top + r.height / 2 - (vh + topGuard) / 2);
            r = el.getBoundingClientRect();
            // Direct scrollTop if 'auto' was still smoothed or an ancestor ate the scroll.
            if (r.top < topGuard + 8 || r.bottom > vh - 8) {
              const y = (window.scrollY || html.scrollTop) + r.top + r.height / 2 - (vh + topGuard) / 2;
              html.scrollTop = y;
              if (document.body) document.body.scrollTop = y;
              window.scrollTo(0, y);
              r = el.getBoundingClientRect();
            }
            html.style.scrollBehavior = prev;
          }
          const onScreen = r.bottom > topGuard + 8 && r.top < vh - 8 && r.width > 0 && r.height > 0;
          const input = el.querySelector('.tb-q__input, .tb-q button, .tb-q__choice');
          let coveredBy = null;
          let inputY = null;
          if (input) {
            const ir = input.getBoundingClientRect();
            inputY = ir.top;
            const cx = ir.left + ir.width / 2;
            const cy = ir.top + ir.height / 2;
            const hit = document.elementFromPoint(cx, cy);
            const okHit = !!(hit && (input === hit || input.contains(hit) || hit.contains(input)
              || (input.control && input.control === hit)));
            if (!okHit) {
              coveredBy = hit ? hit.outerHTML.slice(0, 160) : 'none (off-screen or no element)';
            }
          }
          return {
            ok: onScreen && !coveredBy,
            onScreen,
            coveredBy,
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            inputY: inputY == null ? null : Math.round(inputY),
            vh,
            topGuard: Math.round(topGuard),
            scrollY: Math.round(window.scrollY || 0),
          };
        }""",
        sel,
    )




def targets(page, sel):
    return page.evaluate("""([sel, min]) => {
      const out = [];
      for (const el of document.querySelector(sel).querySelectorAll('.tb-q button, .tb-q input.tb-q__input, .tb-q label.tb-q__choice')) {
        if (el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue;
        out.push({ what: (el.textContent || el.className).trim().slice(0, 40), w: r.width, h: r.height, ok: r.width + 0.01 >= min && r.height + 0.01 >= min });
      }
      return out;
    }""", [sel, MIN])


def answer(r: Run, sel, resp, spec):
    page = r.page
    if isinstance(resp, list):
        for inp in page.locator(f"{sel} .tb-q__choice-input").all():
            if inp.is_checked():
                lab = page.locator(f"{sel} label[for='{inp.get_attribute('id')}']")
                r.tap(f"{sel} label[for='{inp.get_attribute('id')}']") if lab.count() else None
        for i in resp:
            r.tap(f"{sel} .tb-q__choice:nth-of-type({i + 1})", 0.85, 0.5)
        return
    r.tap(f"{sel} .tb-q__input")
    page.keyboard.press("Control+A")
    page.keyboard.press("Backspace")
    page.keyboard.type(resp, delay=5)
    r.settle(120)


def check_box(r: Run, sel, spec, label, shots=None):
    page = r.page
    good, bad, unreadable = answers_for(spec)
    is_mc = isinstance(good, list)
    r.expect(page.locator(f"{sel} .checkpoint__soon").count() == 0, f"{label}: 'coming soon' note still present")
    r.expect(page.locator(f"{sel} .tb-q__feedback[aria-live='polite']").count() == 1, f"{label}: no aria-live feedback region")

    reached = bring_checkpoint_into_view(page, sel)
    if not reached.get("ok"):
        # Do not click a covered or off-screen control. A failure here may be a
        # real reachability problem (the box will not scroll into view).
        r.fail(
            f"{label}: Quick Check could not be brought into view or its first "
            f"control is covered after scrolling: {reached}"
        )
        try:
            shot(r, sel, f"quick-check-unreachable--{r.name.replace(' ', '-')}.png")
        except Exception:
            SHOT_DIR.mkdir(exist_ok=True)
            page.screenshot(
                path=str(SHOT_DIR / f"quick-check-unreachable--{r.name.replace(' ', '-')}.png"),
                full_page=True,
            )
        return 0

    # correct
    answer(r, sel, good, spec)
    if not is_mc:
        prev = page.locator(f"{sel} .tb-q__preview").first
        r.expect(prev.get_attribute("data-state") == "ok" and prev.locator(".katex").count() > 0, f"{label}: live KaTeX preview missing for {good!r}")
    r.tap(f"{sel} .tb-q__btn--check")
    r.expect(q_state(page, sel) == "correct", f"{label}: correct answer {good!r} marked {q_state(page, sel)}")
    fb = page.locator(f"{sel} .tb-q__feedback").inner_text()
    r.expect("Correct" in fb, f"{label}: feedback for correct answer is {fb!r}")
    if shots:
        shot(r, sel, shots + "--correct.png")
    r.expect(page.locator(f"{sel} .tb-q__btn--retry").is_visible(), f"{label}: Try again not shown after checking")

    # try again resets
    r.tap(f"{sel} .tb-q__btn--retry")
    r.expect(q_state(page, sel) == "idle", f"{label}: Try again did not reset (state {q_state(page, sel)})")
    if is_mc:
        r.expect(page.locator(f"{sel} .tb-q__choice-input:checked").count() == 0, f"{label}: Try again left choices selected")
    else:
        r.expect(page.locator(f"{sel} .tb-q__input").input_value() == "", f"{label}: Try again left the input filled")
        r.expect(page.evaluate("(s) => document.activeElement === document.querySelector(s + ' .tb-q__input')", sel), f"{label}: Try again did not focus the input")

    # wrong (submitted with Enter on keyboard viewports)
    answer(r, sel, bad, spec)
    if not is_mc and not r.touch:
        page.keyboard.press("Enter"); r.settle(150)
    else:
        r.tap(f"{sel} .tb-q__btn--check")
    r.expect(q_state(page, sel) == "wrong", f"{label}: wrong answer {bad!r} marked {q_state(page, sel)}")
    fb = page.locator(f"{sel} .tb-q__feedback").inner_text()
    r.expect("Not quite" in fb, f"{label}: feedback for wrong answer is {fb!r}")
    if shots:
        shot(r, sel, shots + "--wrong.png")

    # unreadable input
    if unreadable:
        answer(r, sel, unreadable, spec)
        r.tap(f"{sel} .tb-q__btn--check")
        r.expect(q_state(page, sel) == "invalid", f"{label}: unreadable {unreadable!r} marked {q_state(page, sel)}")
        r.expect(page.locator(f"{sel} .tb-q__input[aria-invalid='true']").count() == 1, f"{label}: unreadable input not aria-invalid")

    # empty check
    r.tap(f"{sel} .tb-q__btn--retry")
    r.tap(f"{sel} .tb-q__btn--check")
    r.expect(q_state(page, sel) == "invalid" and "Enter an answer" in page.locator(f"{sel} .tb-q__feedback").inner_text(), f"{label}: empty answer not flagged")

    # hint
    if page.locator(f"{sel} .tb-q__btn--hint").count():
        r.tap(f"{sel} .tb-q__btn--hint")
        page.wait_for_timeout(150)
        hint = page.locator(f"{sel} .tb-q__hint")
        r.expect(hint.is_visible() and len(hint.inner_text().strip()) > 5, f"{label}: hint did not open")
        r.expect(page.locator(f"{sel} .tb-q__btn--hint").get_attribute("aria-expanded") == "true", f"{label}: hint aria-expanded not true")
        r.expect(hint.locator(".katex-error").count() == 0, f"{label}: KaTeX error in hint")
        if not r.touch:  # keyboard toggles it closed again
            r.key(f"{sel} .tb-q__btn--hint", "Enter")
            r.expect(not hint.is_visible(), f"{label}: hint did not close by keyboard")
            r.key(f"{sel} .tb-q__btn--hint", "Space")
            r.expect(hint.is_visible(), f"{label}: hint did not reopen by keyboard")
    elif spec.get("hint"):
        r.fail(f"{label}: payload has a hint but there is no Show hint button")

    # reveal
    r.tap(f"{sel} .tb-q__btn--reveal")
    page.wait_for_timeout(200)
    rev = page.locator(f"{sel} .tb-q__reveal")
    r.expect(q_state(page, sel) == "revealed" and rev.is_visible(), f"{label}: reveal did not show the answer")
    r.expect(rev.locator(".tb-q__answer-value").inner_text().strip() != "", f"{label}: revealed answer is empty")
    if spec.get("explanation"):
        r.expect(rev.locator(".tb-q__explanation").count() == 1 and len(rev.locator(".tb-q__explanation").inner_text().strip()) > 5, f"{label}: explanation not shown on reveal")
    r.expect(rev.locator(".katex-error").count() == 0, f"{label}: KaTeX error in reveal")
    if is_mc:
        r.expect(page.locator(f"{sel} .tb-q__choice--answer").count() == len(good), f"{label}: reveal did not mark the correct choices")

    # targets while everything is open
    for tgt in targets(page, sel):
        r.expect(tgt["ok"], f"{label}: target {tgt['what']!r} is {tgt['w']:.1f}x{tgt['h']:.1f} (< {MIN})")
    n_targets = len(targets(page, sel))

    # reset everything
    r.tap(f"{sel} .tb-q__btn--retry")
    r.expect(q_state(page, sel) == "idle" and not rev.is_visible() and not page.locator(f"{sel} .tb-q__hint").is_visible()
             and page.locator(f"{sel} .tb-q__feedback").inner_text().strip() == "", f"{label}: Try again after reveal did not reset hint/reveal/feedback")
    r.expect(not page.locator(f"{sel} .tb-q__btn--reveal").is_disabled(), f"{label}: Reveal stays disabled after reset")
    return n_targets


def shot(r: Run, sel, name):
    page = r.page
    page.add_style_tag(content=".site-header{position:static !important}")
    loc = page.locator(sel).first
    loc.evaluate("e => e.scrollIntoView({ behavior: 'instant', block: 'center' })")
    page.wait_for_timeout(150)
    SHOT_DIR.mkdir(exist_ok=True)
    loc.screenshot(path=str(SHOT_DIR / name))
    r.shots.append(str((SHOT_DIR / name).relative_to(ROOT)))


def page_boxes(page):
    return page.evaluate("""() => [...document.querySelectorAll('section.checkpoint[data-checkpoint], [data-tb-question]')]
      .map(b => ({ id: b.id, spec: JSON.parse(b.dataset.checkpoint || b.dataset.tbQuestion), state: b.dataset.tbQ }))""")


def run_page(browser, base, rel, vp, problems, shots_for=None):
    name, w, hgt, touch = vp
    ctx, page, errs = new_ctx(browser, name, w, hgt, touch)
    r = Run(page, f"{name} {rel}", touch, problems)
    r.shots = []
    page.goto(f"{base}/{rel}", wait_until="load")
    try:
        page.wait_for_function("document.documentElement.dataset.tbQuestions === 'ready'", timeout=15000)
    except Exception:
        r.fail("engine never reported ready (is assets/tb-questions.js loaded?)")
        ctx.close()
        return 0, []
    page.evaluate("() => { try { localStorage.clear(); } catch {} }")
    if page.evaluate(OPEN_EXAMPLES_JS):
        # A figure inside a solution mounts when it opens and changes the page
        # height; let it settle so the Quick Checks below do not move mid-test.
        try:
            page.wait_for_function(
                "() => Array.from(document.querySelectorAll('[data-tb-figure]')).every((f) => f.dataset.tbState === 'live')",
                timeout=8000,
            )
        except Exception:
            pass
        page.wait_for_timeout(500)
    boxes = page_boxes(page)
    total = 0
    for b in boxes:
        sel = f"[id='{b['id']}']"
        r.expect(b["state"] == "ready", f"box {b['id']} not hydrated (state {b['state']})")
        if b["state"] != "ready":
            continue
        want_shot = shots_for and b["id"] == shots_for[0]
        total += check_box(r, sel, b["spec"], b["id"], shots=(shots_for[1] if want_shot else None))
    r.expect(page.evaluate("() => !document.querySelector('.checkpoint__soon')"), "a 'coming soon' note is left on the page")
    for e in errs:
        r.fail(f"console error: {e}")
    ctx.close()
    return len(boxes), r.shots, total


def overlay_site() -> tuple[Path, list[str]]:
    """Temporary copy of site-output with the current engine files; inject the script tag where missing."""
    tmp = Path(tempfile.mkdtemp(prefix="tbq-site-"))
    dst = tmp / "site"
    shutil.copytree(OUTPUT_DIR, dst)
    for f in ENGINE_FILES + ["assets/theme.css"]:  # theme.css carries the --q-* tokens
        shutil.copy2(ROOT / f, dst / f)
    for d in ENGINE_DIRS:
        shutil.rmtree(dst / d, ignore_errors=True)
        shutil.copytree(ROOT / d, dst / d)
    injected = []
    for p in dst.glob("*.html"):
        s = p.read_text(encoding="utf-8")
        if 'class="checkpoint"' in s and "tb-questions.js" not in s:
            s = s.replace("</head>", '<script type="module" src="assets/tb-questions.js"></script>\n</head>', 1)
            p.write_text(s, encoding="utf-8")
            injected.append(p.name)
    return tmp, injected


# ---------------------------------------------------------------- static
COLOR_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(")


def check_static(problems):
    files = [ROOT / f for f in ENGINE_FILES] + [p for d in ENGINE_DIRS for p in (ROOT / d).glob("*.js")]
    files += [ROOT / "harness" / "questions-demo.html"]
    for p in files:
        s = p.read_text(encoding="utf-8")
        rel = p.relative_to(ROOT)
        code = re.sub(r"/\*.*?\*/", "", s, flags=re.S)
        if p.suffix in (".css", ".js"):
            for m in COLOR_RE.finditer(code):
                problems.append(f"[static] {rel}: hard-coded color {m.group(0)!r}")
        if re.search(r"\sstyle\s*=", code) or re.search(r"setAttribute\(\s*['\"]style", code):
            problems.append(f"[static] {rel}: inline style attribute")
        if re.search(r"\beval\s*\(|new\s+Function\b|\bFunction\s*\(", code):
            problems.append(f"[static] {rel}: eval / new Function")
        for m in re.finditer(r"""(?:href|src|import|url|fetch|URL)\s*\(?\s*['"`](/[^/'"`][^'"`]*)""", code):
            problems.append(f"[static] {rel}: root-absolute URL {m.group(1)!r}")


# ---------------------------------------------------------------- main
def main() -> int:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("check_questions: playwright is not installed (venv/bin/pip install playwright)", file=sys.stderr)
        return 1
    problems: list[str] = []
    notes: list[str] = []
    check_static(problems)
    shots: list[str] = []
    built = sorted(p.name for p in OUTPUT_DIR.glob("*.html") if 'class="checkpoint"' in p.read_text(encoding="utf-8")) if OUTPUT_DIR.is_dir() else []
    shot_page = next((n for n in built if n.startswith("13-01-04")), None)

    srv, port = serve(ROOT)
    base = f"http://127.0.0.1:{port}{SUBPATH}"
    tmp = None
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            # TB_QUESTIONS_SCOPE=site (set by `check.py --quick`): only the built pages' Quick
            # Checks. The engine unit tests and the harness (all four question types) are skipped.
            site_only = os.environ.get("TB_QUESTIONS_SCOPE") == "site"
            if not site_only:
                with TM.span("questions: unit tests (parser + checkers)"):
                    check_units(browser, base, problems, notes)
            for vp in ([] if site_only else VIEWPORTS):
                shot_spec = None if shot_page else ("q-vector", f"quick-check--{vp[0]}")
                with TM.span("questions: harness questions-demo (all 4 types)"):
                    n, s, t = run_page(browser, base, "harness/questions-demo.html", vp, problems, shot_spec)
                shots += s
                print(f"  {vp[0]:<17} harness: {n} Quick Checks, {t} targets checked", flush=True)
            if built:
                tmp, injected = overlay_site()
                if injected:
                    notes.append(f"{len(injected)} built page(s) do not load assets/tb-questions.js yet; checked on an overlay copy with the script tag injected")
                srv2, port2 = serve(tmp / "site")
                base2 = f"http://127.0.0.1:{port2}{SUBPATH}"
                try:
                    for vp in VIEWPORTS:
                        nb = nt = 0
                        for rel in built:
                            sid = None
                            if rel == shot_page:
                                sid = (page_first_id(tmp / "site" / rel), f"quick-check--{vp[0]}")
                            with TM.span(f"questions: site page {rel}"):
                                n, s, t = run_page(browser, base2, rel, vp, problems, sid)
                            shots += s; nb += n; nt += t
                        print(f"  {vp[0]:<17} site-output: {len(built)} pages, {nb} Quick Checks, {nt} targets checked", flush=True)
                finally:
                    srv2.shutdown()
            else:
                notes.append("no built pages with checkpoints in site-output; harness only")
        finally:
            browser.close()
            srv.shutdown()
            if tmp:
                shutil.rmtree(tmp, ignore_errors=True)

    for n in notes:
        print(f"  note: {n}")
    for s in sorted(set(shots)):
        print(f"  screenshot: {s}")
    if problems:
        print(f"check_questions: {len(problems)} problem(s)", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print("check_questions: OK")
    return 0


def page_first_id(path: Path):
    m = re.search(r'<section class="checkpoint" id="([^"]+)"', path.read_text(encoding="utf-8"))
    return htmllib.unescape(m.group(1)) if m else None


if __name__ == "__main__":
    sys.exit(main())
