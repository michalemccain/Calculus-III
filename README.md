# Interactive Textbook — Calculus III

Source for the Interactive Textbook for Calculus III (MATH V21C) at Ventura College, by Michael McCain. The public site is at https://michalemccain.github.io/Calculus-III/. A template change rebuilds every page. This project does not talk to Canvas.

Generated HTML lives in `site-output/` and can be deleted and rebuilt at any time. Source (content, templates, assets, scripts) uses non-rebuildable folder names and should be kept.

## Layout

```
textbook-site/
  book.yaml                 Book title, author, institution
  content/                  One LaTeX (or Markdown) file per subsection
  content/macros.tex        Shared course macros for Pandoc and KaTeX
  templates/page.html       Single page template (header, breadcrumb,
                            TOC sidebar, prev/next, footer)
  assets/theme.css          All visual tokens (colors, type, boxes, figures)
  assets/textbook.css       Layout rules that only consume theme variables
  assets/                   Shared CSS, fonts, and TOC JavaScript
  scripts/build.py          LaTeX/Markdown + Pandoc + KaTeX → static HTML
  scripts/latex_pipeline.py LaTeX reader, environments, labels, figures
  scripts/test_latex_errors.py  Negative tests (unknown macro, bad ref)
  scripts/check.py          Link, math, screenshot, and iPad touch checks
  scripts/render_math.js    Server-side KaTeX renderer
  figures/static/           Static SVG/PNG figures, copied into site-output/figures/
  docs/hosting.md           GitHub Pages hosting notes
  site-output/              Generated pages (safe to regenerate)
  screenshots-review/       Phone / tablet / desktop / iPad screenshots
```

## Content format

The primary source format is one LaTeX file per subsection in `content/`.
A small metadata header in a Pandoc-safe `%---` comment block records the
chapter, section, and subsection numbers (and may repeat the title). The
table of contents in `book.yaml` is the source of truth for titles,
numbering, sidebar, breadcrumbs, and previous/next links; the header is
only consistency-checked when those keys are present.

```latex
%---
% chapter: 0
% section: 0
% subsection: 1
% title: LaTeX test page
% placeholder: true
%---
```

An optional `\tbmeta{chapter=0, section=0, subsection=1, title=...}`
macro is also accepted. Shared course macros such as `\R`, `\norm{}`,
`\vecb{}`, and `\abs{}` live in `content/macros.tex` and are loaded by
both Pandoc and the KaTeX renderer.

The pipeline (`scripts/latex_pipeline.py`) converts each `.tex` file with
Pandoc's LaTeX reader, keeps the math raw, and renders it with KaTeX.
Semantic environments (`definition`, `theorem`, `procedure`, `example`,
`solution`, `note`, `summary`) become the existing box markup.
`\label`, `\ref`, and `\eqref` become numbered anchor links; a
build-wide label index resolves cross-page references. Unknown macros or
environments, KaTeX errors, and unresolved references fail the build with
file and line context. `\interactivefigure` and `\staticfigure` follow
the figure contract documented in `scripts/latex_pipeline.py`.

Markdown subsections with YAML front matter are still supported:

```yaml
---
chapter: 2
chapter_title: "Vectors in Space"
section: 2
section_title: "Vectors in Three Dimensions"
subsection: 1
subsection_title: "Components and Magnitude"
order: 2201          # optional; otherwise chapter/section/subsection
placeholder: true    # optional; shows a visible placeholder banner
---
```

The output HTML file uses the Markdown filename stem (for example, `02-02-01-placeholder-components-and-magnitude.md` becomes `02-02-01-placeholder-components-and-magnitude.html`), so relative links in the prose stay stable.

Math is ordinary TeX:

- Inline: `$a$` or `\(a\)`
- Display: `$$a$$` or `\[a\]`

Write `$` in prose as `\$` if needed. Fenced and inline code is left alone.

The two starter pages are clearly labeled **placeholder** sections with sample math. They are not textbook drafts.

## Setup (once)

From this directory:

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
npm install
# Playwright browsers (skip if Chromium is already installed for Playwright):
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
venv/bin/playwright install chromium
```

KaTeX is a Node dependency so the build can render math on the server and fail if an expression does not parse.

## Commands

```bash
source venv/bin/activate          # if the venv is not already active
python scripts/build.py           # write site-output/ (student site; no chapter 0)
python scripts/build.py --dev      # include chapter 0 pipeline tests
python scripts/test_latex_errors.py
python scripts/check.py           # links, math errors, screenshots
```

To preview in a browser after a build:

```bash
python -m http.server 8000 --directory site-output
```

Then open http://127.0.0.1:8000/

`scripts/check.py` takes screenshots at:

- phone: 390×844
- tablet: 820×1180
- desktop: 1280×800
- iPad (touch emulation, device scale factor 2):
  - ipad-mini-portrait: 744×1133
  - ipad-10-portrait: 820×1180
  - ipad-10-landscape: 1180×820
  - ipad-pro-13-portrait: 1032×1376
  - ipad-pro-13-landscape: 1376×1032

and writes them to `screenshots-review/<page>--<viewport>.png`.

On the iPad sizes the same script also checks that the contents drawer opens and closes by tap (when the sidebar is collapsed), that help tips open and dismiss by tap, and that chrome controls (header, TOC, breadcrumbs, prev/next, help-tip buttons) have a tap target of at least 44×44 CSS pixels. Failures fail the check.

The table of contents is a drawer below 1100px (phones and portrait iPads, including the 13-inch in portrait) and a sticky sidebar from 1100px up (iPad landscape and desktop).

## Navigation

The template includes:

- A header with the Interactive Textbook title
- Breadcrumbs (book → chapter → section → subsection)
- Previous / next subsection and previous / next section
- A table of contents sidebar that is sticky on wide screens and a drawer on smaller screens (toggle, backdrop, Escape, close button)

Help tips in the placeholder pages are buttons. They open and close with click or tap, and Escape closes them. They are keyboard- and touch-friendly. Hover styles are limited to fine pointers so an iPad tap is not consumed by a hover state.

## Hosting

The built site is static and subpath-safe: every `href`, `src`, and
`data-tb-module` is relative to the page, and `site-output/` contains real
copies of `figures/` and `figlib/` plus `.nojekyll` and `404.html`. The live
site is https://michalemccain.github.io/Calculus-III/. Details, including the
rule that future deploys need Michael's OK each time, are in `docs/hosting.md`.
