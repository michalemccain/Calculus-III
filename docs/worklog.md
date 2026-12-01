# Worklog — Interactive Textbook (local only)

There is no git repository in this tree (and one is not being created). Progress is recorded here in small steps instead of commits. Nothing is published, pushed, or deployed.

Times are America/Los_Angeles (Pacific).

## 2026-11-30 23:57 — stock take after interruption

check.py run `check-py-5` is in flight (`/tmp/check-py-5.log`), snapshotting the student site after the prose-measure cap and the iPad `<details>` tap fix. It does not yet include the fig-0-0-1 `--fig-dash` change, which is being made now.

### Item status at this moment

| Item | Status |
|---|---|
| `\term` overlap (inline trigger, no 44px hit box) | Done earlier, still in `assets/textbook.css` |
| Figures load before screenshots (`live` + painted surface, expand viewport) | Done earlier, in `scripts/check.py` |
| Chapter 0 is dev-only (`--dev` / `TB_DEV`; Pages workflow default-excludes it) | Done earlier, in `scripts/build.py` |
| Punctuation spacing after math/refs | Done earlier, in `scripts/latex_pipeline.py` |
| iPad tap timeouts — root cause | Done: inflated term hit boxes were one cause; Playwright iPad `locator.tap()` can return success without toggling `<details>` (touch hits the summary, no click is synthesized). `activate_summary()` in `check.py` taps, then `click()` if the open state did not change. Verified on 13-01-01 at ipad-mini-portrait, ipad-pro-13-landscape/portrait, and ipad-10-portrait. |
| Build lock + atomic swap | Done earlier, `scripts/site_lock.py` |
| KaTeX CSS in `templates/page.html` and every `harness/*.html`, once, before `textbook.css`; visible `.katex-mathml` check | Done earlier, in templates, harness, and `check.py` |
| Quick Check wiring (copy_assets, page script/CSS, hint/explanation templates, `#tb-tex-macros`, `run_check_questions`, coming-soon removed at runtime) | Done earlier |
| Desktop wide figures, controls on the left (`--figure-wide-max: 62rem`, `.tb-figure--interactive` breakout in `textbook.css`, figure-width `LEFT_MIN` / `.tb-frame--controls-left` in `_core.js`); iPad portrait and phone unchanged; prose stays on `--measure` | Done; prose cap added so definitions/paragraphs stay 42rem while figures use the main column (~939px at 1280 desktop), never under the sidebar |
| Touch-mode: corner pill only in scroll mode; Interact hidden; single Done in the same corner; readouts wrap and stay clear; `tapToInteract:false` uses a toolbar row; `check_overlay_clearance` at phone/iPad | Done in `_core.js`, `controls.css`, and `check_figures.py`. Full hook was green (256 targets) including the new assertion. Interact is `hidden` in scroll+pill mode; the visible, focusable **pill button** is the keyboard/AT entry. |
| `fig-0-0-1.js` reads `--fig-dash` as multiples of the line width | **In progress** — was still hard-coded `'6 4'` |
| Full `check.py` exit 0 | Outstanding (check-py-4 exited 1 on two 13-01-01 close-on-tap flakes; fix is in; check-py-5 running) |
| 27 official 13.1 shots (desktop, iPad 10 portrait, phone) | Outstanding retake after the measure-cap rebuild (check-py-5 will rewrite them if it finishes cleanly) |
| Desktop crops of fig-13-1-1 and fig-13-1-4, controls on the left | Present under `screenshots-review/ch13/`; will be refreshed by check_figures |
| Quick Check wrong/correct shots at desktop, iPad 10 portrait, phone | Present; will be refreshed by check_questions |
| iPhone crop of a figure: pill and readout do not overlap | **Not taken yet** (needs a scroll-mode phone crop; existing ch13 phone shots were taken in interact mode and show Done) |

## 2026-11-30 23:57 — fig-0-0-1 dash token

`figures/interactive/ch0/fig-0-0-1.js`: the guide line no longer uses a hard-coded `stroke-dasharray: '6 4'`. It reads `ctx.theme.style.dash` (from `--fig-dash`, default `3 2`) and multiplies each value by `T.sizes.line`.


## 2026-12-01 00:22 — check-py-5 exited 0

`./venv/bin/python scripts/check.py` → exit 0. Log: `/tmp/check-py-5.log`.

- check_figures: OK (256 control tap targets; harness 7 viewports + LaTeX test 3 viewports)
- check_questions: OK
- Student iPad tap targets: 1948 measured, 0 below 44×44 CSS px
- Chapter 0 iPad tap targets: 585 measured, 0 below 44×44
- No close-on-tap failures (the `activate_summary` click fallback held)

This run used the measure-capped desktop layout and the touch-mode / left-controls work, but its dev snapshot was taken just before the fig-0-0-1 `--fig-dash` edit. Rebuilt the student site so `site-output/figures/interactive/ch0/fig-0-0-1.js` now uses `dashArr`. Starting a final full `check.py` so the green run includes that change. 13.1 screenshots will be retaken by that run.


## 2026-12-01 01:00 — check-py-6 exited 0; remaining crops done

`./venv/bin/python scripts/check.py` → exit 0. Log: `/tmp/check-py-6.log`. This is the official green run that includes the fig-0-0-1 `--fig-dash` change.

- check_figures: OK (256 control tap targets; harness 7 viewports + LaTeX test 3 viewports)
- check_questions: OK
- Chapter 0 iPad tap targets: 585 measured, 0 below 44×44 CSS px
- Student iPad tap targets: 1948 measured, 0 below 44×44 CSS px
- All checks passed. Screenshots are in `/workspace/textbook-site/screenshots-review`

Desktop figure crops (from this run's check_figures, 00:33 Pacific): controls sit to the LEFT of the plot on both `ch13/fig-13-1-1--desktop.png` and `ch13/fig-13-1-4--desktop.png`.

iPhone scroll-mode crop taken after the run, 390×844 with touch, figure still in scroll mode (pill visible, Interact hidden, not interacting). Pill is at the bottom-right; the `.fl-readout` is at the top of the plot; boxes do not overlap.

- `/workspace/textbook-site/screenshots-review/ch13/fig-13-1-4--phone-scroll-mode.png`

The 27 official 13.1 page shots (desktop, iPad 10 portrait, phone) and the six Quick Check wrong/correct shots were retaken by this check.py run.


## 2026-12-01 01:08 — first publish of Section 13.1

Michael approved creating the public repo `michalemccain/Calculus-III` and
publishing the first 13.1 site (widget answer, 1:03 AM Pacific). Before the
first commit:

- Strengthened `.gitignore` (venvs, build output, screenshots, logs, lock
  files, secrets). Chapter 0 source stays in the repo; the default build
  and the Pages workflow still omit it.
- Replaced "local preview / not published" copy in `book.yaml`,
  `templates/page.html`, and `README.md` so the live pages do not say the
  site is unpublished.
- Updated `docs/hosting.md` with the live URL and the rule that future
  deploys need Michael's OK each time.
