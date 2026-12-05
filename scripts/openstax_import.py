#!/usr/bin/env python3
"""OpenStax importer: Calculus Volume 3, any section (1.1-6.8) -> content/ch<C>/<C.S>/*.tex.

Run with a Python that has beautifulsoup4 + lxml (system python3 on the box):

    # Dry run: fetch from openstax.org into a cache, write into a temp folder, touch nothing in the repo
    python3 scripts/openstax_import.py --section 2.3 --fetch --dry-run

    # Real import into the repo (only when Michael has asked for that section), then print the book.yaml entry
    python3 scripts/openstax_import.py --section 2.3 --fetch --print-toc

    # Reproduce a published section from cached HTML (for a diff check)
    python3 scripts/openstax_import.py --section 2.2 --src <dir with 2-2.html and chapter-2.html> --out /tmp/x

Subsection pages, file names and the exercises page are derived from the
OpenStax page itself. SECTIONS below pins 2.1 and 2.2 so they keep the exact
file names already published; any other section is automatic.

It copies the main text word for word, converts MathML to LaTeX (the same
converter the OpenStax Canvas toolkit uses, scripts/openstax_mml2tex.py),
downloads every image at its original resolution from openstax.org's archive,
and writes one .tex file per subsection plus an inventory JSON for checks.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag

sys.path.insert(0, str(Path(__file__).resolve().parent))
import openstax_mml2tex as mml  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://openstax.org"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"

# Per-section settings. "subsections" is (number, title, filename) in OpenStax
# order; the importer stops if the page's subsection titles differ. "titles"
# maps an OpenStax heading (as get_text gives it) to our plain-text title when
# the heading contains math.
SECTIONS = {
    "2.1": {
        "slug": "2-1-vectors-in-the-plane",
        "subsections": [
            (1, "Vector Representation", "02-01-01-vector-representation.tex"),
            (2, "Combining Vectors", "02-01-02-combining-vectors.tex"),
            (3, "Vector Components", "02-01-03-vector-components.tex"),
            (4, "Unit Vectors", "02-01-04-unit-vectors.tex"),
            (5, "Applications of Vectors", "02-01-05-applications-of-vectors.tex"),
        ],
        "titles": {},
    },
    "2.2": {
        "slug": "2-2-vectors-in-three-dimensions",
        "subsections": [
            (1, "Three-Dimensional Coordinate Systems", "02-02-01-three-dimensional-coordinate-systems.tex"),
            (2, "Writing Equations in ℝ³", "02-02-02-writing-equations-in-r3.tex"),
            (3, "Working with Vectors in ℝ³", "02-02-03-working-with-vectors-in-r3.tex"),
        ],
        "titles": {
            "Writing Equations in ℝ 3": "Writing Equations in ℝ³",
            "Working with Vectors in ℝ 3": "Working with Vectors in ℝ³",
        },
    },
}

# Every Calculus Volume 3 section slug (from the book's table of contents).
SLUGS = {
    "1.1": "1-1-parametric-equations", "1.2": "1-2-calculus-of-parametric-curves",
    "1.3": "1-3-polar-coordinates", "1.4": "1-4-area-and-arc-length-in-polar-coordinates",
    "1.5": "1-5-conic-sections",
    "2.1": "2-1-vectors-in-the-plane", "2.2": "2-2-vectors-in-three-dimensions",
    "2.3": "2-3-the-dot-product", "2.4": "2-4-the-cross-product",
    "2.5": "2-5-equations-of-lines-and-planes-in-space", "2.6": "2-6-quadric-surfaces",
    "2.7": "2-7-cylindrical-and-spherical-coordinates",
    "3.1": "3-1-vector-valued-functions-and-space-curves", "3.2": "3-2-calculus-of-vector-valued-functions",
    "3.3": "3-3-arc-length-and-curvature", "3.4": "3-4-motion-in-space",
    "4.1": "4-1-functions-of-several-variables", "4.2": "4-2-limits-and-continuity",
    "4.3": "4-3-partial-derivatives", "4.4": "4-4-tangent-planes-and-linear-approximations",
    "4.5": "4-5-the-chain-rule", "4.6": "4-6-directional-derivatives-and-the-gradient",
    "4.7": "4-7-maxima-minima-problems", "4.8": "4-8-lagrange-multipliers",
    "5.1": "5-1-double-integrals-over-rectangular-regions", "5.2": "5-2-double-integrals-over-general-regions",
    "5.3": "5-3-double-integrals-in-polar-coordinates", "5.4": "5-4-triple-integrals",
    "5.5": "5-5-triple-integrals-in-cylindrical-and-spherical-coordinates",
    "5.6": "5-6-calculating-centers-of-mass-and-moments-of-inertia",
    "5.7": "5-7-change-of-variables-in-multiple-integrals",
    "6.1": "6-1-vector-fields", "6.2": "6-2-line-integrals", "6.3": "6-3-conservative-vector-fields",
    "6.4": "6-4-greens-theorem", "6.5": "6-5-divergence-and-curl", "6.6": "6-6-surface-integrals",
    "6.7": "6-7-stokes-theorem", "6.8": "6-8-the-divergence-theorem",
}
SUPERSCRIPTS = {"2": "²", "3": "³"}


def normalize_title(t: str) -> str:
    """OpenStax headings with math come out as 'Writing Equations in ℝ 3'; show 'ℝ³'."""
    return re.sub(r"ℝ\s*([23])\b", lambda m: "ℝ" + SUPERSCRIPTS[m.group(1)], t)


def slugify(title: str) -> str:
    t = title.replace("ℝ", "r").replace("²", "2").replace("³", "3")
    t = re.sub(r"[’']", "", t.lower())
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def auto_subsections(ch: int, sec: int, titles: list[str]) -> list[tuple[int, str, str]]:
    return [(n, t, f"{ch:02d}-{sec:02d}-{n:02d}-{slugify(t)}.tex") for n, t in enumerate(titles, 1)]


# Set by configure() from --section.
CH = SEC = 0
SECTION = ""
OUT_DIR = FIG_DIR = ROOT
SECTION_URL = ""
SUBSECTIONS: list = []
INTRO_FILE = EXERCISES_FILE = ""


def configure(section: str, out_root: Path = ROOT) -> None:
    global CH, SEC, SECTION, OUT_DIR, FIG_DIR, SECTION_URL, SUBSECTIONS, INTRO_FILE, EXERCISES_FILE
    if section not in SLUGS:
        raise SystemExit(f"Unknown section {section!r}. Calculus Volume 3 sections are 1.1-6.8.")
    cfg = SECTIONS.get(section, {})
    SECTION = section
    CH, SEC = (int(x) for x in section.split("."))
    OUT_DIR = out_root / "content" / f"ch{CH}" / section
    FIG_DIR = out_root / "figures" / "openstax" / f"ch{CH}"
    SECTION_URL = f"{BASE}/books/calculus-volume-3/pages/{SLUGS[section]}"
    SUBSECTIONS = cfg.get("subsections") or []   # filled from the page when not pinned
    INTRO_FILE = f"{CH:02d}-{SEC:02d}-00-introduction.tex"
    EXERCISES_FILE = ""  # set once the subsection count is known


def fetch_sources(src: Path) -> None:
    """Download the section page and the chapter answer key from openstax.org (cached)."""
    src.mkdir(parents=True, exist_ok=True)
    for name, url in ((f"{CH}-{SEC}.html", SECTION_URL),
                      (f"chapter-{CH}.html", f"{BASE}/books/calculus-volume-3/pages/chapter-{CH}")):
        dest = src / name
        if dest.exists() and dest.stat().st_size > 10000:
            print(f"  cached {dest}")
            continue
        print(f"  fetching {url}")
        subprocess.run(["curl", "-sSLf", "--retry", "3", "-A", UA, "-o", str(dest), url], check=True)


def toc_snippet(titles: list[str]) -> str:
    """The book.yaml entry for this section (paste under its chapter when Michael approves it)."""
    rel = f"ch{CH}/{SECTION}"
    title = SECTION_TITLE or SLUGS[SECTION].split("-", 2)[2].replace("-", " ").title()
    lines = [
        f"      - section: {SEC}", f"        title: {title}",
        "        # OpenStax: content from Calculus Volume 3 (OpenStax), CC BY-NC-SA 4.0.",
        "        source:", "          book: Calculus Volume 3",
        "          authors: Gilbert Strang and Edwin “Jed” Herman", "          publisher: OpenStax",
        f"          url: {SECTION_URL}", "          license: CC BY-NC-SA 4.0",
        "          license_url: https://creativecommons.org/licenses/by-nc-sa/4.0/",
        "        subsections:", f"          - file: {rel}/{INTRO_FILE}", "            subsection: 0",
        "            title: Introduction", "            intro: true",
    ]
    for n, t, fname in SUBSECTIONS:
        lines += [f"          - file: {rel}/{fname}", f"            subsection: {n}", f"            title: {t}"]
    n = len(SUBSECTIONS) + 1
    lines += [f"          - file: {rel}/{EXERCISES_FILE}", f"            subsection: {n}",
              f"            title: Section {SECTION} Exercises",
              "            exercises: true"]
    return "\n".join(lines)


SECTION_TITLE = ""


TEX_SPECIAL = {
    "\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#",
    "_": r"\_", "{": r"\{", "}": r"\}", "~": r"\~{}", "^": r"\^{}",
}


# Unicode that OpenStax MathML leaves inside math; KaTeX (strict) rejects it, so map it to TeX.
UNICODE_MATH = {  # (Greek letters are added below from the converter table)
    "Δ": r"\Delta", "Ω": r"\Omega", "π": r"\pi", "∇": r"\nabla", "±": r"\pm", "−": "-",
    "⋯": r"\cdots", "″": "''", "∠": r"\angle", "×": r"\times", "‖": r"\|", "•": r"\bullet",
    "\u200b": "",
}
# OpenStax note headings -> our fixed set of extra box types (see assets/tokens.css, NOTE BOXES).
NOTE_BOXES = {"Student Project": "studentproject", "Media": "media", "Problem-Solving Strategy": "strategy"}
UNICODE_MATH.update({ch: "\\" + name for ch, name in mml.GREEK.items()})
_TEXT_ARG = re.compile(r"\\text\{([^{}]*)\}")
_TEXT_SPECIALS = re.compile(r"(?<!\\)([_#%&])")


def finish_math(tex: str) -> str:
    """Make converter output safe for KaTeX and for our $...$ scanner (reusable for every section).

    - Unicode inside math / \\text{...} becomes TeX macros (fix_unicode_math);
    - _ # % & inside \\text{...} are escaped (OpenStax uses ____ blanks in matrices);
    - a trailing lone backslash (from a stripped "\\ ") is removed, since it would escape the closing $;
    - the result is trimmed.
    """
    tex = fix_unicode_math(tex)
    tex = _TEXT_ARG.sub(lambda m: "\\text{" + _TEXT_SPECIALS.sub(r"\\\1", m.group(1)) + "}", tex)
    tex = tex.strip()
    while re.search(r"(?<!\\)(?:\\\\)*\\$", tex):
        tex = tex[:-1].rstrip()
    return tex


def fix_unicode_math(tex: str) -> str:
    """\\text{v×w} -> \\text{v}\\times\\text{w}; bare characters -> macros. A no-op for clean math."""
    if not any(ch in tex for ch in UNICODE_MATH):
        return tex

    def split_text(m: re.Match) -> str:
        inner = m.group(1)
        if not any(ch in inner for ch in UNICODE_MATH):
            return m.group(0)
        out, buf = [], ""
        for ch in inner:
            if ch in UNICODE_MATH:
                if buf:
                    out.append("\\text{" + buf + "}")
                    buf = ""
                if UNICODE_MATH[ch]:
                    out.append("{" + UNICODE_MATH[ch] + "}")
            else:
                buf += ch
        if buf:
            out.append("\\text{" + buf + "}")
        return "".join(out) or "{}"

    tex = _TEXT_ARG.sub(split_text, tex)
    for ch, rep in UNICODE_MATH.items():
        if ch in tex:
            tex = tex.replace(ch, ("{" + rep + "}") if rep.startswith("\\") else rep)
    return tex


def esc(text: str) -> str:
    return "".join(TEX_SPECIAL.get(ch, ch) for ch in text)


def classes(el: Tag) -> list[str]:
    return el.get("class") or []


def dtype(el: Tag) -> str | None:
    return el.get("data-type")


class Importer:
    def __init__(self, page: Tag, answers: dict[str, Tag]):
        self.page = page
        self.answers = answers
        self.labels: dict[str, str] = {}   # OpenStax id -> our \label name
        self.images: list[dict] = []
        self.inventory = {
            "figures": [], "definitions": 0, "rules": [], "theorems": [], "examples": [],
            "checkpoints": [], "checkpoints_without_answer": [], "exercises": [],
            "exercises_with_answer": [], "exercises_without_answer": [], "equations": 0,
            "inline_math": 0, "images_unnumbered": [], "warnings": [], "tables": 0, "notes": {},
        }
        self.img_n = 0
        self._index_labels()

    # ------------------------------------------------------------ labels
    def _index_labels(self) -> None:
        for fig in self.page.find_all("div", class_="os-figure"):
            num = fig.find("span", class_="os-number").get_text(strip=True)
            self.labels[fig["id"]] = "fig-" + num.replace(".", "-")
        for ex in self.page.find_all(attrs={"data-type": "example"}):
            num = ex.find("span", class_="os-number").get_text(strip=True)
            self.labels[ex["id"]] = "ex-" + num.replace(".", "-")
        for cp in self.page.find_all("div", class_="checkpoint"):
            num = cp.find("span", class_="os-number").get_text(strip=True)
            self.labels[cp["id"]] = "cp-" + num.replace(".", "-")
        for th in self.page.find_all("div", class_="theorem"):
            num = th.find("span", class_="os-number").get_text(strip=True)
            self.labels[th["id"]] = "thm-" + num.replace(".", "-")

    # ------------------------------------------------------------ images
    def image(self, media: Tag, name: str) -> tuple[str, str]:
        img = media.find("img")
        src = img.get("data-original-src") or img.get("src")
        mt = img.get("data-media-type", "image/jpeg")
        ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/svg+xml": ".svg"}.get(mt, ".jpg")
        filename = name + ext
        alt = media.get("data-alt") or img.get("alt") or ""
        url = src if src.startswith("http") else BASE + src
        self.images.append({"file": filename, "url": url, "alt": alt, "openstax_width": img.get("width"), "openstax_height": img.get("height")})
        return filename, alt

    # ------------------------------------------------------------ inline
    def math(self, m: Tag) -> str:
        display = m.get("display") == "block" and not getattr(self, "_in_cell", False)
        tex = finish_math(mml.mathml_to_latex(m, display=display))
        if not tex:  # an empty <math/> in the OpenStax source: nothing to show, but say so
            self.inventory["warnings"].append("empty math element in the source (dropped)")
            return ""
        if display:
            self.inventory["equations"] += 1
            return "\n\\[\n" + tex + "\n\\]\n"
        self.inventory["inline_math"] += 1
        return "$" + tex + "$"

    def inline(self, el) -> str:
        if isinstance(el, NavigableString):
            if el.__class__.__name__ in ("Comment",):
                return ""
            return esc(re.sub(r"\s+", " ", str(el)))
        if not isinstance(el, Tag):
            return ""
        name = el.name
        if name == "math":
            return self.math(el)
        if name in ("em", "i"):
            return r"\emph{" + self.inlines(el) + "}"
        if name in ("strong", "b"):
            return r"\textbf{" + self.inlines(el) + "}"
        if name == "span" and dtype(el) == "term":
            inner = self.inlines(el)
            return inner if "no-emphasis" in classes(el) else r"\textbf{" + inner + "}"
        if name == "span" and dtype(el) == "newline":
            return " \\newline "
        if name == "br":
            return " \\newline "
        if name == "sup":
            return "$" + finish_math("^{\\text{" + el.get_text() + "}}") + "$"
        if name == "sub":
            return "$" + finish_math("_{\\text{" + el.get_text() + "}}") + "$"
        if name == "a":
            href = el.get("href", "")
            text = el.get_text(" ", strip=True)
            frag = href.split("#", 1)[1] if "#" in href else ""
            if frag and frag in self.labels:
                word, _, num = text.rpartition(" ")
                return f"{esc(word)} \\ref{{{self.labels[frag]}}}"
            if href.startswith("http"):
                return f"\\href{{{href}}}{{{self.inlines(el)}}}"
            if href and not href.startswith("#"):
                url = f"{BASE}/books/calculus-volume-3/pages/{href}"
                return f"\\href{{{url}}}{{{self.inlines(el)}}}"
            self.inventory["warnings"].append(f"unresolved link {href!r} ({text})")
            return self.inlines(el)
        if name == "span" and dtype(el) == "media":
            self.img_n += 1
            fname, alt = self.image(el, f"image-{CH}-{SEC}-{self.img_n}")
            self.inventory["images_unnumbered"].append(fname)
            return f"\n\n\\rasterimage{{{fname}}}{{{esc(alt)}}}\n\n"
        return self.inlines(el)

    def inlines(self, el: Tag) -> str:
        return "".join(self.inline(c) for c in el.children)


    # ------------------------------------------------------------ tables
    def cell(self, td: Tag) -> str:
        """One table cell as a single line of TeX (display math becomes inline)."""
        self._in_cell = True
        try:
            bits = []
            for c in td.children:
                if isinstance(c, Tag) and c.name in ("p", "div"):
                    bits.append(self.inlines(c) + " ")
                else:
                    bits.append(self.inline(c))
        finally:
            self._in_cell = False
        txt = "".join(bits).replace("\\newline", " ")
        return re.sub(r"\s+", " ", txt).strip()

    def table(self, t: Tag, caption: str | None = None) -> str:
        """HTML <table> -> TeX tabular (Pandoc turns it back into an HTML table; shared look in tokens.css)."""
        rows = []  # (cells as TeX, is_header)
        pending: dict[int, tuple[int, int]] = {}   # column -> (rows still covered, width)
        aligns: list[str] = []
        for tr in t.find_all("tr"):
            is_head = tr.find_parent("thead") is not None
            out, col = [], 0

            def fill():
                nonlocal col
                while col in pending and pending[col][0] > 0:
                    left, width = pending[col]
                    out.append(f"\\multicolumn{{{width}}}{{c}}{{}}" if width > 1 else "")
                    pending[col] = (left - 1, width)
                    col += width
            for td in tr.find_all(["td", "th"], recursive=False):
                fill()
                cs, rs = int(td.get("colspan", 1)), int(td.get("rowspan", 1))
                al = {"left": "l", "right": "r", "center": "c"}.get(td.get("data-align", ""), "c")
                if cs == 1 and col >= len(aligns):
                    aligns.append(al)
                body = self.cell(td)
                if rs > 1:
                    body = f"\\multirow{{{rs}}}{{*}}{{{body}}}"
                    pending[col] = (rs - 1, cs)
                if cs > 1:
                    body = f"\\multicolumn{{{cs}}}{{{al}}}{{{body}}}"
                out.append(body)
                col += cs
            fill()
            rows.append((out, is_head))
        ncols = max(sum(1 for _ in r) for r, _ in rows) if rows else 0
        spec = "".join(aligns + ["c"] * (ncols - len(aligns)))[:max(ncols, 1)]
        lines = [f"\\begin{{tabular}}{{{spec}}}"]
        last_head = max((i for i, (_, h) in enumerate(rows) if h), default=-1)
        for i, (cells, _h) in enumerate(rows):
            lines.append(" & ".join(cells) + " \\\\")
            if i == last_head:
                lines.append("\\hline")
        lines.append("\\end{tabular}")
        self.inventory["tables"] += 1
        tab = "\n".join(lines)
        if caption:
            return "\\begin{table}\n\\caption{" + caption + "}\n" + tab + "\n\\end{table}"
        return tab

    def table_block(self, div: Tag) -> str:
        """<div class="os-table"> = table + optional "Table 1.5 Title" caption below it."""
        t = div.find("table")
        cap = div.find(class_="os-caption-container")
        caption = None
        if cap is not None:
            num = cap.find(class_="os-number")
            text = cap.find(class_="os-caption")
            label = f"\\textbf{{Table {num.get_text(strip=True)}.}} " if num else ""
            caption = (label + (self.inlines(text).strip() if text else "")).strip()
        return self.table(t, caption)

    # ------------------------------------------------------------ blocks
    def para(self, p: Tag) -> str:
        text = self.inlines(p).strip()
        text = re.sub(r"^(\s*\\newline\s*)+", "", text)
        text = re.sub(r"(\s*\\newline\s*)+$", "", text)
        text = re.sub(r"[ \t]+", " ", text)
        return text

    def figure(self, div: Tag) -> str:
        num = div.find("span", class_="os-number").get_text(strip=True)
        fig_id = "fig-" + num.replace(".", "-")
        media = div.find(attrs={"data-type": "media"})
        fname, alt = self.image(media, fig_id)
        cap_el = div.find("span", class_="os-caption")
        caption = self.inlines(cap_el).strip() if cap_el else ""
        caption = re.sub(r"\s+", " ", caption)
        self.inventory["figures"].append(num)
        return f"\\rasterfigure{{{fig_id}}}{{{fname}}}{{{caption}}}{{{esc(alt)}}}"

    def listing(self, el: Tag) -> str:
        env = "enumerate" if el.name == "ol" else "itemize"
        opt = ""
        if el.name == "ol":
            t = el.get("type")
            if t == "a":
                opt = "[a.]"
            elif t == "A":
                opt = "[A.]"
            elif t == "i":
                opt = "[i.]"
        items = []
        for li in el.find_all("li", recursive=False):
            items.append("\\item " + self.blocks_or_inline(li).strip())
        return f"\\begin{{{env}}}{opt}\n" + "\n".join(items) + f"\n\\end{{{env}}}"

    def blocks_or_inline(self, el: Tag) -> str:
        if any(isinstance(c, Tag) and c.name in ("p", "div", "ol", "ul", "figure") for c in el.children):
            return self.blocks(el)
        return re.sub(r"[ \t]+", " ", self.inlines(el))

    def equation(self, div: Tag) -> str:
        m = div.find("math")
        tex = finish_math(mml.mathml_to_latex(m, display=True))
        self.inventory["equations"] += 1
        return "\\[\n" + tex + "\n\\]"

    def note_body(self, note: Tag) -> Tag:
        return note.find("div", class_="os-note-body") or note.find("section") or note

    def problem_tex(self, problem: Tag, skip_title: bool = True) -> tuple[str | None, str]:
        container = problem.find("div", class_="os-problem-container") or problem
        title = None
        parts = []
        for c in container.children:
            if isinstance(c, Tag) and c.name == "h4" and dtype(c) == "title":
                title = self.inlines(c).strip()
                continue
            parts.append(c)
        return title, self.blocks_list(parts)

    def solution_tex(self, sol: Tag) -> str:
        cont = sol.find("div", class_="os-solution-container") or sol
        return self.blocks(cont)

    def example(self, div: Tag) -> str:
        num = div.find("span", class_="os-number").get_text(strip=True)
        ex = div.find(attrs={"data-type": "exercise"})
        title, problem = self.problem_tex(ex.find(attrs={"data-type": "problem"}))
        sol = ex.find(attrs={"data-type": "solution"})
        sol_tex = self.solution_tex(sol) if sol else ""
        self.inventory["examples"].append({"number": num, "title": title, "has_solution": bool(sol)})
        opt = f"[{title}]" if title else ""
        out = [f"\\begin{{example}}{opt}", f"\\boxnumber{{{num}}}", f"\\label{{{self.labels[div['id']]}}}", problem]
        if sol_tex:
            out += ["\\begin{solution}", sol_tex, "\\end{solution}"]
        out.append("\\end{example}")
        return "\n".join(out)

    def checkpoint(self, div: Tag) -> str:
        num = div.find("span", class_="os-number").get_text(strip=True)
        ex = div.find(attrs={"data-type": "exercise"})
        _t, problem = self.problem_tex(ex.find(attrs={"data-type": "problem"}))
        answer = self.answers.get(ex["id"])
        out = ["\\begin{exercise}", "\\boxname{Checkpoint}", f"\\boxnumber{{{num}}}",
               f"\\label{{{self.labels[div['id']]}}}", problem]
        if answer is not None:
            out += ["\\begin{solution}", self.solution_tex(answer), "\\end{solution}"]
        else:
            self.inventory["checkpoints_without_answer"].append(num)
        out.append("\\end{exercise}")
        self.inventory["checkpoints"].append(num)
        return "\n".join(out)

    def section_exercise(self, div: Tag) -> str:
        problem = div.find(attrs={"data-type": "problem"})
        num = problem.find(class_="os-number").get_text(strip=True)
        _t, body = self.problem_tex(problem)
        answer = self.answers.get(div["id"])
        out = ["\\begin{exercise}", f"\\boxnumber{{{num}}}", f"\\label{{exr-{CH}-{SEC}-{num}}}", body]
        if answer is not None:
            out += ["\\begin{solution}", self.solution_tex(answer), "\\end{solution}"]
            self.inventory["exercises_with_answer"].append(num)
        else:
            self.inventory["exercises_without_answer"].append(num)
        out.append("\\end{exercise}")
        self.inventory["exercises"].append(num)
        return "\n".join(out)

    def note(self, div: Tag) -> str:
        cls = classes(div)
        if "checkpoint" in cls:
            return self.checkpoint(div)
        header = div.find("header")
        head_text = header.get_text(" ", strip=True) if header else ""
        body = self.note_body(div)
        if "theorem" in cls:
            num = div.find("span", class_="os-number").get_text(strip=True)
            sub = body.find("h4", class_="os-subtitle")
            title = self.inlines(sub).strip() if sub else None
            parts = [c for c in body.children if c is not sub]
            self.inventory["theorems"].append(num)
            opt = f"[{title}]" if title else ""
            return "\n".join([f"\\begin{{theorem}}{opt}", f"\\boxnumber{{{num}}}",
                              f"\\label{{{self.labels[div['id']]}}}", self.blocks_list(parts), "\\end{theorem}"])
        if head_text == "Definition":
            self.inventory["definitions"] += 1
            return "\n".join(["\\begin{definition}", "\\boxnumber{}", self.blocks(body), "\\end{definition}"])
        if head_text.startswith("Rule:"):
            title = head_text.split(":", 1)[1].strip()
            self.inventory["rules"].append(title)
            return "\n".join([f"\\begin{{theorem}}[{esc(title)}]", "\\boxname{Rule:}", "\\boxnumber{}",
                              self.blocks(body), "\\end{theorem}"])
        box = NOTE_BOXES.get(head_text)
        if box:
            sub = body.find("h4", class_="os-subtitle")
            title = self.inlines(sub).strip() if sub else None
            parts = [c for c in body.children if c is not sub]
            self.inventory["notes"][box] = self.inventory["notes"].get(box, 0) + 1
            opt = f"[{title}]" if title else ""
            return "\n".join([f"\\begin{{{box}}}{opt}", "\\boxnumber{}", self.blocks_list(parts), f"\\end{{{box}}}"])
        self.inventory["warnings"].append(f"unhandled note {head_text!r}")
        return self.blocks(body)

    def block(self, el) -> str:
        if isinstance(el, NavigableString):
            t = str(el).strip()
            return esc(t) if t else ""
        if not isinstance(el, Tag):
            return ""
        dt = dtype(el)
        cls = classes(el)
        if el.name == "p":
            return self.para(el)
        if el.name in ("ol", "ul"):
            return self.listing(el)
        if dt == "equation":
            return self.equation(el)
        if el.name == "div" and "os-figure" in cls:
            return self.figure(el)
        if dt == "note":
            return self.note(el)
        if dt == "example":
            return self.example(el)
        if dt == "exercise":
            return self.section_exercise(el)
        if el.name == "section":
            title_el = el.find(["h3", "h4"], attrs={"data-type": "title"}, recursive=False)
            rest = [c for c in el.children if c is not title_el]
            head = f"\\subsection*{{{self.inlines(title_el).strip()}}}\n\n" if title_el else ""
            return head + self.blocks_list(rest)
        if el.name in ("header",):
            return ""
        if dt == "media":
            return self.inline(el).strip()
        if el.name == "math":
            return self.math(el).strip()
        if el.name == "div" and "os-table" in cls and el.find("table"):
            return self.table_block(el)
        if el.name == "table":
            return self.table(el)
        if el.name in ("div", "span"):
            return self.blocks(el)
        self.inventory["warnings"].append(f"unhandled block <{el.name} {dt} {cls}>")
        return self.blocks(el)

    def blocks_list(self, nodes) -> str:
        out = []
        buf = []  # loose inline nodes
        for c in nodes:
            if isinstance(c, NavigableString) or (isinstance(c, Tag) and c.name in ("span", "em", "strong", "a", "math", "sub", "sup", "i", "b") and dtype(c) not in ("media",)):
                buf.append(c)
                continue
            if buf:
                t = "".join(self.inline(b) for b in buf).strip()
                if t:
                    out.append(t)
                buf = []
            b = self.block(c)
            if b.strip():
                out.append(b.strip())
        if buf:
            t = "".join(self.inline(b) for b in buf).strip()
            if t:
                out.append(t)
        return "\n\n".join(out)

    def blocks(self, el: Tag) -> str:
        return self.blocks_list(list(el.children))


def header(sub: int, title: str) -> str:
    return f"%---\n% chapter: {CH}\n% section: {SEC}\n% subsection: {sub}\n% title: {title}\n%---\n" \
           f"% Source: OpenStax Calculus Volume 3, section {SECTION}, {SECTION_URL}\n" \
           f"% CC BY-NC-SA 4.0. Imported word for word by scripts/openstax_import.py; do not hand-edit.\n\n"


def main() -> int:
    global EXERCISES_FILE, SUBSECTIONS, SECTION_TITLE
    ap = argparse.ArgumentParser(description="Import one OpenStax Calculus Volume 3 section.")
    ap.add_argument("--section", required=True, help="e.g. 2.3 (any of 1.1-6.8)")
    ap.add_argument("--src", default="/tmp/openstax-cache", help="folder with <C>-<S>.html and chapter-<C>.html (default: /tmp/openstax-cache)")
    ap.add_argument("--fetch", action="store_true", help="download missing source pages from openstax.org into --src")
    ap.add_argument("--out", default=None, help="write content/ and figures/ under this folder instead of the repo")
    ap.add_argument("--dry-run", action="store_true", help="write into a new temp folder (implies --out); the repo is not touched")
    ap.add_argument("--print-toc", action="store_true", help="print the book.yaml entry for this section")
    ap.add_argument("--no-download", action="store_true", help="do not download figure images")
    args = ap.parse_args()
    if args.dry_run and not args.out:
        import tempfile
        args.out = tempfile.mkdtemp(prefix=f"openstax-{args.section}-dryrun-")
    out_root = Path(args.out).resolve() if args.out else ROOT
    configure(args.section, out_root)
    slug = SLUGS[SECTION]
    src = Path(args.src)
    if args.fetch:
        fetch_sources(src)
    soup = BeautifulSoup((src / f"{CH}-{SEC}.html").read_text(encoding="utf-8"), "lxml")
    page = soup.find(attrs={"data-type": "page"})
    ak = BeautifulSoup((src / f"chapter-{CH}.html").read_text(encoding="utf-8"), "lxml")
    answers = {}
    for sol in ak.find_all(attrs={"data-type": "solution"}):
        a = sol.find("a", class_="os-number")
        if a is not None and a.get("data-page-slug") == slug:
            answers[sol["id"][: -len("-solution")]] = sol
    imp = Importer(page, answers)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    FIG_DIR.mkdir(parents=True, exist_ok=True)

    # Landing page: learning objectives, intro paragraphs, intro Definition.
    abstract = page.find(attrs={"data-type": "abstract"})
    objectives = []
    for li in abstract.find_all("li"):
        # Omit OpenStax abstract tokens such as "2.1.1". They look like
        # subsection numbers and are confusing next to 2.1.1, 2.1.2, …
        # Learning Objectives stay a bulleted itemize list, not enumerate.
        content = imp.inlines(li.find(class_="os-abstract-content")).strip()
        objectives.append(f"\\item {content}")
    intro_nodes = []
    for c in page.children:
        if isinstance(c, Tag) and c.name == "section":
            break
        if isinstance(c, Tag) and (dtype(c) in ("document-title", "abstract")):
            continue
        intro_nodes.append(c)
    intro = header(0, "Introduction")
    intro += "\\section*{Learning Objectives}\n\n\\begin{itemize}\n" + "\n".join(objectives) + "\n\\end{itemize}\n\n"
    intro += imp.blocks_list(intro_nodes) + "\n"
    (OUT_DIR / INTRO_FILE).write_text(intro, encoding="utf-8")

    sections = page.find_all("section", recursive=False)
    titles = [s.find("h3", attrs={"data-type": "title"}, recursive=False).get_text(" ", strip=True) for s in sections]
    pins = SECTIONS.get(SECTION, {}).get("titles", {})
    titles = [pins.get(t, normalize_title(t)) for t in titles]
    auto = auto_subsections(CH, SEC, titles)
    if SUBSECTIONS:
        expected = [t for _, t, _ in SUBSECTIONS]
        if titles != expected:
            print("Subsection titles differ from the pinned list:", titles, file=sys.stderr)
            return 2
        if auto != SUBSECTIONS:
            print("  note: pinned file names differ from the automatic ones; keeping the pinned names")
    else:
        SUBSECTIONS = auto
    EXERCISES_FILE = f"{CH:02d}-{SEC:02d}-{len(SUBSECTIONS) + 1:02d}-section-exercises.tex"
    doc_title = page.find(attrs={"data-type": "document-title"})
    if doc_title is not None:
        SECTION_TITLE = re.sub(r"^\s*\d+\.\d+\s*", "", doc_title.get_text(" ", strip=True))
    for (n, title, fname), sec in zip(SUBSECTIONS, sections):
        title_el = sec.find("h3", attrs={"data-type": "title"}, recursive=False)
        nodes = [c for c in sec.children if c is not title_el]
        (OUT_DIR / fname).write_text(header(n, title) + imp.blocks_list(nodes) + "\n", encoding="utf-8")

    eos = page.find(class_="os-section-exercises-container")
    ex_sec = eos.find("section", class_="section-exercises")
    (OUT_DIR / EXERCISES_FILE).write_text(header(len(SUBSECTIONS) + 1, f"Section {SECTION} Exercises") + imp.blocks(ex_sec) + "\n", encoding="utf-8")

    # Images at original resolution.
    if not args.no_download:
        for im in imp.images:
            dest = FIG_DIR / im["file"]
            if not dest.exists():
                subprocess.run(["curl", "-sSLf", "--retry", "3", "-A", UA, "-o", str(dest), im["url"]], check=True)
    inv = dict(imp.inventory)
    inv["subsections"] = titles
    inv["images"] = imp.images
    inv["answers_found"] = len(answers)
    inv["unmapped_mathml"] = sorted(mml.UNMAPPED)
    (OUT_DIR / "openstax-inventory.json").write_text(json.dumps(inv, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in inv.items()}, indent=1))
    print(f"Wrote {SECTION} ({len(SUBSECTIONS)} subsections + intro + exercises) to {OUT_DIR}")
    print(f"Figures: {FIG_DIR}")
    if args.dry_run:
        print("DRY RUN: nothing in the repository was changed.")
    if args.print_toc or args.dry_run:
        print("\nbook.yaml entry (add under its chapter only when Michael asks for this section):\n")
        print(toc_snippet(titles))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
