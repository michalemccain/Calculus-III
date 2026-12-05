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
   workflow will still run the build and the quick check; the deploy job then
   waits on the environment approval. Do not approve a deploy unless
   Michael has given his OK for that publish.

## What the workflow does

`.github/workflows/pages.yml` runs on every push to `main` and on every pull
request.

On pull requests (and on `main`):

- Install Pandoc, Python and Node dependencies, and Playwright Chromium
- Cache pip, npm, and the Playwright browser download
- Run `python scripts/build.py` (the default, student build; chapter 0 is
  omitted).
- Run `python scripts/test_latex_errors.py`
- Run `python scripts/check.py --quick --base-ref <base>` (the quick check,
  described below). The checkout fetches full history so the quick check can
  diff against the base commit.
- Upload `screenshots-review/` as a workflow artifact (the quick check writes
  no screenshots, so this step only warns)

On `main` only, and only after those checks pass:

- Upload the built `site-output/` as a Pages artifact
- Deploy with `actions/deploy-pages`, behind the `github-pages` environment

A failed check blocks the deploy job. Approving the environment is the last
gate, not a substitute for a green build.

### Desktop only

Michael decided on December 3, 2026 that the site is **desktop only**. The
checks and review screenshots run at **1280×800** only. The responsive CSS
and JavaScript (drawer, touch layouts) stay in the site but are not tested.


### Quick check in CI, full check before bigger releases

Michael decided on December 3, 2026 (card answer, 10:47 AM PT) that **CI runs
the quick check** and that he runs the **full check** himself before bigger
releases.

- **CI:** `python scripts/check.py --quick --base-ref <base>`, where the base
  is the previous commit on a push, or the target branch on a pull request.
- **Local, before bigger releases:** `venv/bin/python scripts/check.py` (the
  same as `--full`), run alone on the box. It must exit 0. It is slower
  (about 6 minutes locally against about 2 minutes for quick) and it writes
  the review screenshots.
- For small changes, `venv/bin/python scripts/check.py --quick` is enough
  locally too. Add `--screenshots` to also write screenshots, and
  `--figures full` to force the full figure tests.

What `--quick` runs: the build, links and 404s, KaTeX and math errors,
hard-coded colors and root-absolute URLs, a console-error load of every page,
the sidebar, Show/Hide boxes, help tips, collapsibles, tap targets, Quick
Checks on the built pages, the subpath test, and a light figure smoke test
(each figure must mount and paint at a real size).

What `--quick` skips:

- The chapter 0 dev build and its test pages, so the Example 0.0.3 fixture
  (a figure, Quick Check and help tip inside a hidden solution) is not run.
- The full interactive-figure tests (control clicking, keyboard, reset,
  44px targets, the controls-demo, lifecycle, figlib/WebGL, latex page and
  features batteries). They still run **only where figure sources changed**:
  a changed figure module or a page using interactive figures runs the 13.x
  figure test on those pages, and a change to shared figure code (`figlib/`,
  `assets/controls/`, `assets/tb-controls.js`, `assets/textbook.js`,
  `harness/`, `templates/`, `scripts/check_figures.py`) runs the whole battery.
  If the diff cannot be read, the whole battery runs.
- Full-page screenshots (unless `--screenshots`).
- The Quick Check engine unit tests and the harness questions demo.
- The Show/Hide open-and-close round trip on boxes that hold no figure (they
  still get the collapsed-state, label, aria and 44px checks; the round trip
  runs on the first box of each page and on every box with a figure).

So a green CI run is not a full release check. Run the full check before a
bigger release.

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

## Preview site (December 4, 2026)

- **Preview repo:** https://github.com/michalemccain/Calculus-III-preview (public, GitHub Pages
  from its `gh-pages` branch, noindex + robots.txt Disallow).
- **Latest preview:** https://michalemccain.github.io/Calculus-III-preview/latest/ — one permanent
  address, replaced on every push to a branch other than `main`. The preview root
  (`https://michalemccain.github.io/Calculus-III-preview/`) redirects there. Old per-branch
  `/b/<branch>/` snapshots are removed on each publish.
- **How:** `.github/workflows/preview.yml` runs on every push to a branch other than `main`:
  `build.py --preview` (Latest preview banner with Pacific build time and what's new versus
  `main`, noindex, draft sections and the figure gallery included), then
  `scripts/publish_preview.sh` force-pushes one orphan commit to the preview repo with the
  SSH deploy key stored as the `PREVIEW_DEPLOY_KEY` secret (write access to the preview repo only).
  One concurrency group (`preview-publish`) keeps publishes from racing.
- **Box fallback:** `scripts/preview.sh` builds locally and publishes with the box's GitHub login.
- Branch pushes also run the normal build + quick check in `pages.yml`; only `main` can deploy,
  and only after Michael approves the `github-pages` environment.
