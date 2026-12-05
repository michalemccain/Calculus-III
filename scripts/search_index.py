"""Build the client-side search index (search-index.json) from rendered page HTML.

One record per subsection page, plus finer records for the blocks a reader can
jump to: headings, definitions, theorems, examples, notes and figure captions,
and glossary terms. The extractor reads the HTML the build already produced
(standard library only), so it sees exactly what the reader sees.

Record keys are short to keep the file small (it is served gzipped):
  t  title                      b  breadcrumb, e.g. "Section 2.1 · Vectors in the Plane"
  u  url, relative to the site root, with #anchor where the block has one
  y  type code: S section/heading, D definition, T theorem, E example,
     F figure, N note, M glossary term
  x  plain text used for matching and for the result snippet
  e  1-2 display equations as LaTeX source (rendered with KaTeX in the dialog)
  d  1 when the page is a draft (only ever present in --preview builds)

Blocks without an id get one injected into the page HTML (sx-<type>-<n>) so a
result can link straight to them. Exercises and Checkpoints are not indexed
(there are thousands; the sections that contain them are).
"""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

# Text limits (characters) keep the index small.
LIMIT_PAGE = 360
LIMIT_BLOCK = 400
LIMIT_EXAMPLE = 300
LIMIT_SOLUTION = 110
LIMIT_FIGURE = 110
BLOCKISH = {"p", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "td", "th", "br",
            "section", "aside", "figure", "figcaption", "table", "blockquote", "dd", "dt"}
MAX_EQUATIONS = 2
MAX_EQUATION_CHARS = 300

BOX_TYPES = {
    "definition": "D",
    "theorem": "T",
    "example": "E",
    "media": "N",
    "studentproject": "N",
    "strategy": "N",
}
SKIP_HEADINGS = {"learning objectives", "media", "key terms", "key equations", "key concepts"}

_SYMBOLS = {
    "langle": "⟨", "rangle": "⟩", "cdot": "·", "times": "×", "infty": "∞", "pi": "π", "theta": "θ",
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "Delta": "Δ", "lambda": "λ", "mu": "μ",
    "phi": "φ", "varphi": "φ", "rho": "ρ", "sigma": "σ", "omega": "ω", "Omega": "Ω", "epsilon": "ε",
    "le": "≤", "leq": "≤", "ge": "≥", "geq": "≥", "ne": "≠", "neq": "≠", "to": "→", "int": "∫",
    "iint": "∬", "iiint": "∭", "oint": "∮", "sum": "∑", "partial": "∂", "nabla": "∇", "pm": "±",
    "approx": "≈", "sqrt": "√", "perp": "⊥", "parallel": "∥", "in": "∈", "circ": "°", "ldots": "…",
    "cdots": "…", "dots": "…",
}
_SPACED = {"cdot", "times", "pm", "le", "leq", "ge", "geq", "ne", "neq", "to", "approx", "in", "perp", "parallel"}
_FUNCS = {"sin", "cos", "tan", "sec", "csc", "cot", "ln", "log", "exp", "lim", "det", "max", "min",
          "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "proj", "comp", "div", "curl", "grad"}
_STYLE = re.compile(
    r"\\(?:text|textbf|textit|mathbf|mathrm|mathit|mathsf|mathbb|mathcal|operatorname|vec|hat|bar|overline|"
    r"boldsymbol|mathop|left|right|big|Big|bigg|displaystyle)\s*\{([^{}]*)\}")
_FRAC = re.compile(r"\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}")


def de_tex(tex: str) -> str:
    """Rough plain-text reading of a LaTeX snippet, for matching and snippets only."""
    s = tex
    for _ in range(4):
        s2 = _STYLE.sub(r"\1", s)
        s2 = _FRAC.sub(r"\1/\2", s2)
        if s2 == s:
            break
        s = s2
    s = re.sub(r"\\(?:left|right|big|Big|bigg|displaystyle|quad|qquad)\b\.?", " ", s)
    s = re.sub(r"\\[,;:! ]", " ", s)

    def cmd(m: re.Match) -> str:
        name = m.group(1)
        if name in _SPACED:
            return " " + _SYMBOLS[name] + " "
        if name in _SYMBOLS:
            return _SYMBOLS[name]
        if name in _FUNCS:
            return name + " "
        return ""

    s = re.sub(r"\\([A-Za-z]+) ?", cmd, s)
    s = re.sub(r"_\{?([^{}\s]*)\}?", r"\1", s)
    s = re.sub(r"\^\{?([^{}\s]*)\}?", r"^\1", s)
    s = s.replace("{", "").replace("}", "").replace("\\", " ")
    return re.sub(r"\s+", " ", s).strip()


def compact_tex(tex: str) -> str:
    """Shrink display-equation source without changing what KaTeX draws."""
    s = squash(tex)
    s = re.sub(r"\\mathbf\{\\text\{([^{}]*)\}\}", r"\\mathbf{\1}", s)
    s = re.sub(r"\s*(\\,|&|=|\+|,)\s*", r"\1", s)
    s = re.sub(r"\s*\\\\\s*", r"\\\\", s)
    return s


def squash(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\u200b", "")).strip()


def clip(text: str, limit: int) -> str:
    text = squash(text)
    if len(text) <= limit:
        return text
    cut = text[:limit]
    sp = cut.rfind(" ")
    return (cut[: sp if sp > limit * 0.6 else limit]).rstrip(" ,;:") + "…"


class _Elem:
    __slots__ = ("tag", "cls", "id", "capture", "role")

    def __init__(self, tag: str, cls: set[str], id_: str | None):
        self.tag, self.cls, self.id = tag, cls, id_
        self.capture: str | None = None   # "title" | "label" | "caption" | "dterm" | "heading" | "etitle" | "elabel"
        self.role: str | None = None      # "block" | "figure" | "math" | "skip" | "more"


class PageExtractor(HTMLParser):
    def __init__(self, html: str, make_id):
        super().__init__(convert_charrefs=True)
        self.html = html
        self.make_id = make_id
        self.line_starts = [0]
        for m in re.finditer("\n", html):
            self.line_starts.append(m.end())
        self.stack: list[_Elem] = []
        self.inserts: list[tuple[int, str]] = []
        self.in_article = False
        self.block: dict | None = None
        self.figure: dict | None = None
        self.math: dict | None = None
        self.captures: list[tuple[str, list[str], bool]] = []   # (kind, parts, also_text)
        self.prose: list[str] = []
        self.records: list[dict] = []
        self.skip = 0
        self.more_depth = 0

    # ----- helpers -----
    def _offset(self) -> int:
        line, col = self.getpos()
        return self.line_starts[line - 1] + col

    def _inject_id(self, tag: str, prefix: str) -> str:
        new_id = self.make_id(prefix)
        start = self._offset()
        if self.html[start : start + 1 + len(tag)].lower() == "<" + tag:
            self.inserts.append((start + 1 + len(tag), f' id="{new_id}"'))
        return new_id

    def _sink(self, text: str) -> None:
        if not text:
            return
        if self.captures:
            kind, parts, also = self.captures[-1]
            parts.append(text)
            if not also:
                return
        if self.figure is not None:
            return   # figure text only goes to the caption/label captures
        if self.block is not None:
            (self.block["more"] if self.more_depth else self.block["body"]).append(text)
        elif self.in_article:
            self.prose.append(text)

    # ----- parser callbacks -----
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = set((a.get("class") or "").split())
        if tag in BLOCKISH and self.math is None:
            self._sink(" ")
        if tag == "article":
            self.in_article = True
        el = _Elem(tag, cls, a.get("id"))
        if tag in VOID:
            if tag == "img" and self.figure is not None and not self.figure["alt"]:
                self.figure["alt"] = a.get("alt") or ""
            return
        self.stack.append(el)
        if not self.in_article:
            return

        # math: ignore everything but the TeX annotation
        if self.math is not None:
            if tag == "annotation" and a.get("encoding") == "application/x-tex":
                self.math["in_ann"] = True
            return
        if tag == "span" and ("katex-display" in cls or "katex" in cls):
            el.role = "math"
            self.math = {"display": "katex-display" in cls, "tex": [], "in_ann": False, "elem": el}
            return

        if tag in ("script", "style", "button") or cls & {"box__bar", "placeholder-banner", "article__section-title", "box__toggle",
                                                              "example__solution-heading", "example__approach-heading"}:
            el.role = "skip"
            self.skip += 1
            return

        if tag == "section" and self.block is None:
            for c in cls:
                if c in BOX_TYPES:
                    el.role = "block"
                    anchor = a.get("id") or self._inject_id(tag, "sx-" + BOX_TYPES[c].lower())
                    self.block = {"type": BOX_TYPES[c], "cls": c, "id": anchor, "label": [], "title": [],
                                  "dterm": [], "body": [], "more": [], "eqs": [], "eqs_more": []}
                    return
            if "exercise" in cls:
                el.role = "skip"
                self.skip += 1
                return

        if cls & {"box__more", "example__solution", "example__approach", "exercise__more"} and self.block is not None:
            el.role = "more"
            self.more_depth += 1
            return

        if "tb-figure" in cls and self.figure is None and self.skip == 0:
            el.role = "figure"
            fid = a.get("id")
            if fid:
                self.figure = {"id": fid, "label": [], "caption": [], "alt": "", "elem": el}
            return

        if self.figure is not None:
            if "tb-figure__label" in cls:
                el.capture = "label"
                self.captures.append(("label", self.figure["label"], False))
            elif tag == "figcaption":
                el.capture = "caption"
                self.captures.append(("caption", self.figure["caption"], False))
            return

        if self.block is not None:
            b = self.block
            if "box__sr" in cls or "env-label" in cls:
                el.capture = "label"
                self.captures.append(("label", b["label"], False))
            elif "box__title" in cls or "env-title" in cls:
                el.capture = "title"
                self.captures.append(("title", b["title"], False))
            elif tag == "strong" and b["type"] == "D" and not b["dterm"] and not self.more_depth:
                el.capture = "dterm"
                self.captures.append(("dterm", b["dterm"], True))
            return

        if tag in ("h2", "h3") and self.block is None:
            parts: list[str] = []
            hid = a.get("id") or None
            el.capture = "heading"
            el.id = hid
            self.captures.append(("heading", parts, False))
            if tag == "h2" and not hid:
                el.role = "heading"   # the subclass injects an id on the start tag
            return

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        idx = None
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i].tag == tag:
                idx = i
                break
        if idx is None:
            return
        closing = self.stack[idx:]
        del self.stack[idx:]
        if tag in BLOCKISH and self.math is None:
            self._sink(" ")
        for el in reversed(closing):
            self._close(el)

    def _close(self, el: _Elem) -> None:
        if el.tag == "article":
            self.in_article = False
        if el.role == "math" and self.math is not None and self.math["elem"] is el:
            m = self.math
            self.math = None
            tex = compact_tex("".join(m["tex"]))
            if m["display"]:
                if self.block is not None and tex and len(tex) <= MAX_EQUATION_CHARS:
                    (self.block["eqs_more"] if self.more_depth else self.block["eqs"]).append(tex)
            else:
                self._sink(de_tex(tex))
            return
        if el.role == "skip":
            self.skip -= 1
            return
        if el.role == "more":
            self.more_depth -= 1
            return
        if el.capture:
            kind, parts, _ = self.captures.pop()
            if kind == "heading":
                text = squash("".join(parts))
                if text and text.lower() not in SKIP_HEADINGS and el.tag == "h2":
                    hid = el.id or ""
                    self.records.append({"y": "S", "kind": "heading", "id": hid, "title": text, "text": ""})
            return
        if el.role == "figure" and self.figure is not None and self.figure["elem"] is el:
            f = self.figure
            self.figure = None
            label = squash("".join(f["label"]))
            caption = squash("".join(f["caption"]))
            short = clip(caption, 90)
            title = f"{label}: {short}" if label and short else (label or short)
            extra = caption if len(caption) > len(short) else ""
            text = clip((extra + " " + (f["alt"] or "")).strip(), LIMIT_FIGURE)
            if title:
                self.records.append({"y": "F", "kind": "figure", "id": f["id"], "title": title, "text": text})
            return
        if el.role == "block" and self.block is not None:
            b = self.block
            self.block = None
            self.more_depth = 0
            self._finish_block(b)
            return

    def handle_data(self, data):
        if not self.in_article:
            return
        if self.math is not None:
            if self.math["in_ann"]:
                self.math["tex"].append(data)
            return
        if self.skip:
            return
        self._sink(data)

    def _finish_block(self, b: dict) -> None:
        label = squash("".join(b["label"])).rstrip(":").strip()
        title = squash("".join(b["title"]))
        dterm = squash("".join(b["dterm"]))
        t = b["type"]
        default_label = {"D": "Definition", "T": "Theorem", "E": "Example", "N": "Note"}[t]
        label = label or default_label
        if t == "D":
            full = f"{label}: {dterm}" if dterm else label
        else:
            full = f"{label}: {title}" if title else label
        body = squash("".join(b["body"]))
        more = squash("".join(b["more"]))
        if t == "E":
            text = clip(body, LIMIT_EXAMPLE)
            if more:
                text = (text + " " + clip(more, LIMIT_SOLUTION)).strip()
        else:
            text = clip(body, LIMIT_BLOCK)
        eqs: list[str] = []
        for tex in b["eqs"] + b["eqs_more"]:
            if tex not in eqs:
                eqs.append(tex)
            if len(eqs) >= MAX_EQUATIONS:
                break
        self.records.append({"y": t, "kind": "block", "id": b["id"], "title": full, "text": text, "eqs": eqs})

    def prose_text(self) -> str:
        return clip("".join(self.prose), LIMIT_PAGE)


def extract_page(html_body: str, page: dict) -> tuple[list[dict], str]:
    """Return (records, html_with_ids) for one rendered subsection page body.

    `html_body` is the article HTML before it goes into the page template. Ids
    are injected only into blocks and h2 headings that do not already have one.
    """
    counter = {"n": 0}

    def make_id(prefix: str) -> str:
        counter["n"] += 1
        return f"{prefix}-{counter['n']}"

    parser = _OffsetExtractor(html_body, make_id)
    parser.in_article = True   # the body is the article content
    parser.feed(html_body)
    parser.close()

    chapter, section = page.get("chapter"), page.get("section")
    section_title = page.get("section_title") or ""
    crumb = f"Section {chapter}.{section} · {section_title}" if chapter is not None else (section_title or "")
    number = page.get("number_label") or ""
    block_crumb = f"{crumb} › {number}" if number else crumb
    href = page["href"]
    draft = 1 if page.get("draft") else 0

    records: list[dict] = []
    title = page.get("label") or page.get("subsection_title") or href
    if page.get("intro") and chapter is not None and section_title:
        title = f"{chapter}.{section} {section_title}: Introduction"   # the section's landing page answers a search for the section
    page_rec = {"t": title, "b": crumb, "u": href,
                "y": "S", "x": parser.prose_text()}
    if draft:
        page_rec["d"] = 1
    records.append(page_rec)
    for r in parser.records:
        rec = {"t": r["title"], "b": block_crumb, "u": f"{href}#{r['id']}", "y": r["y"], "x": r["text"]}
        if r.get("eqs"):
            rec["e"] = r["eqs"]
        if draft:
            rec["d"] = 1
        records.append(rec)

    out = html_body
    for pos, text in sorted(parser.inserts, key=lambda p: p[0], reverse=True):
        out = out[:pos] + text + out[pos:]
    return records, out


class _OffsetExtractor(PageExtractor):
    """PageExtractor plus the bits that need the parser's own position and end-tag hooks."""

    def handle_starttag(self, tag, attrs):
        before = len(self.stack)
        super().handle_starttag(tag, attrs)
        if tag in ("h2", "h3") and len(self.stack) > before:
            el = self.stack[-1]
            if el.role == "heading":
                a = dict(attrs)
                if not a.get("id"):
                    el.id = self._inject_id(tag, "sx-h")

    def handle_endtag(self, tag):
        if tag == "annotation" and self.math is not None:
            self.math["in_ann"] = False
        super().handle_endtag(tag)


def glossary_records(glossary: dict, occurrences: list[dict], published_only: bool) -> list[dict]:
    """One Term record per glossary entry (live builds: only terms used on a published page)."""
    used = {o.get("key") for o in occurrences if o.get("key")}
    out = []
    for key, entry in glossary.items():
        if published_only and key not in used:
            continue
        out.append({
            "t": entry["term"],
            "b": "Glossary",
            "u": f"glossary.html#glossary-{key}",
            "y": "M",
            "x": clip(de_tex(entry["definition"].replace("$", "")), LIMIT_BLOCK),
        })
    return out


def dump_index(records: list[dict], built: str = "") -> str:
    payload = {"v": 1, "n": len(records), "r": records}
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
