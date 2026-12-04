#!/usr/bin/env python3
"""OpenStax importer: Calculus Volume 3, one section -> content/ch<C>/<C.S>/*.tex.

Run with a Python that has beautifulsoup4 + lxml (system python3 on the box):

    python3 scripts/openstax_import.py --section 2.2 --src <dir with 2-2.html and chapter-2.html>

Sections are listed in SECTIONS below. 2.1 was the first import; its output is
unchanged by the --section option (default 2.1).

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

# Set by configure() from --section.
CH = SEC = 0
SECTION = ""
OUT_DIR = FIG_DIR = ROOT
SECTION_URL = ""
SUBSECTIONS: list = []
INTRO_FILE = EXERCISES_FILE = ""


def configure(section: str) -> None:
    global CH, SEC, SECTION, OUT_DIR, FIG_DIR, SECTION_URL, SUBSECTIONS, INTRO_FILE, EXERCISES_FILE
    cfg = SECTIONS[section]
    SECTION = section
    CH, SEC = (int(x) for x in section.split("."))
    OUT_DIR = ROOT / "content" / f"ch{CH}" / section
    FIG_DIR = ROOT / "figures" / "openstax" / f"ch{CH}"
    SECTION_URL = f"{BASE}/books/calculus-volume-3/pages/{cfg['slug']}"
    SUBSECTIONS = cfg["subsections"]
    INTRO_FILE = f"{CH:02d}-{SEC:02d}-00-introduction.tex"
    EXERCISES_FILE = f"{CH:02d}-{SEC:02d}-{len(SUBSECTIONS) + 1:02d}-section-exercises.tex"


TEX_SPECIAL = {
    "\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#",
    "_": r"\_", "{": r"\{", "}": r"\}", "~": r"\~{}", "^": r"\^{}",
}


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
            "inline_math": 0, "images_unnumbered": [], "warnings": [],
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
        display = m.get("display") == "block"
        tex = mml.mathml_to_latex(m, display=display)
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
            return "$^{\\text{" + el.get_text() + "}}$"
        if name == "sub":
            return "$_{\\text{" + el.get_text() + "}}$"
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
        tex = mml.mathml_to_latex(m, display=True)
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
        if el.name in ("div", "span"):
            return self.blocks(el)
        self.inventory["warnings"].append(f"unhandled block <{el.name} {dt} {cls}>")
        return self.blocks(el)

    def blocks_list(self, nodes) -> str:
        out = []
        buf = []  # loose inline nodes
        for c in nodes:
            if isinstance(c, NavigableString) or (isinstance(c, Tag) and c.name in ("span", "em", "strong", "a", "math") and dtype(c) not in ("media",)):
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
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--no-download", action="store_true")
    ap.add_argument("--section", default="2.1", choices=sorted(SECTIONS))
    args = ap.parse_args()
    configure(args.section)
    slug = SECTIONS[SECTION]["slug"]
    src = Path(args.src)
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
        tok = li.find(class_="os-abstract-token").get_text(strip=True)
        content = imp.inlines(li.find(class_="os-abstract-content")).strip()
        objectives.append(f"\\item \\textbf{{{tok}}} {content}")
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
    titles = [SECTIONS[SECTION]["titles"].get(t, t) for t in titles]
    expected = [t for _, t, _ in SUBSECTIONS]
    if titles != expected:
        print("Subsection titles differ from the expected list:", titles, file=sys.stderr)
        return 2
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
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
