# Style settings: one file for the whole book's look

Edit **`assets/tokens.css`**. Every page (and every interactive figure) reads these values,
so one change restyles the entire book. Then either:

- **push the branch** → a preview is live at https://michalemccain.github.io/Calculus-III-preview/
  in about 2 minutes (workflow `Preview`), or
- on the box: `scripts/preview.sh` (builds locally and publishes the same preview), or
- locally only: `venv/bin/python scripts/build.py && python -m http.server 8000 --directory site-output`.

Nothing reaches the live book until the branch is merged to `main` **and** Michael approves the
`github-pages` deployment.

How it fits together: `tokens.css` (these settings) → `theme.css` (detailed tokens built from the
settings; it `@import`s tokens.css) → `textbook.css`, `questions.css`, `controls.css` and the
figure code (which only read variables; `check.py` fails on a hard-coded color anywhere else).
Edit `theme.css` only for a fine detail that has no setting below.

Example: to make Example boxes pale green, change line 50
(`--set-example-bar`) to a new color, e.g. `#e3f3e6`.


## Fonts

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 13 | `--set-font-text` | `"Tinos", "Source Serif 4", "Liberatio…` | Body text font (paragraphs, math captions) |
| 14 | `--set-font-ui` | `"Source Sans 3", "Helvetica Neue", He…` | Headings, navigation, boxes, buttons |
| 15 | `--set-font-size-base` | `18px` | Base text size; every rem size scales from it |
| 16 | `--set-line-height-text` | `1.22` | Line spacing of paragraphs |
| 17 | `--set-font-size-h1` | `1.67rem` | Page title (h1) size |
| 18 | `--set-font-size-h2` | `1.5rem` | Subsection heading size |
| 19 | `--set-font-size-box-text` | `1.05rem` | Text size inside Definition/Example/Exercise boxes |
| 20 | `--set-font-size-nav` | `0.86rem` | Contents sidebar text size |

## Page Colors

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 23 | `--set-color-page-bg` | `#ffffff` | Page / box body background |
| 24 | `--set-color-text` | `#000000` | Main text color |
| 25 | `--set-color-muted` | `#666666` | Gray secondary text |
| 26 | `--set-color-heading` | `#005773` | Section titles and accents |
| 27 | `--set-color-link` | `#454f99` | Links |
| 28 | `--set-color-link-hover` | `#ff8000` | Links on hover |
| 29 | `--set-color-hover` | `#ff8000` | Hover accent (buttons) |
| 30 | `--set-color-rule` | `#d9d9d9` | Thin lines and frames |
| 31 | `--set-color-focus` | `#004d99` | Keyboard focus ring |

## Header, Navigation, Footer

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 34 | `--set-color-header-bg` | `#f7f7f7` | Top bar background |
| 35 | `--set-color-header-rule` | `#d9d9d9` | Top bar bottom line |
| 36 | `--set-color-footer-bg` | `#f7f7f7` | Footer and callout background |
| 37 | `--set-color-nav-current` | `#ededed` | Highlight behind the current page in Contents |
| 38 | `--set-nav-width` | `16rem` | Contents sidebar width |
| 39 | `--set-nav-width-mid` | `16rem` | Sidebar width on mid-size screens |
| 40 | `--set-content-width` | `42rem` | Max width of the reading column |
| 41 | `--set-header-height` | `3.6rem` | Top bar height |

## Definition Box (Light Brown, Always Open)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 44 | `--set-definition-bar` | `#efe3d0` | Header bar fill |
| 45 | `--set-definition-bar-border` | `#e2d2b8` | Line under the header bar |
| 46 | `--set-definition-label` | `#6b4a2b` | "Definition" label text |
| 47 | `--set-definition-accent` | `#b08a5e` | Thick left accent bar |

## Example Box (Gray, Show/Hide)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 50 | `--set-example-bar` | `#e8edf4` | Header bar fill |
| 51 | `--set-example-label` | `#5b6673` | "Example" label text |
| 52 | `--set-example-accent` | `#9aa4b0` | Thick left accent bar |
| 53 | `--set-example-border` | `#d5dbe3` | Thin outline |
| 54 | `--set-example-divider` | `#dde2e9` | Line between problem and solution |
| 55 | `--set-example-toggle` | `#1b5fbf` | "Show" button text |
| 56 | `--set-example-toggle-open` | `#b04f00` | "Hide" button text |
| 57 | `--set-example-toggle-open-hover` | `#8a3e00` | "Hide" on hover |

## Exercise + Checkpoint Box (Blue, Show Solution / Hide Solution)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 60 | `--set-exercise-bar` | `#e8ecfb` | Header bar fill |
| 61 | `--set-exercise-label` | `#3c4a9e` | Label text |
| 62 | `--set-exercise-accent` | `#5b6fd6` | Thick left accent bar |
| 63 | `--set-exercise-border` | `#cfd5ee` | Thin outline |
| 64 | `--set-exercise-divider` | `#d8ddef` | Line between problem and answer |
| 65 | `--set-exercise-toggle` | `#3c4a9e` | "Show Solution" text |
| 66 | `--set-exercise-toggle-hover` | `#2e3a80` | "Show Solution" on hover |
| 67 | `--set-exercise-toggle-open` | `#3c4a9e` | "Hide Solution" text |
| 68 | `--set-exercise-toggle-open-hover` | `#2e3a80` | "Hide Solution" on hover |

## Other Boxes

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 71 | `--set-theorem-color` | `#00754d` | Theorem label color |
| 72 | `--set-quickcheck-bg` | `#ededed` | Quick Check (interactive checkpoint) background |
| 73 | `--set-approach-bg` | `#e7f5ea` | "How to Approach" callout fill |
| 74 | `--set-approach-border` | `#b4dcbc` | "How to Approach" outline |
| 75 | `--set-approach-heading` | `#25623a` | "How to Approach" heading |

## Box Shape

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 78 | `--set-box-radius` | `8px` | Corner rounding of Definition/Example/Exercise boxes |
| 79 | `--set-box-radius-theorem` | `8px` | Corner rounding of Theorem boxes |
| 80 | `--set-box-border-width` | `1px` | Box outline thickness |
| 81 | `--set-box-accent-width` | `6px` | Left accent bar thickness |
| 82 | `--set-radius-small` | `5px` | Figure frame corner rounding |
| 83 | `--set-radius-button` | `3px` | Button corner rounding |
| 84 | `--set-border-width` | `1px` | Default thin border |

## Spacing Scale (Used Everywhere)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 87 | `--set-space-1` | `0.25rem` |  |
| 88 | `--set-space-2` | `0.5rem` |  |
| 89 | `--set-space-3` | `0.7rem` |  |
| 90 | `--set-space-4` | `1rem` |  |
| 91 | `--set-space-5` | `1.25rem` |  |
| 92 | `--set-space-6` | `1.5rem` |  |
| 93 | `--set-space-7` | `2rem` |  |
| 94 | `--set-space-8` | `2.5rem` |  |

## Figure + Plot Palette (Interactive Figures Read These)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 97 | `--set-plot-red` | `#eb1c45` | Curve 1, x-axis |
| 98 | `--set-plot-cyan` | `#00a1d9` | Curve 2 |
| 99 | `--set-plot-green` | `#009966` | Curve 3, y-axis |
| 100 | `--set-plot-orange` | `#ff8000` | Curve 4, highlights |
| 101 | `--set-plot-blue` | `#0066cc` | Curve 6, z-axis |
| 102 | `--set-plot-bg` | `#fdfdfd` | Plot background |
| 103 | `--set-figure-frame-bg` | `#f2f2f2` | Gray frame around figures |
| 104 | `--set-figure-caption` | `#005496` | Figure caption color |
| 105 | `--set-surface-top` | `#d99933` | 3D surface: top side color |
| 106 | `--set-surface-bottom` | `#879b91` | 3D surface: underside color |
| 107 | `--set-surface-bottom-light` | `#afbcb6` | 3D surface: underside highlight |
| 108 | `--set-plot-line-width` | `2px` | Curve thickness |
| 109 | `--set-plot-grid` | `#d3d3d3` | Grid lines |
| 110 | `--set-plot-label-size` | `13px` | Axis label size |

## Preview Banner (Preview Builds Only; Never On The Live Site)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 113 | `--set-preview-bg` | `#fff1c2` | Banner fill |
| 114 | `--set-preview-text` | `#5a3d00` | Banner text |
| 115 | `--set-preview-border` | `#e0b84a` | Banner bottom line |

## Interactive figures (one line in a content file)

```tex
\interactive[Optional caption with $math$]{surface}{z = x^2 - y^2}{x: -2..2, y: -2..2}
\interactive{surface}{z = sin(x) cos(y)}{x: -pi..pi, y: -pi..pi, contour: true}
\interactive[Caption]{slider}{y = a sin(b x)}{x: -2pi..2pi, y: -3..3, a: 0..3 = 1, b: 0.5..4 = 1}
```

- `surface` (3D, drag to rotate): options `x`, `y` (ranges), `z` (optional range), `contour: true`
  (adds a level-curve panel with a level slider), `levels` (count), `alt` (screen-reader text).
- `slider` (2D graph): options `x`, `y` (view ranges); every other name is a slider, written
  `name: min..max = start` (optional `name-step: 0.1`). Several curves: separate with `;`.
- Expressions: `+ - * / ^`, implicit multiplication (`2x`, `a sin(b x)`), `pi`, `e`, `sin cos tan
  exp ln sqrt abs ...`. Ranges accept `pi`: `-2pi..2pi`.
- Code: `assets/figures/` (`index.js`, `surface.js`, `slider-graph.js`), built on `figlib/`
  (three.js vendored, no CDN). Colors/widths/fonts come from the settings above
  (FIGURE + PLOT PALETTE). A bad option fails the build with the file and line.
- Demo: the preview-only "Figure gallery" page (`content/preview/figure-gallery.tex`).

## Preview-only and draft pages

- `book.yaml` → `preview_pages:` pages exist only in a preview build (figure gallery).
- A section with `draft: true` in `book.yaml` is built only for the preview (marked "Draft" in the
  Contents and on the page). The live build skips it; remove `draft: true` only after Michael
  approves that section.

## Importing an OpenStax section

```bash
python3 scripts/openstax_import.py --section 2.3 --fetch --dry-run     # temp folder only
python3 scripts/openstax_import.py --section 2.3 --fetch --print-toc   # into the repo + book.yaml entry
```

