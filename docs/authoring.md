# Authoring sections for the Interactive Textbook

This is the contract for LaTeX section files in `content/`. The Site Builder
owns the build, `book.yaml`, `content/macros.tex`, and the generated site.
The Interactive Textbook Writer drafts section files; this document is the
reference for what those files may contain.

The site is local-only until it is published on purpose. Do not add a
preamble, and do not put styling in the source.

## File headers

Every `.tex` section file must start with a `%---` header that names the
chapter, section, subsection, and title:

```tex
%---
% chapter: 13
% section: 1
% subsection: 1
% title: Basic Vector Operations
%---
```

The numbers in the header must match the `book.yaml` entry for that file, or
the build fails. The displayed title in the table of contents and page
heading comes from `book.yaml`, not from the header `title` field. Do not
include a LaTeX preamble (`\documentclass`, `\begin{document}`, packages).
The pipeline reads the body after the header.

## Folders and file names

`book.yaml` lists file paths relative to `content/`. Keep a section's files
together in a folder named for the chapter and section:

```text
content/ch13/13.1/13-01-01-basic-vector-operations.tex
```

The suggested name is `CC-SS-NN-slug.tex` (two-digit chapter, section, and
subsection, then a short slug). Output pages are `site-output/<filename-stem>.html`,
so stems must be unique across the whole book.

`content/macros.tex` and `content/glossary.yaml` are not section files.

## Order comes only from `book.yaml`

The sidebar, breadcrumbs, toolbar arrows, and previous/next links follow the
`toc:` list in `book.yaml`. The Site Builder maintains that file. Adding a
`.tex` file under `content/` does not put it in the book.

A `.tex` or `.md` file that is not listed in the toc is treated as a draft:
the build prints a warning and continues. A toc entry that points at a
missing file fails the build. Empty sections (no subsections yet) still
appear in the contents as unlinked “coming soon” entries.

Do not add a section's subsection files to `book.yaml` until the Site Builder
is ready to include them.

## Macros

Course macros live only in `content/macros.tex`. Section files may use those
macros (`\R`, `\norm{}`, `\vecb{}`, `\abs{}`, and any later additions). They
may not define new ones: `\newcommand`, `\renewcommand`, and
`\providecommand` in a section file fail the build. If a new macro is
needed, ask the Site Builder to add it to `macros.tex`.

## Glossary terms

Use two arguments:

```tex
\term{magnitude}{magnitude}
\term{unit-vector}{unit vector}
```

The first argument is a key in `content/glossary.yaml`. The second argument
is the display text in the sentence (it may contain math). The build wraps
the display text in a bold `<dfn class="term">` and a button that opens a
popup with the glossary term and definition. The popup opens from a tap or
from the keyboard (Enter or Space), and it closes with Escape or a tap
outside. A missing key fails the build, with the file and line.

A glossary entry looks like:

```yaml
magnitude:
  term: "magnitude"
  definition: "The magnitude of a vector $\\vecb{v}$ is $\\norm{\\vecb{v}}$. ..."
```

Definitions are original wording for this book. They may contain `$math$` and
course macros; they are rendered with the same Pandoc and KaTeX pipeline as
the section body. Do not put `\term` inside a definition.

The build writes `site-output/terms.json` and a `glossary.html` page, which
is linked from the footer of the contents.

The older one-argument form `\term{key}` is not supported and will fail.

## Environments

The primary boxes are:

| Environment | How it displays | Notes |
| --- | --- | --- |
| `definition` | Definition C.S.N | Numbered in the section, independently of other box types. Card style (label bar, left accent bar), always open, no Show button. |
| `theorem` | Theorem C.S.N | Same numbering rule. |
| `procedure` | Procedure C.S.N | Same numbering rule. |
| `example` | Example C.S.N | Card style. The problem shows; the solution sits behind a **Show / Hide** button (collapsed by default). The `solution` may be inside the example or directly after it. An optional `approach` becomes a green “How to Approach” callout (see below). |
| `note` | Note | Collapsible, not numbered. |
| `exercise` | Exercise C.S.N | Card style (blue family, distinct from Example). The problem shows; a `solution` sits behind a **Show Solution / Hide Solution** button and is headed **Answer**. With no solution, the same header appears and there is no button. Mark a technology problem with the optional flag `[tech]`. |
| `checkpoint` | Quick Check C.S.N | Hydrated by the Quick Check engine. Numbered in the section and labelable as `cp:`. |

Each numbered box may take an optional title in brackets and a `\label`.
Titles may contain `$math$`; they are rendered with the same macros and
KaTeX pipeline as the body:

```tex
\begin{definition}[Length of a vector]
\label{def:length}
...
\end{definition}
```

`exercise` labels commonly use the `ex:` or `exr:` prefix, for example
`\label{exr:13-1-1}`. Any unique label name still works. `\ref{exr:13-1-1}`
prints the exercise number.

A technology exercise gets a blue “T” badge before the exercise label.
Use the optional flag `[tech]`, alone or with a title:

```tex
\begin{exercise}[tech]
\label{exr:13-1-tech}
...
\end{exercise}

\begin{exercise}[tech, Using a solver]
...
\end{exercise}
```

### Quick Check (`checkpoint`)

Quick Checks use the `checkpoint` environment and display as
“Quick Check C.S.N”. The official answer, hints, and explanations stay in
a `data-checkpoint` JSON attribute (that payload is unchanged). The build
also emits server-rendered `<template class="checkpoint__hint">` and
`<template class="checkpoint__explanation">` (KaTeX already applied) and
a page-level `<script type="application/json" id="tb-tex-macros">` with
the macros from `content/macros.tex`. `assets/tb-questions.js` hydrates
the box at runtime and replaces the “Interactive answer checking coming
soon” note with the answer field and buttons. That attribute name and the
box classes below are a stable contract; they should not be renamed.

The built HTML is:

- `section.checkpoint`, with `id` from the `\label` when one is present
- `data-checkpoint` — JSON object (HTML-escaped in the attribute)
- `h3.checkpoint__heading` containing `span.env-label.env-label--checkpoint`
  with the text `Quick Check C.S.N`
- `div.checkpoint__prompt` — the prompt, with math already rendered
- `ul.checkpoint__choices > li` — choice text only, when the question has
  choices; the correct choice is not marked in the visible markup
- `p.checkpoint__soon` — the “Interactive answer checking coming soon”
  fallback, removed once the engine hydrates the box
- `template.checkpoint__hint` and `template.checkpoint__explanation` —
  server-rendered hint and explanation, when those commands are present

JSON keys that may appear: `type`, `answer`, `tol`, `reltol`, `vars`,
`domain`, `multi` (boolean), `choices` (an array of `{text, correct}`),
`hint`, and `explanation`. The official answer and the `correct` flags live
only in this JSON.

Supported option keys in the TeX source: `type`, `answer`, `tol`, `reltol`, `vars`,
`domain`, and `multi`. An unknown key fails the build. Inner commands
are `\hint{...}`, `\explanation{...}`, `\choice{...}`, and
`\choice*{...}` (the starred form marks the correct choice in the JSON
only). Labels commonly use the `cp:` prefix:

```tex
\begin{checkpoint}[type=numeric, answer={sqrt(29)}, tol=0.001]
\label{cp:13-1-magnitude}
Let $\vecb{w} = \langle 2, -5 \rangle$. Find $\norm{\vecb{w}}$.
\hint{Square the components, add, and take the square root.}
\explanation{$\norm{\vecb{w}} = \sqrt{29}$.}
\end{checkpoint}

\begin{checkpoint}[type=mc, multi=true]
\choice{A distractor}
\choice*{The correct choice}
\end{checkpoint}
```

Do not use a `quickcheck` environment; that name is not recognized.

These two environments are also supported, but they are low priority and not
polished:

- `tip` — an unnumbered help-tip box. An optional title in brackets becomes
  the trigger label; otherwise the label is “Tip”.
- `summary` — a numbered Summary C.S.N box.

`solution` is only a collapsible block (inside or after an example or
exercise), not a numbered environment of its own. In an example it is the
content behind the Show button; in an exercise it is the content behind the Show Solution button.

### Example cards: Show / Hide and “How to Approach”

An example renders as a card: a gray-blue label bar (“Example 13.1.4” on the
left, a blue **Show ▸** button on the right), the title and problem, and a
hidden panel that opens to a divider, an optional **How to Approach** callout,
a **Solution** heading, and the worked solution with its figures. The button
is a real `<button>` (`aria-expanded`, `aria-controls`, 44 px target). The
solution is in the HTML, hidden, so figures, Quick Checks and help tips inside
start when it opens. In print the solution is expanded and the button is
hidden; without JavaScript it is simply shown.

Write the approach as its own environment inside the example, before or inside
the solution:

```tex
\begin{example}[Magnitude]
Find $\|\mathbf{u}\|$ for $\mathbf{u}=\langle 3,4\rangle$.
\begin{approach}
Square each component, add, then take the square root.
\end{approach}
\begin{solution}
$\|\mathbf{u}\|=\sqrt{3^2+4^2}=5$.
\end{solution}
\end{example}
```

No 13.1 example uses `approach` yet, so no callout appears there. An example
with neither `approach` nor `solution` renders as a plain card with no button.
All colors, sizes and timing for the cards are the `--color-card-*`,
`--card-*` and `--color-approach-*` tokens in `assets/theme.css`.

Standard lists and text environments (`enumerate`, `itemize`, `center`,
`quote`, `verbatim`, `table`, `tabular`, and the usual paragraph commands)
are passed through to Pandoc. Table captions use the table typography from
the style brief (13 px bold Arial-equivalent, teal `#009883`); rules are
the 2 px gray `#D9D9D9` token.

## Math

The pipeline accepts `$...$`, `\(...\)`, `\[...\]`, `$$...$$`, and the
numbered or unnumbered display environments `equation`, `align`, `gather`,
and their `*` forms. `aligned` and `cases` may appear inside a display.
A custom `\tag{...}` is allowed on a numbered equation.

Course macros are sent to KaTeX (`throwOnError` is on), so a typo in math
fails the build.

## Labels, references, and numbering

Use `\label{...}` on headings, boxes, equations, and figures. `\ref{name}`
prints the number only (for example `13.1.1`). `\eqref{name}` prints the
number in parentheses (for example `(13.1.1)`). References work across
pages.

Numbering is per section, and box types have independent counters, so
Definition 13.1.1 and Theorem 13.1.1 can both exist. Equations have their
own counter, and exercises have their own counter.

Unresolved `\ref` or `\eqref` fails the build, with the file and line.

## Figures

```tex
\interactivefigure{fig-13-1-1}{Caption text}
\staticfigure{fig-13-1-1}{Caption text}{Accessible description}
```

The id must be `fig-C-S-N` (chapter, section, figure number). Interactive
modules live at `figures/interactive/chC/fig-C-S-N.js`. A missing module is
a warning only while the controls library is still being written. Static
figures use an SVG (inlined at build time) plus a PNG fallback under
`figures/static/chC/`.

Do not invent figure markup by hand; use these two macros. Captions may
contain `$math$` and are rendered with the same KaTeX pipeline as titles.

## No inline styling

Do not put HTML `style=` attributes, raw CSS, or hard-coded colors in a
section file. All visual tokens live in `assets/theme.css`. The checker
fails the build if the output HTML contains `style=` (except math, which
the build hoists into `generated-layout.css`) or if CSS other than
`theme.css` contains hard-coded colors.

## What fails the build

- A toc entry for a missing file, a duplicate toc path, or two files that
  share the same filename stem.
- A `%---` header that is missing, or whose chapter, section, or subsection
  number does not match `book.yaml`.
- `\newcommand`, `\renewcommand`, `\providecommand`, `\documentclass`, or
  `\begin{document}` in a section file.
- An unknown macro or an unknown environment.
- A missing glossary key, or a `\term` that does not have two arguments.
- An unknown `checkpoint` option key.
- An unresolved `\ref` or `\eqref`.
- A figure id that is not of the form `fig-C-S-N`.
- KaTeX errors (`throwOnError`).
- `style=` in the output HTML, or hard-coded colors outside `theme.css`.

Warnings that do not fail the build include unlisted draft files, a
missing or broken interactive figure module, and (outside chapter 0) a
missing static SVG. Those figures render a visible placeholder in the
themed frame that reads “Figure C.S.N, interactive figure in progress”,
plus the caption. A missing static SVG in chapter 0 still fails the build.

Chapter 0 (the LaTeX pipeline test page and the placeholder pages) is
dev-only. The default build, and the GitHub Pages workflow, omit it from
the site, the sidebar TOC, and previous/next links, so 13.1.1 has no
previous subsection. Include it with `python scripts/build.py --dev` or
by setting `TB_DEV=1`. `python scripts/check.py` still runs the chapter 0
tests; it does so against a private `--dev` build, not the student site.

To preview locally:

```bash
python scripts/build.py
python scripts/check.py
python scripts/test_latex_errors.py
# Include chapter 0 (pipeline tests) in a local preview:
python scripts/build.py --dev
```
