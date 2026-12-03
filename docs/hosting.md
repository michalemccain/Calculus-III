# Hosting the Interactive Textbook on GitHub Pages

The student site is a **project site** at
`https://michalemccain.github.io/Calculus-III/`. It is a folder of static
files. It does not need a server, and every asset URL is relative to the
page, so the same build works at the domain root or under a repository
subpath.

Nothing in this repository publishes itself. A deploy happens only after the
checks pass on `main` **and** Michael approves the GitHub `github-pages`
environment. The first publish of Section 13.1 was approved on December 1,
2026. Future deploys still need Michael's OK each time.

## What is committed, what is generated

Committed (source):

- `book.yaml` — title, author, and the table of contents
- `content/` — one `.tex` (or `.md`) file per subsection, plus `macros.tex`
- `templates/` — the page template
- `assets/` — theme, layout, fonts, and (from the controls worker) `tb-controls.js`
- `figures/` and `figlib/` — static figures and the figure library
- `scripts/` — `build.py`, the LaTeX pipeline, `check.py`, `test_latex_errors.py`
- `.github/workflows/pages.yml` — build, check, and (on approval) deploy
- `docs/` — this file and other project notes

Generated (never committed; listed in `.gitignore`):

- `site-output/` — the static site (`index.html`, subsection pages, `404.html`,
  `.nojekyll`, copies of `assets/`, `figures/`, and `figlib/`)
- `screenshots-review/` — check screenshots
- `venv/` and `node_modules/`

The build copies `figures/` and `figlib/` into `site-output/` as real files, not
symlinks, so a GitHub Pages artifact is self-contained.

## Enabling Pages from Actions

These steps were done for the first publish on December 1, 2026:

1. The public repository is `michalemccain/Calculus-III`. The repository
   root is this project tree (the folder that contains `book.yaml` and
   `scripts/`).
2. Pages is set to build with **GitHub Actions**.
3. The `github-pages` environment has Michael as a required reviewer, so a
   deploy job waits for a manual approval and cannot go live on its own.
4. Merge or push to `main` only when you intend to offer a deploy. The
   workflow will still run the full build and checks; the deploy job then
   waits on the environment approval. Do not approve a deploy unless
   Michael has given his OK for that publish.

## What the workflow does

`.github/workflows/pages.yml` runs on every push to `main` and on every pull
request.

On pull requests (and on `main`):

- Install Pandoc, Python and Node dependencies, and Playwright Chromium
- Cache pip, npm, and the Playwright browser download
- Run `python scripts/build.py` (the default, student build; chapter 0 is
  omitted). `python scripts/check.py` still runs chapter 0 tests through
  a `--dev` build of its own.
- Run `python scripts/test_latex_errors.py`
- Run `python scripts/check.py` (this hook also runs `scripts/check_figures.py`
  when that file is present)
- Upload `screenshots-review/` as a workflow artifact

On `main` only, and only after those checks pass:

- Upload the built `site-output/` as a Pages artifact
- Deploy with `actions/deploy-pages`, behind the `github-pages` environment

A failed check blocks the deploy job. Approving the environment is the last
gate, not a substitute for a green build.

### Desktop only

Michael decided on December 3, 2026 that the site is **desktop only**. The
checks and review screenshots run at **1280×800** only. The responsive CSS
and JavaScript (drawer, touch layouts) stay in the site but are not tested.
Before any push, run `venv/bin/python scripts/check.py` alone on the box and
confirm it exits 0; CI runs the same desktop-only script.

## Custom domain

GitHub Pages can serve the site at a custom domain (for example
`textbook.example.edu`) instead of `https://<user>.github.io/<repo>/`.

If Michael wants that later:

1. Create a DNS record as GitHub documents (an apex `A`/`ALIAS` record or a
   `www` `CNAME` pointing at the Pages host).
2. In **Settings → Pages**, add the custom domain and enable HTTPS once the
   certificate is ready.
3. Optionally have the build write a `CNAME` file into `site-output/` so the
   domain survives each deploy. That step should wait until the domain is
   chosen; this draft does not add a `CNAME`.

The pages themselves already use relative URLs, so a custom domain does not
require a second URL scheme in the template.

## Local preview

From this directory:

```bash
python scripts/build.py
python -m http.server 8000 --directory site-output
```

Chapter 0 (pipeline tests and placeholders) is not in the default build.
To include it locally, run `python scripts/build.py --dev` (or set
`TB_DEV=1`). Do not pass `--dev` in the Pages workflow.

To preview the project-subpath layout that Pages will use:

```bash
mkdir -p /tmp/ghp
cp -a site-output /tmp/ghp/textbook-test
python -m http.server 8000 --directory /tmp/ghp
```

Then open `http://127.0.0.1:8000/textbook-test/`. `scripts/check.py` already
runs this kind of subpath test (desktop, 1280×800) against a copy
of `site-output`.

## Hosting choices (from Michael, Nov 30, 2026)

- **Repository:** `Calculus-III`. It's public, so GitHub Pages is free.
- **Owner:** the GitHub account `michalemccain` (confirmed by Michael), so
  the repo is `michalemccain/Calculus-III`.
- **Address:** the default GitHub Pages address,
  `https://michalemccain.github.io/Calculus-III/`. There's no custom domain
  and no `CNAME` file. Shared links should use the repo name exactly as
  written, `Calculus-III`.
- The site uses only relative URLs, so nothing in the build hard-codes this
  path. The local subpath test serves the site under `/textbook-test/`.

## Live site (December 1, 2026)

- **Repo:** https://github.com/michalemccain/Calculus-III
- **Live URL:** https://michalemccain.github.io/Calculus-III/
- The first publish, Section 13.1 only, was approved by Michael on
  December 1, 2026 (widget answer: "Yes, create the repo and publish the
  site now").
- **Future deploys still need Michael's OK each time.** An agent's say-so
  is never approval. Do not approve a later `github-pages` environment
  deployment unless Michael has given that OK directly or as a standing
  permission he grants.
