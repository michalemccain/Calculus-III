# Style settings: one file for the whole book's look

Edit **`assets/tokens.css`**. Every page (and every interactive figure) reads these values,
so one change restyles the entire book. Then either:

- **push the branch** → a preview is live at https://michalemccain.github.io/Calculus-III-preview/latest/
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
| 38 | `--set-nav-width` | `18rem` | Contents sidebar width |
| 39 | `--set-nav-width-mid` | `18rem` | Sidebar width on mid-size screens |
| 40 | `--set-content-width` | `38.5rem` | Max width of the reading column (about 75ch of the body font; rem so headings match) |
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

## Note Boxes (Student Project, Media, Problem-Solving Strategy; Same Card Shape As Definition)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 78 | `--set-project-bar` | `#ebe5f4` | Student Project: header bar fill |
| 79 | `--set-project-bar-border` | `#d8cdea` | Student Project: line under the header bar |
| 80 | `--set-project-label` | `#4a3877` | Student Project: label text |
| 81 | `--set-project-accent` | `#8a78b6` | Student Project: thick left accent bar |
| 82 | `--set-media-bar` | `#e0f0f2` | Media: header bar fill |
| 83 | `--set-media-bar-border` | `#c6e1e5` | Media: line under the header bar |
| 84 | `--set-media-label` | `#1f5d66` | Media: label text |
| 85 | `--set-media-accent` | `#4d98a2` | Media: thick left accent bar |
| 86 | `--set-strategy-bar` | `#e4f1e5` | Problem-Solving Strategy: header bar fill |
| 87 | `--set-strategy-bar-border` | `#cae2cc` | Problem-Solving Strategy: line under the header bar |
| 88 | `--set-strategy-label` | `#2b5e33` | Problem-Solving Strategy: label text |
| 89 | `--set-strategy-accent` | `#6aa571` | Problem-Solving Strategy: thick left accent bar |

## Tables (One Shared Look For Every Table In The Book)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 92 | `--set-table-head-bg` | `#e8edf4` | Header row fill |
| 93 | `--set-table-head-text` | `#1f2a37` | Header row text |
| 94 | `--set-table-border` | `#d5dbe3` | Cell lines and outer frame |
| 95 | `--set-table-stripe` | `#f7f9fb` | Every other body row (use the page color for no stripes) |
| 96 | `--set-table-caption` | `#5b6673` | Caption text under the table |
| 97 | `--set-table-cell-pad-y` | `0.4rem` | Cell padding, top and bottom |
| 98 | `--set-table-cell-pad-x` | `0.75rem` | Cell padding, left and right |

## Box Shape

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 101 | `--set-box-radius` | `8px` | Corner rounding of Definition/Example/Exercise boxes |
| 102 | `--set-box-radius-theorem` | `8px` | Corner rounding of Theorem boxes |
| 103 | `--set-box-border-width` | `1px` | Box outline thickness |
| 104 | `--set-box-accent-width` | `6px` | Left accent bar thickness |
| 105 | `--set-radius-small` | `5px` | Figure frame corner rounding |
| 106 | `--set-radius-button` | `3px` | Button corner rounding |
| 107 | `--set-border-width` | `1px` | Default thin border |

## Spacing Scale (Used Everywhere)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 110 | `--set-space-1` | `0.25rem` |  |
| 111 | `--set-space-2` | `0.5rem` |  |
| 112 | `--set-space-3` | `0.7rem` |  |
| 113 | `--set-space-4` | `1rem` |  |
| 114 | `--set-space-5` | `1.25rem` |  |
| 115 | `--set-space-6` | `1.5rem` |  |
| 116 | `--set-space-7` | `2rem` |  |
| 117 | `--set-space-8` | `2.5rem` |  |

## Figure + Plot Palette (Interactive Figures Read These)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 120 | `--set-plot-red` | `#eb1c45` | Curve 1, x-axis |
| 121 | `--set-plot-cyan` | `#00a1d9` | Curve 2 |
| 122 | `--set-plot-green` | `#009966` | Curve 3, y-axis |
| 123 | `--set-plot-orange` | `#ff8000` | Curve 4, highlights |
| 124 | `--set-plot-blue` | `#0066cc` | Curve 6, z-axis |
| 125 | `--set-plot-bg` | `#fdfdfd` | Plot background |
| 126 | `--set-figure-frame-bg` | `#f2f2f2` | Gray frame around figures |
| 127 | `--set-figure-caption` | `#005496` | Figure caption color |
| 128 | `--set-surface-top` | `#d99933` | 3D surface: top side color |
| 129 | `--set-surface-bottom` | `#879b91` | 3D surface: underside color |
| 130 | `--set-surface-bottom-light` | `#afbcb6` | 3D surface: underside highlight |
| 131 | `--set-plot-line-width` | `2px` | Curve thickness |
| 132 | `--set-plot-grid` | `#d3d3d3` | Grid lines |
| 133 | `--set-plot-label-size` | `13px` | Axis label size |

## Preview Banner (Preview Builds Only; Never On The Live Site)

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 136 | `--set-preview-bg` | `#fff1c2` | Banner fill |
| 137 | `--set-preview-text` | `#5a3d00` | Banner text |
| 138 | `--set-preview-border` | `#e0b84a` | Banner bottom line |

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

What the importer converts (fixes go in `scripts/openstax_import.py`, so every section benefits):

- **Math:** MathML → TeX via `scripts/openstax_mml2tex.py`; `finish_math()` maps Unicode (Greek, minus, ×, ≃ …) to
  TeX, escapes `_ # % &` inside `	ext{}` (OpenStax uses `____` blanks), drops a trailing lone backslash, and drops
  empty `<math/>` elements (noted in the section's `openstax-inventory.json` warnings).
- **Tables:** `egin{tabular}` (header row, column alignment, `\multicolumn`, `\multirow`), numbered tables get a
  caption under the table. One shared look: the TABLES settings in `assets/tokens.css`.
- **Note boxes:** OpenStax "Student Project", "Media" and "Problem-Solving Strategy" become
  `egin{studentproject}[Title]`, `egin{media}` and `egin{strategy}[Title]` (same card as Definition,
  one color family each: NOTE BOXES settings in `assets/tokens.css`). The set is fixed; a new kind needs a new entry in
  `NOTE_BOXES` (importer) and `NOTE_BOX_ENVS` (pipeline).


## Contents Section Toggles

Click a section in the Contents to show or hide its subsections (Introduction first). Hover does not open a section. Duration is 0s when the reader prefers reduced motion. An Expand all / Collapse all control sits to the right of the Contents label; Collapse all leaves the current page's section open so that item stays visible.

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 141 | `--set-toc-section-toggle-duration` | `0.2s` | Open/close animation of a section's subsections |
| 142 | `--set-toc-section-toggle-easing` | `ease` | Open/close easing |
| 143 | `--set-toc-chevron-size` | `10px` | Open/close chevron on the right of the section row |
| 144 | `--set-toc-chevron-stroke` | `1.5px` | Chevron stroke |
| 145 | `--set-toc-chevron-color` | `#b0b0b0` | Chevron at rest |
| 146 | `--set-toc-chevron-hover` | `#6a6a6a` | Chevron when the section row is hovered |
| 147 | `--set-toc-chevron-duration` | `0.15s` | Rotate 90° when a section opens; 0s if reduced motion |

## Contents Hierarchy (preview variant B)

Grouped cards: each chapter is a group with a divider and heading; subsections sit under a thin vertical guide line, like a file tree.
Bold is used only for chapter titles. The current page uses accent-colored text at medium weight, a very light accent tint, and a thin accent bar on the file-tree guide — never a heavy card, and never overlapping the number. Section numbers sit flush with the chapter title. A thin chevron on the right of the section row (past the Draft tag) points right when closed and rotates 90° to point down when open. Section and subsection numbers each have a column sized to the widest number at that level (1.1 vs 1.1.1), with a tight 0.45em gap before the title. Long titles wrap with a hanging indent.

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 150 | `--set-toc-indent-step` | `0.85rem` | One indent step per nesting level |
| 151 | `--set-toc-num-width` | `2.6ch` | Section number column, sized to 1.1 |
| 152 | `--set-toc-sub-num-width` | `4ch` | Subsection number column, sized to 1.1.1 |
| 153 | `--set-toc-arrow-col` | `1rem` | Fixed column for the open/close chevron (right side) |
| 154 | `--set-toc-col-gap` | `0.4rem` | Unused leftover from the left-arrow layout |
| 155 | `--set-toc-num-gap` | `0.45em` | Gap between the number and the title |
| 156 | `--set-toc-chapter-weight` | `600` | Chapter title weight (the only emphasis) |
| 157 | `--set-toc-row-weight` | `400` | Section and subsection weight |
| 158 | `--set-toc-current-weight` | `500` | Current page title weight (medium, not bold) |
| 159 | `--set-toc-sub-color` | `#555555` | Subsection title color |
| 160 | `--set-toc-current-bg` | `#ebf2f4` | Very light accent tint behind the current page |
| 161 | `--set-toc-current-accent` | `#005773` | Current page text, and the bar on the tree guide |
| 162 | `--set-toc-current-accent-width` | `2px` | Accent bar thickness, matches the guide |
| 163 | `--set-toc-guide-color` | `#c4c4c4` | File-tree guide line (variant B) |


## Page Layout (desktop first)

The reading column, sidebar, and page shell share these widths. At **1200px and up** the Contents is a pinned, collapsible left sidebar (sticky, its own scroll, remembered open/closed in `localStorage`, default open). The Contents button in the header stays visible and toggles it; `prefers-reduced-motion` turns the slide off. Below 1200px the Contents is the existing off-canvas drawer.

The header bar is full width. Its inner row, the sidebar+content row, and the footer all use the same max width (`--layout-max` in `theme.css`, built from the sidebar, the figure cap, and padding), so the book title sits over the sidebar and the previous/next arrows sit on the right edge of that shell. On viewports **1600px and wider**, that shell is narrower than the window and is centered with even side margins (no left bias). When the sidebar is closed, the reading column re-centers in the shell.

Body type uses `--set-font-size-base` (18px) and, from 1200px up, a `clamp()` that can rise to `--set-font-size-base-wide`. Figures, interactive figures, tables, and display equations may break out of the reading column, up to `--set-figure-wide-max`, and stay centered in the main column (never under the sidebar).

CSS custom properties cannot be used in `@media` queries, so the two breakpoint pixel values are also written as literals in `assets/textbook.css` and `assets/textbook.js`. Keep those in sync if you change a breakpoint here. There is no “On this page” outline on the right; skip it unless one is added later.

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 169 | `--set-font-size-base-wide` | `19.5px` | Large-screen cap for the html font-size clamp() |
| 170 | `--set-figure-wide-max` | `1000px` | Figures, tables, and display math may break out this far |
| 171 | `--set-breakpoint-sidebar` | `1200px` | Pinned, collapsible Contents sidebar at this width and up |
| 172 | `--set-breakpoint-shell` | `1600px` | Even side margins around the centered sidebar+content group become generous |


## Reader Text Size

An **Aa** button in the header (just before the previous/next arrows) opens a compact popover with A−, A+, and Reset. There are five steps (90%, 100%, 112%, 125%, 140%). The choice is remembered in `localStorage` (`tb-reader-scale`) and applied in `<head>` before first paint, so the page does not flash. Only the reading column scales (`--reader-scale` on `<html>`, `font-size` and `--measure` on `.main-col`), so lines stay about 75ch, capped by the available width. The header and Contents sidebar stay the same size. Interactive figures keep their usual size so they still fit; their captions follow the reader size. Escape closes the popover. There are no keyboard shortcuts (they would clash with browser zoom).

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 176 | `--set-reader-scale-default` | `1` | Starting size (100%) |
| 177 | `--set-reader-scale-1` | `0.9` | Step 1: 90% |
| 178 | `--set-reader-scale-2` | `1` | Step 2: 100% |
| 179 | `--set-reader-scale-3` | `1.12` | Step 3: 112% |
| 180 | `--set-reader-scale-4` | `1.25` | Step 4: 125% |
| 181 | `--set-reader-scale-5` | `1.4` | Step 5: 140% |


## Search

A magnifying-glass button in the header (next to Aa), the `/` key (when you are not typing in a field), or Ctrl/Cmd-K opens a search dialog. It is a full-screen sheet below 720px and a centered dialog above. Everything runs in the browser: no server and no third-party code. Arrow keys move through the results, Enter opens one, Esc closes. Opening a result jumps to its block (opening a collapsed Example first) and flashes it briefly.

**What is searched.** `scripts/build.py` writes `search-index.json` at the site root (served gzipped by Pages; it loads the first time the dialog opens). It has one record per subsection page, plus a record for each Definition, Theorem (and Rule/Corollary-style boxes), Example, note box, figure caption, h2 heading, and glossary term. Exercises and Checkpoints are not indexed. Each record has a title, a breadcrumb such as `Section 2.4 · The Cross Product › 2.4.1`, a URL with `#anchor`, a type code (S section, D definition, T theorem, E example, F figure, N note, M term), short plain text, and the LaTeX of one or two display equations (drawn with KaTeX when that result scrolls into view). Blocks that had no id (Definitions) get one (`sx-d-1`) in the built HTML so a result can link to them. Matching covers whole words, word starts, small typos, and plurals.

**Live vs preview.** A live build indexes only published pages: draft sections are never in the index (today the live index is empty). A `--preview` build includes drafts and marks them `Draft` in the results. `scripts/check.py` fails if a live build's index has a draft record, an unresolvable URL or anchor, or pages from outside the published sections.

| Line | Setting | Current value | What it changes |
|---:|---|---|---|
| 185 | `--set-search-dialog-width` | `44rem` | Dialog width on desktop |
| 186 | `--set-search-dialog-top` | `8vh` | Gap above the dialog on desktop |
| 187 | `--set-search-dialog-max-height` | `80vh` | Tallest the dialog gets before results scroll |
| 188 | `--set-search-breakpoint-sheet` | `720px` | Narrower than this the dialog fills the screen (the `@media (max-width: 719px)` in `search.css` matches it) |
| 189 | `--set-search-backdrop` | `rgba(0, 0, 0, 0.45)` | Dim layer behind the dialog |
| 190 | `--set-search-input-size` | `1.15rem` | Text size in the search box |
| 191 | `--set-search-result-size` | `0.95rem` | Result title size |
| 192 | `--set-search-snippet-size` | `0.84rem` | Result snippet and breadcrumb size |
| 193 | `--set-search-active-bg` | `#e8eef3` | Result under the arrow keys or pointer |
| 194 | `--set-search-mark-bg` | `#ffe58a` | Highlight on matched words |
| 195 | `--set-search-hit-bg` | `#fff1b8` | Flash on the block you jumped to |
| 196 | `--set-search-hit-duration` | `2.4s` | How long the flash lasts (no animation with reduced motion; the color just shows) |
| 197 | `--set-search-debounce` | `120` | Milliseconds to wait after typing before searching |
| 198 | `--set-search-max-results` | `40` | Most results shown at once |
| 199 | `--set-search-eq-max-height` | `7rem` | Tallest an equation in a result gets (then it scrolls) |

Index size limits (characters of text per record) are at the top of `scripts/search_index.py`.
