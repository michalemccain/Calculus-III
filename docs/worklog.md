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


The first publish completed on December 1, 2026 at 1:41 AM Pacific:

- Repo: https://github.com/michalemccain/Calculus-III (public)
- Live URL: https://michalemccain.github.io/Calculus-III/
- Actions run 46613959994: build and check passed in 28m10s; deploy was approved
  for this first publish and finished in 12s.
- Verified live: index, glossary, and all nine 13.1 pages return 200; chapter 0
  and the other dev-only placeholder pages return 404 and are absent from the
  nav; CSS, JS, KaTeX, and figure modules under /Calculus-III/ return 200 with
  no 404s or console errors. Figures on 13.1.1 and 13.1.4 render on desktop
  (and 13.1.1 on phone) after being scrolled into view.
- Screenshots (local only, gitignored): `screenshots-review/live-13-1--desktop.png`,
  `live-13-1--phone.png`, plus full-page and 13.1.4 extras.
- Future deploys still need Michael's OK each time. This worklog note was not
  pushed, so it would not trigger a second deploy.

## 2026-12-01 02:25 — rounded corners on Definition and Theorem boxes

Uncommitted local change only. Not committed, pushed, or deployed.

`assets/theme.css`:

- New token `--box-radius-formal: 8px` in the Environment boxes section (existing radii are 0, 3px, and 5px; 8px is a modest step up so the larger formal boxes read as slightly rounded without looking casual).
- Variant override on `.definition, .theorem` sets `--box-border-radius: var(--box-radius-formal)`. The shared rule in `textbook.css` already applies `border-radius: var(--box-border-radius)` to definition, theorem, procedure, summary, and important, so Procedure stays square. Example, Quick Check, and Note are unchanged.
- No `overflow: hidden` (Definition 13.1.2 contains term tooltips; clipping would hide them and focus rings). These boxes have no header band or left accent border.

Default rebuild: `./venv/bin/python scripts/build.py` (site lock, no `--dev`) → 9 subsection pages plus index in `site-output`.

`./venv/bin/python scripts/check.py` → exit 0. Log: `/tmp/check-py-7.log`.

- check_figures: OK (256 control tap targets)
- check_questions: OK
- Chapter 0 iPad tap targets: 585 measured, 0 below 44×44 CSS px
- Student iPad tap targets: 1948 measured, 0 below 44×44 CSS px
- Computed `border-radius` on the built student site: Definition and Theorem 8px; Procedure, Example, and Note 0px

Screenshots (gitignored), cropped to the box, 2×:

- `/workspace/textbook-site/screenshots-review/rounded-boxes/definition-13-1-2--desktop.png`
- `/workspace/textbook-site/screenshots-review/rounded-boxes/definition-13-1-2--ipad-10-portrait.png`
- `/workspace/textbook-site/screenshots-review/rounded-boxes/definition-13-1-2--phone.png`
- `/workspace/textbook-site/screenshots-review/rounded-boxes/theorem-13-1-1--desktop.png`
- `/workspace/textbook-site/screenshots-review/rounded-boxes/theorem-13-1-1--ipad-10-portrait.png`
- `/workspace/textbook-site/screenshots-review/rounded-boxes/theorem-13-1-1--phone.png`

Definition 13.1.2 is on `13-01-01-basic-vector-operations.html` (`#def:131-equal`). Theorem shots are Theorem 13.1.1, “Components of the vector between two points,” on `13-01-04-vector-components.html` (`#thm:131-components-pq`). 13.1 already has theorems, so the chapter-0 test page was not used.

Section 13.1 also has Theorem 13.1.2 (13-01-06), 13.1.3 (13-01-07), and 13.1.4 (13-01-08).

## 2026-12-01 03:09 — equation-number stack on narrow screens; both changes ready to publish

Michael approved both of these at 2:32 AM Pacific (Manager question card): rounded corners on Definition and Theorem boxes, and the narrow-screen equation-number fix. This entry records the equation-number work; the 2:25 AM entry records the radius tokens. Neither change had been committed yet. Unrelated local work (`content/glossary.yaml`, `content/ch13/13.2/`, figlib and 13.2 figure files) is left uncommitted.

`assets/theme.css` tokens:

- `--eq-tag-stack-max: 640px` — same mid-width breakpoint already used by the pager. iPad 10 portrait (820px) and desktop stay above it.
- `--eq-tag-gap: var(--space-2)` — space between the display math and a stacked tag.

`assets/textbook.css`, shared display-equation rule (no per-page edits, no inline styles):

- `@media (max-width: 640px)` — custom properties cannot be used in `@media`, so the query repeats the token value.
- Selector `.katex-display > .katex > .katex-html > .tag` matches KaTeX's own tag rule in specificity and wins because `textbook.css` loads after `katex.min.css`.
- On that breakpoint the tag is `position: static`, `width: fit-content`, `margin-left: auto`, so it sits on its own line below the equation, right-aligned, without a full-width background. Desktop is unchanged (tag stays `position: absolute; right: 0`).

13.1 has three numbered display equations: 13.1.1 (`13-01-04-vector-components.html`, Theorem 13.1.1), 13.1.2 (`13-01-05-magnitude.html`), and 13.1.3 (`13-01-07-unit-vectors.html`). Measured after the rebuild:

- Phone (390px): all three tags sit below the math, no overlap.
- iPad 10 portrait and desktop: all three keep the side tag, no overlap.

Default rebuild: `./venv/bin/python scripts/build.py` (site lock, no `--dev`).

`./venv/bin/python scripts/check.py` → exit 0. Log: `/tmp/check-py-8.log`.

- check_figures: OK
- check_questions: OK
- Chapter 0 iPad tap targets: 585 measured, 0 below 44×44 CSS px
- Student iPad tap targets: 1948 measured, 0 below 44×44 CSS px

Local review crops (gitignored): `screenshots-review/rounded-boxes/theorem-13-1-1-eqtag--{desktop,ipad-10-portrait,phone}.png`.

## 2026-12-02 — Collapsible left sidebar (requested by Michael via the Manager, Dec 2 1:03 AM)

Local only. Not committed, pushed or deployed. Built and checked from a scratch copy of committed HEAD at `/workspace/sidebar-work` (no 13.2, working-tree `book.yaml` untouched), then the same edits were merged into this working tree.

**What changed (shared files only, no per-page edits)**
- `templates/page.html`: tiny inline script in `<head>` adds `js` to `<html>` and restores `toc-collapsed` from `localStorage["tb-toc-collapsed"]` before first paint; the existing Contents button (`data-toc-toggle`) now has `aria-label="Show navigation"` by default.
- `assets/textbook.js`: one toggle for both layouts. At 1100px and wider it collapses/restores the sidebar and saves the choice; below 1100px it opens/closes the existing drawer (unchanged, never remembered). `aria-expanded` and `aria-label` ("Hide navigation" / "Show navigation") are kept in sync; also follows `storage` events and bfcache restores. Focus moves to the button if it was inside a sidebar that collapses.
- `assets/textbook.css`: the Contents button is now visible at every width (needs the `js` class on desktop); `html.toc-collapsed .toc` slides left via a negative left margin plus fade, is `visibility:hidden` after the slide (keyboard skips it), and `.main-col` gets `margin-inline:auto` so the column widens to its usual maximum (`--figure-wide-max`) and is centered. Drawer transition now uses the same tokens.
- `assets/theme.css` tokens: `--sidebar-toggle-size`, `--sidebar-transition-duration`, `--sidebar-transition-easing`, `--sidebar-collapsed-offset`, `--sidebar-collapsed-offset-mid`, `--sidebar-collapsed-opacity`; `prefers-reduced-motion` sets the duration to 0s.
- `scripts/check.py`: `drawer_is_used` is false at 1100px and wider (the button now collapses there); new `check_sidebar_toggle` (per viewport) covers visibility and 44px size, aria, collapse, widening, persistence to the next page, Enter and Space, reduced motion, and the drawer with a remembered collapsed state.

**Phone / iPad portrait:** unchanged drawer. The button opens it, Close contents / backdrop / Escape close it, and it starts closed on every page. A remembered desktop choice is ignored below 1100px.

Screenshots (13.1.3, Playwright): `screenshots-review/sidebar-collapse/`
- Desktop 1280×800: `desktop--open.png`, `desktop--closed.png`, and `desktop--closed-next-page.png` (collapsed state persisted after navigation).
- iPad 10 portrait 820×1180: `ipad-10-portrait--closed.png` (drawer closed, content full width) and `ipad-10-portrait--open.png` (drawer open). Originals also kept as `ipad10-portrait--open.png` / `ipad10-portrait--drawer-open.png`.
- Phone 390×844: `phone--open.png` / `phone--drawer-open.png` (drawer open) and `phone--closed.png` (drawer closed).
- Extra: iPad 10 landscape (persistent sidebar, same collapse as desktop): `ipad10-landscape--open.png`, `ipad10-landscape--closed.png`, `ipad10-landscape--closed-next-page.png`.
`scripts/check.py` ran alone against the 13.1-only scratch build; log `/tmp/check-py-sidebar.log`. Results appended when that run finishes.


First solo `scripts/check.py` (log `/tmp/check-py-sidebar-1-fail.log`) failed only on portrait iPad drawer/help-tip checks (44 drawer, 24 help-tip). Cause: `--sidebar-transition-duration` was 0.25s and the drawer used that same duration for `visibility`, while the check waits 250ms, so `toc_is_open` (which requires `visibility !== 'hidden'` and `left >= -1`) lost a race; the still-open backdrop then blocked help-tip taps. No tap-target, sidebar-toggle, or 13.1 content failures.

Fix: drawer `visibility` is now immediate on open and delayed only on close (same pattern as the desktop sidebar). Token duration is 0.2s (the previous drawer timing). Drawer/sidebar check waits are 400ms. A 6-trial Playwright repro on iPad mini / 10 / Pro 13 portrait then passed (18/18 drawer + help tip). Rerun logged to `/tmp/check-py-sidebar.log`.


### check.py result (solo rerun, PID 841939)

Log: `/tmp/check-py-sidebar.log` (first failing run preserved as `/tmp/check-py-sidebar-1-fail.log`).
Exit code 0. `All checks passed.` No WebGL errors. No drawer, help-tip, or sidebar-toggle failures.

- Student site: 12 HTML pages (9 subsections + index, glossary, 404). No 13.2 pages, no chapter 0.
- Dev build used only for chapter 0 tests (15 pages, 3 chapter 0).
- `check_figures.py`: OK (256 control tap targets).
- `check_questions.py`: OK.
- Sidebar toggle: checked at 8 viewports on both the chapter 0 build and the student site (open/close, aria, keyboard Enter/Space, localStorage persistence, reduced motion, drawer with a remembered collapsed state).
- Tap targets (iPad viewports): 591 (chapter 0) + 1,972 (student site) = 2,563 measured, 0 below 44×44 CSS px.

Nothing committed or pushed. HEAD remains `bb118ff`. Working-tree `book.yaml` and `content/glossary.yaml` were not modified (mtimes still 2026-12-01). The local 13.2 tree was not touched.



## 2026-12-03 — Box restyle (Example and Definition cards) and desktop-only checks

Michael asked for the Example and Definition boxes to look like his reference screenshots, with a Show button on Examples (his card: "Examples get Show, Definitions get the same look without Show"). He approved publishing the style as it looked, with bold capital labels and an orange Hide ("Yes, publish it", Dec 3, 2:25 AM PT). At 7:30 AM PT he decided the site is **desktop only** ("Drop iPad and phone completely, desktop only"). His reference screenshots were not available to me; the style follows the written description.

### Style

- **Example**: gray-blue label bar ("EXAMPLE 13.1.1", bold, capital, muted gray) with a blue **Show ▸** button; thick gray left bar, thin border, 8px corners, white body. Collapsed by default. The panel holds the divider, an optional green **How to Approach** callout, a **Solution** heading, and the worked solution. Open state: orange **Hide ▾**.
- **Definition**: same card, always open, no button.
- Theorem, Procedure, Summary, Note, Exercise and Quick Check styling is unchanged. The only other change: the 8px "formal" radius rule now names `.theorem` alone (Definition has its own card radius).
- All colors, sizes and timing are tokens in `assets/theme.css`: `--color-card-*`, `--color-approach-*`, `--card-*`, `--color-card-toggle-open*`.

### How it is built

- `scripts/latex_pipeline.py` renders the card in HTML (no per-page edits, no inline styles). The solution is in the HTML inside `<div class="example__more" hidden>`. The button is a real `<button data-box-toggle>` with `aria-expanded`, `aria-controls` and a 44px target. An example with no solution or approach gets no button.
- **How to Approach** is detected only from a new `\begin{approach}…\end{approach}` environment (inside the example, or inside its solution). No 13.1 example uses it yet, so no callout appears on 13.1 pages. Documented in `docs/authoring.md`.
- `assets/textbook.js`: toggles `hidden`, `aria-expanded`, the label and icon, and dispatches `tb:reveal` plus a window `resize` so figures inside start at the right size. A URL hash that points inside a closed panel opens it.
- Print: panels are expanded and the buttons are hidden. No JavaScript: panels show, buttons hide. `prefers-reduced-motion`: no reveal animation.
- Box numbers are now taken before the box body is converted, which fixes nested-box numbering (a checkpoint inside an example used to take the example's number). 13.1 numbers and ids are unchanged versus `c33dfd2`.
- Dev-only fixture: Example 0.0.3 on the chapter 0 latex test page (approach, figure, help tip and Quick Check in a hidden solution), with a static fallback `figures/static/ch0/fig-0-0-3.png`.

### Checks (desktop only, 1280×800)

`scripts/check.py`, `check_figures.py` and `check_questions.py` now test and screenshot only at desktop 1280×800. Removed: phone, tablet and the five iPad viewports, the drawer and touch tests, the Chromebook input-mode, iPhone-landscape panel-cap and mobile WebKit checks. Responsive CSS and JS stay in the site, untested. Help tips are tested for desktop (hover opens a term, click toggles a box tip, Enter and Escape).

New tests: Example Show/Hide (aria, 44px, click, Enter, Space, figures non-zero size after opening), print expanded and buttons hidden, reduced motion. `check_questions.py` and `check_figures.py` open collapsed Examples first and scroll each Quick Check into view before tapping it; they do not click a covered control.

`docs/hosting.md` and `README.md` say the site is desktop only. The local solo `python scripts/check.py` run is the gate before any push. `.github/workflows/pages.yml` is unchanged (Michael: leave the checks in).

### Result

Solo `scripts/check.py`: exit 0, "All checks passed". Started 7:48:51 AM PT, finished 8:02 AM PT (about 13.5 minutes). Tap targets: 179 (chapter 0 dev build) + 522 (student site) measured at desktop, 0 below 44×44 CSS px. Student build is 13.1 only, no chapter 0, no 13.2. Review screenshots (not committed; the folder is git-ignored): `screenshots-review/box-restyle/` (`example-collapsed--desktop.png`, `example-expanded--desktop.png`, `definition--desktop.png`).


## 2026-12-03 — Exercise boxes as cards (same structure as Example, blue family)

Michael asked for Exercise boxes in the same style as the Example cards, with a different color, and with Show/Hide. He approved a specific mockup, then approved publishing ("Yes, publish the Exercise boxes", Dec 3, 9:05 AM PT).

### Style

- Same card markup as Example: `box`, `box__bar`, `box__toggle`, a thick left accent bar, a thin light border, 8px corners, and a white body. The problem stays visible. The answer is collapsed by default behind **Show ▸** / **Hide ▾**.
- Blue family, distinct from Example's gray: left accent `#5b6fd6`, header bar `#e8ecfb`, label and toggle text `#3c4a9e` (Show and Hide stay this blue; Hide does not turn orange). Extra tokens: `--color-exercise-card-toggle-hover` / `--color-exercise-card-toggle-open-hover` `#2e3a80`, `--color-exercise-card-border` `#cfd5ee`, `--color-exercise-card-divider` `#d8ddef`.
- The revealed heading is **Answer** (as in the mockup), even when the LaTeX environment is `solution`. There is no colored callout.
- All 41 of the 13.1 exercises have a `solution`. An exercise with no answer or approach would get the same header and no toggle (same rule as Example). A `[tech]` badge stays in the bar.

### Checks

Solo `scripts/check.py` (desktop 1280×800) exited 0, "All checks passed". Started 8:51:26 AM PT, finished 8:59:52 AM PT (8 minutes 26 seconds). Log: `/tmp/check-py-exercise.log`. Tap targets: 179 (chapter 0 dev build) + 522 (student site), 0 below 44×44 CSS px. Student build is 13.1 only, no chapter 0, no 13.2. Review screenshots (git-ignored): `screenshots-review/exercise-cards/exercise-13-1-1-collapsed--desktop.png` and `exercise-13-1-1-expanded--desktop.png`.


## 2026-12-03 — Quick check mode; CI runs quick

Michael chose this himself (card answer, Dec 3, 10:47 AM PT): "Use the quick check on GitHub too. I'll still run the full check myself before bigger releases."

- `scripts/check.py` has a mode switch. Plain `python scripts/check.py` (or `--full`) is the full check, unchanged. `--quick` is for small changes; flags `--screenshots`, `--figures auto|smoke|full`, `--base-ref REF`.
- `scripts/_timing.py` is new: a wall-clock profiler. Every run now prints a table of where the time went.
- `check_figures.py` and `check_questions.py` read `TB_FIG_SCOPE`, `TB_CH13_PAGES` and `TB_QUESTIONS_SCOPE` so quick can run just the parts it needs. With none set they run exactly as before.
- CI (`.github/workflows/pages.yml`) now runs `python scripts/check.py --quick --base-ref "$BASE_REF"`. The checkout fetches full history. The pinned actions, the build step, the LaTeX negative tests and the `github-pages` environment gate are unchanged.
- Quick skips: the chapter 0 dev build, the harness and all-types question tests, screenshots, and the full figure tests unless figure sources changed. The full check, run locally before bigger releases, covers those.

### Results (Dec 3, PT)

- Failure injection (throwaway copy, `check.py --quick`, each fault alone): a figure that throws on mount, a console error on every page, a broken internal link, and a KaTeX error each made quick exit non-zero. The control run with nothing injected exited 0. The KaTeX error stops the build itself, so quick fails before any browser test.
- Full check (`check.py --full`, run alone): exit 0, 370 s (6.2 min), started 11:01:16 AM PT. Log `/tmp/check-py-full-new.log`.
- Quick check (`check.py --quick`, run alone, no figure sources changed): exit 0, 125 s (2.1 min), started 11:08:25 AM PT. Log `/tmp/check-py-quick.log`. With shared figure code changed (figure battery plus dev build), quick took 181 s (3.0 min).


## 2026-12-03 — Definition boxes: light brown headers

Michael approved a mockup of Definition 13.1.1 with a light tan/brown header, dark brown label, muted-brown left accent, and a thin line under the bar. Definitions stay always open (no toggle). Examples and Exercises are unchanged.

Tokens in `assets/theme.css`: `--color-definition-card-bar-bg` `#efe3d0`, `--color-definition-card-bar-border` `#e2d2b8`, `--color-definition-card-label` `#6b4a2b`, `--color-definition-card-accent` `#b08a5e`. `assets/textbook.css` remaps those on `.box--definition` and adds the bar bottom border only on Definitions.


## 2026-12-04 — Exercise toggles: Show Solution / Hide Solution

Michael asked to change the Exercise box toggle from Show/Hide to **Show Solution ▸** / **Hide Solution ▾** (Dec 4, 12:44 AM PT) and approved the preview ("looks good. do it fast.", 12:47 AM PT). Published on the fast path (no local `check.py`; CI quick check still runs).

Examples keep **Show ▸** / **Hide ▾**. The initial label is set in `scripts/latex_pipeline.py`; `assets/textbook.js` `setBoxOpen` branches on `.box--exercise`. `scripts/check.py` accepts Show Solution / Hide Solution on Exercises and still requires Show / Hide on Examples. Tap targets stay at least 44px (existing `min-height` / `min-width` tokens). Review screenshots (git-ignored): `screenshots-review/exercise-solution-label/`.

## 2026-12-04 — Site title: Interactive Lessons

Michael asked to replace "Interactive Textbook" with "Interactive Lessons" and approved the nav preview ("yes build it as fast.", Dec 4, 1:10 AM PT). Published on the fast path (no local `check.py`; CI quick check still runs).

`book.yaml` title and meta description now say Interactive Lessons. The nav, browser tab, breadcrumb, footer, and home heading pick that up automatically. Hardcoded reader-facing sentences were updated in `templates/page.html` (404 and home intro) and `scripts/build.py` (glossary lede). Code comments and developer docs were left unchanged. Review screenshot (git-ignored): `screenshots-review/site-title-lessons/`.


## 2026-12-04 — OpenStax section 2.1 replaces 13.1

Michael approved the private OpenStax 2.1 trial and asked to drop the original 13.1 pages and publish this section instead (Dec 4, 1:53 AM PT).

The live Contents now shows only Chapter 2, section 2.1 “Vectors in the Plane,” with a landing page (learning objectives and intro) plus 2.1.1–2.1.5 for the OpenStax subsections and 2.1.6 for the end-of-section exercises. The main text, figures, examples, definitions, checkpoints, and exercises come word for word from OpenStax Calculus Volume 3, section 2.1, under CC BY-NC-SA 4.0. Our box styles stay: brown Definition cards, gray Example cards with Show/Hide, and blue Exercise cards with Show Solution (used for both Checkpoints and section exercises). OpenStax’s own numbers are kept (Figure 2.3, Example 2.1, Checkpoint 2.1). Each 2.1 page has an attribution footer with links to the source section and the license.

The original 13.1 source files and figures are removed from the tree so they are not built or copied into the site; they remain in git history. Pipeline support for OpenStax numbering and raster figures lives in `scripts/latex_pipeline.py`. The trial copy of `scripts/check.py` allows the attribution footer’s https links to openstax.org and creativecommons.org in the subpath test.
The chapter 0 features-harness figure `fig-0-0-3-fallback` now uses `figures/static/ch0/fig-0-0-1.png` instead of a borrowed 13.1 PNG, so the figure tests no longer depend on the removed files.


## 2026-12-04 — OpenStax section 2.2 (preview branch)

Michael asked to build section 2.2 the same way as 2.1 (“Go ahead and build 2.2 as well pulling in the textbook material from openstax.”, Dec 4, 1:54 AM PT). Built on branch `section/openstax-2-2`; not pushed or published.

Section 2.2 “Vectors in Three Dimensions” follows 2.1 in the Contents: a landing page (learning objectives and intro), 2.2.1 Three-Dimensional Coordinate Systems, 2.2.2 Writing Equations in ℝ³, 2.2.3 Working with Vectors in ℝ³, and 2.2.4 for the end-of-section exercises (61–122). Text, math, figures (2.23–2.43 plus unnumbered images), examples, definitions, checkpoints, and exercises come word for word from OpenStax Calculus Volume 3, section 2.2, under CC BY-NC-SA 4.0, with the same attribution footer as 2.1 linking to the 2.2 source page. Answers sit behind Show Solution only where OpenStax publishes them (all checkpoints; odd exercises except 107 and 109, which have no published answer).

`scripts/openstax_import.py` now takes `--section` (default 2.1, whose output is unchanged); per-section settings live in its `SECTIONS` table. `scripts/openstax_mml2tex.py` maps an en dash inside `<mn>` and a prime inside `<mtext>` to `-` and `'` so KaTeX strict mode accepts them (2.1 output unchanged). `scripts/check.py` no longer treats every `02-02-*` page as a chapter-0 placeholder; the legacy placeholders are still caught by “placeholder” in their names.
