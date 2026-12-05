#!/usr/bin/env python3
"""LaTeX subsection pipeline: Pandoc + KaTeX, environments, labels, figures.

Source format
-------------
Each subsection is one ``content/*.tex`` file. Metadata lives in a Pandoc-safe
comment header (preferred) or in a ``\\tbmeta`` macro:

    %---
    % chapter: 0
    % section: 0
    % subsection: 1
    % title: LaTeX test page
    % placeholder: true
    %---

The table of contents in ``book.yaml`` is the source of truth for titles and
numbering; the header is only consistency-checked when those keys are present.

``content/macros.tex`` is prepended for Pandoc and loaded as KaTeX macros.
The build fails on an unknown macro or environment, a KaTeX error, or an
unresolved ``\\ref``/``\\eqref``, and every error names the source file and line.
"""

from __future__ import annotations

import html as htmlmod
import os
import json
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from xml.etree import ElementTree as ET

import yaml

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
CONTENT_DIR = ROOT / "content"
FIGURES_DIR = ROOT / "figures"
MACROS_PATH = CONTENT_DIR / "macros.tex"

ET.register_namespace("", "http://www.w3.org/2000/svg")
ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")


class LatexError(Exception):
    """A build-stopping LaTeX error, with file and line context."""

    def __init__(self, message: str, path: Path | str | None = None, line: int | None = None):
        self.path = Path(path) if path else None
        self.line = line
        loc = ""
        if self.path is not None:
            loc = self.path.as_posix()
            try:
                loc = self.path.resolve().as_posix()
            except OSError:
                pass
            if self.line:
                loc = f"{loc}:{self.line}"
            loc += ": "
        super().__init__(f"{loc}{message}")


# ---------------------------------------------------------------------------
# Known macros and environments
# ---------------------------------------------------------------------------

KNOWN_ENVIRONMENTS = {
    "definition", "theorem", "procedure", "example", "solution", "approach", "note", "summary",
    "studentproject", "media", "strategy",
    "equation", "equation*", "align", "align*", "aligned", "cases", "gather",
    "gather*", "gathered", "split", "alignedat", "alignat", "alignat*",
    "multline", "multline*",
    "array", "matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix",
    "smallmatrix",
    "itemize", "enumerate", "description", "quote", "quotation",
    "center", "flushleft", "flushright", "verbatim", "verbatim*",
    "tip", "exercise", "checkpoint",
    "table", "tabular",
}

KNOWN_MACROS = {
    "begin", "end", "item",
    "section", "subsection", "subsubsection", "paragraph", "subparagraph",
    "label", "ref", "eqref", "tag", "nonumber", "notag",
    "interactive", "interactivefigure", "staticfigure", "rasterfigure", "rasterimage",
    "boxnumber", "boxname", "tbmeta", "term", "input", "include",
    "hint", "explanation", "choice",
    "newcommand", "renewcommand", "providecommand",
    "boxed",
    "textbf", "textit", "emph", "texttt", "textrm", "textsf", "textsc",
    "text", "textup", "textsl", "textnormal", "textbackslash", "textmd",
    "url", "href", "footnote", "caption", "centering",
    "mbox", "hbox", "makebox", "raisebox", "phantom", "hphantom", "vphantom",
    "quad", "qquad", "hspace", "vspace", "smallskip", "medskip", "bigskip",
    "newline", "linebreak", "pagebreak", "newpage", "noindent", "indent",
    "par", "hfill", "vfill",
    "left", "right", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr",
    "Biggl", "Biggr", "big", "Big", "bigg", "Bigg",
    "frac", "tfrac", "dfrac", "binom", "sqrt", "overline", "underline",
    "overset", "underset", "substack", "underbrace", "overbrace",
    "sum", "prod", "int", "oint", "iint", "iiint", "idotsint",
    "lim", "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos",
    "arctan", "sinh", "cosh", "tanh", "coth", "log", "ln", "exp", "det",
    "dim", "inf", "sup", "max", "min", "gcd", "Pr", "arg", "deg", "hom",
    "ker", "lg", "liminf", "limsup",
    "mathbf", "mathrm", "mathit", "mathsf", "mathtt", "mathbb", "mathcal",
    "mathscr", "mathfrak", "boldsymbol", "operatorname",
    "vec", "hat", "bar", "tilde", "dot", "ddot", "widehat", "widetilde",
    "overrightarrow", "overleftarrow",
    "langle", "rangle", "lvert", "rvert", "lVert", "rVert",
    "cdot", "times", "div", "pm", "mp", "oplus", "otimes", "circ", "bullet",
    "ast", "star", "dagger", "ddagger",
    "leq", "geq", "le", "ge", "neq", "ne", "approx", "equiv", "sim", "simeq", "cong",
    "propto", "prec", "succ", "preceq", "succeq", "ll", "gg",
    "in", "notin", "subset", "supset", "subseteq", "supseteq", "cup", "cap",
    "emptyset", "varnothing", "forall", "exists", "nexists", "ni",
    "infty", "partial", "nabla", "ell", "hbar", "wp", "Re", "Im", "aleph",
    "to", "rightarrow", "leftarrow", "leftrightarrow", "Rightarrow",
    "Leftarrow", "Leftrightarrow", "mapsto", "longrightarrow",
    "implies", "iff",
    "dots", "ldots", "cdots", "vdots", "ddots",
    "textstyle", "displaystyle", "scriptstyle", "scriptscriptstyle",
    "mathrel", "mathbin", "mathop", "mathopen", "mathclose", "mathpunct", "mathord",
    "colon", "mid", "parallel", "perp", "angle", "triangle",
    "backslash", "vert", "Vert",
    "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta",
    "eta", "theta", "vartheta", "iota", "kappa", "lambda", "mu", "nu",
    "xi", "pi", "varpi", "rho", "varrho", "sigma", "varsigma", "tau",
    "upsilon", "phi", "varphi", "chi", "psi", "omega",
    "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon",
    "Phi", "Psi", "Omega",
    "and", "or", "not",
    "bf", "it", "rm", "em", "tt",
    "tiny", "scriptsize", "footnotesize", "small", "normalsize", "large",
    "Large", "LARGE", "huge", "Huge",
    "protect", "relax",
    "hline", "cline", "multicolumn", "multirow",
}

# Note boxes: same card look as Definition (header bar + accent bar, always open), own colors in tokens.css.
NOTE_BOX_ENVS = ("studentproject", "media", "strategy")
BOX_ENVS = ("definition", "theorem", "procedure", "example", "summary", "exercise") + NOTE_BOX_ENVS
COLLAPSIBLE_ENVS = ("solution", "note")
NUMBERED_MATH_ENVS = ("equation", "align", "gather")
UNNUMBERED_MATH_ENVS = (
    "equation*", "align*", "gather*", "aligned", "gathered", "cases",
    "split", "alignedat", "alignat", "alignat*", "multline", "multline*",
)
MATH_ENVS = NUMBERED_MATH_ENVS + UNNUMBERED_MATH_ENVS

ENV_LABEL_CLASS = {
    "theorem": "env-label env-label--theorem",
    "procedure": "env-label env-label--procedure",
    "summary": "env-label env-label--summary",
    "exercise": "env-label env-label--exercise",
}

ENV_DISPLAY_NAME = {
    "definition": "Definition",
    "theorem": "Theorem",
    "procedure": "Procedure",
    "example": "Example",
    "summary": "Summary",
    "exercise": "Exercise",
    "studentproject": "Student Project",
    "media": "Media",
    "strategy": "Problem-Solving Strategy",
}


# ---------------------------------------------------------------------------
# Metadata and macros
# ---------------------------------------------------------------------------

HEADER_RE = re.compile(r"^\s*%---\s*\n((?:%[^\n]*\n)*?)%---\s*\n?", re.M)
TBMETA_RE = re.compile(r"\\tbmeta\s*\{([^}]*)\}")
NEWCOMMAND_RE = re.compile(
    r"\\(?:re)?newcommand\*?\{?\\([A-Za-z@]+)\}?(?:\[(\d+)\])?\{",
)
BEGIN_RE = re.compile(r"\\begin\{([A-Za-z*]+)\}")
LABEL_RE = re.compile(r"\\label\{([^}]*)\}")
TAG_RE = re.compile(r"\\tag\*?\{([^}]*)\}")
NONUMBER_RE = re.compile(r"\\(?:nonumber|notag)\b")
SECTION_RE = re.compile(r"\\(section|subsection|subsubsection)\*?\{")
MACRO_RE = re.compile(r"\\([A-Za-z@]+)")
INTERACTIVE_RE = re.compile(r"\\interactivefigure\{([^}]+)\}\{([^}]*)\}")
STATIC_RE = re.compile(r"\\staticfigure\{([^}]+)\}\{([^}]*)\}\{([^}]*)\}")
REF_RE = re.compile(r"\\(eqref|ref)\{([^}]*)\}")
RASTER_RE = re.compile(r"\\rasterfigure\{([^}]+)\}")
BOXNUMBER_RE = re.compile(r"\\boxnumber\{([^}]*)\}")
BOXNAME_RE = re.compile(r"\\boxname\{([^}]*)\}")
OPENSTAX_DIR_NAME = "openstax"


class BoxNum(str):
    """A box number that may carry its own display name (OpenStax trial).

    ``BoxNum("2.1", display="Checkpoint")`` prints as ``2.1`` in \\ref and
    labels the box "Checkpoint 2.1". An empty number gives an unnumbered box
    ("Definition").
    """

    display: str | None = None

    def __new__(cls, value: str, display: str | None = None):
        obj = super().__new__(cls, value)
        obj.display = display
        return obj


def box_label_text(env: str, number: str) -> str:
    display = getattr(number, "display", None) or ENV_DISPLAY_NAME[env]
    return f"{display} {number}".strip()


def strip_box_meta(text: str) -> str:
    text = BOXNUMBER_RE.sub("", text, count=1)
    return BOXNAME_RE.sub("", text, count=1)


def image_size(path: Path) -> tuple[int, int] | None:
    """Width and height of a PNG or JPEG file, without Pillow."""
    import struct
    data = path.read_bytes()
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", data[16:24])
        return w, h
    if data[:2] == b"\xff\xd8":
        i = 2
        while i < len(data):
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            seg = struct.unpack(">H", data[i + 2:i + 4])[0]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                h, w = struct.unpack(">HH", data[i + 5:i + 9])
                return w, h
            i += 2 + seg
    return None


def parse_raster_id(fig_id: str) -> tuple[int, int] | None:
    match = re.fullmatch(r"fig-(\d+)-(\d+)", fig_id)
    return (int(match.group(1)), int(match.group(2))) if match else None


def unescape_plain(text: str) -> str:
    return re.sub(r"\\([%$&#_{}])", r"\1", text)



def line_at(text: str, index: int) -> int:
    return text[: max(0, index)].count("\n") + 1


def is_escaped(text: str, index: int) -> bool:
    n = 0
    j = index - 1
    while j >= 0 and text[j] == "\\":
        n += 1
        j -= 1
    return n % 2 == 1


def strip_tex_comments(text: str) -> str:
    """Replace TeX comments with spaces, preserving length and newlines."""
    out = list(text)
    i = 0
    n = len(text)
    while i < n:
        if text[i] == "%" and not is_escaped(text, i):
            while i < n and text[i] != "\n":
                out[i] = " "
                i += 1
        else:
            i += 1
    return "".join(out)


def parse_tex_header(text: str, path: Path | None = None) -> tuple[dict, str]:
    """Parse a %--- metadata block or a \\tbmeta{...} macro."""
    match = HEADER_RE.match(text)
    if match:
        raw_lines = []
        for line in match.group(1).splitlines():
            raw_lines.append(re.sub(r"^%\s?", "", line))
        meta = yaml.safe_load("\n".join(raw_lines)) or {}
        if not isinstance(meta, dict):
            raise LatexError("Metadata header must be a mapping of keys to values.", path, 1)
        return meta, text[match.end() :]

    match = TBMETA_RE.search(text)
    if match:
        meta = {}
        for part in match.group(1).split(","):
            if not part.strip():
                continue
            if "=" not in part:
                raise LatexError(
                    f"Invalid \\tbmeta field {part!r}.",
                    path,
                    line_at(text, match.start()),
                )
            key, value = part.split("=", 1)
            meta[key.strip()] = yaml.safe_load(value.strip())
        body = text[: match.start()] + text[match.end() :]
        return meta, body
    return {}, text


def load_macros(path: Path = MACROS_PATH) -> dict[str, str]:
    """Parse \\newcommand macros from macros.tex into a KaTeX macros dict."""
    macros: dict[str, str] = {}
    if not path.exists():
        return macros
    text = strip_tex_comments(path.read_text(encoding="utf-8"))
    i = 0
    while True:
        match = NEWCOMMAND_RE.search(text, i)
        if not match:
            break
        name = match.group(1)
        brace_open = match.end() - 1
        body, end = read_braced(text, brace_open)
        macros["\\" + name] = body
        KNOWN_MACROS.add(name)
        i = end
    return macros



GLOSSARY_PATH = CONTENT_DIR / "glossary.yaml"
FORBIDDEN_IN_SECTION_RE = re.compile(
    r"\\(?:re|provide)?newcommand\*?|\\documentclass\b|\\begin\{document\}"
)


def load_glossary(path: Path = GLOSSARY_PATH) -> dict[str, dict]:
    """Load content/glossary.yaml as {key: {term, definition}}."""
    if not path.is_file():
        raise LatexError(f"Missing glossary file {path}.", path)
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise LatexError("glossary.yaml must be a mapping of keys to entries.", path, 1)
    out: dict[str, dict] = {}
    for key, entry in data.items():
        key = str(key).strip()
        if not key:
            raise LatexError("glossary.yaml has an empty key.", path)
        if not isinstance(entry, dict):
            raise LatexError(f"glossary.yaml entry {key!r} must be a mapping.", path)
        term = entry.get("term")
        definition = entry.get("definition")
        if not term or definition is None or str(definition).strip() == "":
            raise LatexError(
                f"glossary.yaml entry {key!r} needs both 'term' and 'definition'.",
                path,
            )
        out[key] = {"term": str(term).strip(), "definition": str(definition).strip()}
    return out


def check_section_forbidden(text: str, path: Path) -> None:
    """Section files may not define macros or include a LaTeX preamble."""
    stripped = strip_tex_comments(text)
    match = FORBIDDEN_IN_SECTION_RE.search(stripped)
    if match:
        name = match.group(0)
        raise LatexError(
            f"{name} is not allowed in a section file. "
            "Put course macros in content/macros.tex (ask the Site Builder) "
            "and do not include a LaTeX preamble.",
            path,
            line_at(text, match.start()),
        )


def read_braced(text: str, open_index: int) -> tuple[str, int]:
    if open_index >= len(text) or text[open_index] != "{":
        raise LatexError("Expected a '{'.")
    depth = 0
    i = open_index
    while i < len(text):
        ch = text[i]
        if ch == "{" and not is_escaped(text, i):
            depth += 1
        elif ch == "}" and not is_escaped(text, i):
            depth -= 1
            if depth == 0:
                return text[open_index + 1 : i], i + 1
        i += 1
    raise LatexError("Unclosed '{'.")


# ---------------------------------------------------------------------------
# Label index
# ---------------------------------------------------------------------------

@dataclass
class LabelTarget:
    name: str
    kind: str
    number: str
    href: str
    page_href: str
    source: str
    line: int

    @property
    def eqref_text(self) -> str:
        return f"({self.number})"


@dataclass
class LabelIndex:
    by_name: dict[str, LabelTarget] = field(default_factory=dict)
    counters: dict[tuple[int, int, str], int] = field(default_factory=dict)

    def next_number(self, chapter: int, section: int, kind: str) -> str:
        key = (chapter, section, kind)
        self.counters[key] = self.counters.get(key, 0) + 1
        return f"{chapter}.{section}.{self.counters[key]}"

    def add(self, target: LabelTarget) -> None:
        if target.name in self.by_name:
            prior = self.by_name[target.name]
            raise LatexError(
                f"Duplicate \\label{{{target.name}}} (also defined in "
                f"{prior.source}:{prior.line}).",
                target.source,
                target.line,
            )
        self.by_name[target.name] = target


def sanitize_id(name: str) -> str:
    text = re.sub(r"[^\w.:-]+", "-", name.strip())
    if not text or text[0].isdigit():
        text = "lab-" + text
    return text



def rel_href(from_page: str, to_path: str) -> str:
    """Page-relative URL from an output page to a site-root path.

    ``from_page`` is the page being written (e.g. ``index.html`` or
    ``ch2/foo.html``). ``to_path`` is a site-root-relative path, optionally
    with a ``#fragment``. The result always starts with ``./`` or ``../``,
    never with a leading ``/``, so it stays valid under a project subpath.
    Hash-only targets such as ``#main`` are left unchanged.
    """
    if not to_path:
        return to_path
    if to_path.startswith("#"):
        return to_path
    frag = ""
    path = to_path
    if "#" in to_path:
        path, frag = to_path.split("#", 1)
        frag = "#" + frag
    path = path.lstrip("/")
    start = Path(from_page).parent
    start_s = start.as_posix() if start.as_posix() != "." else "."
    rel = Path(os.path.relpath(path or ".", start=start_s)).as_posix()
    if not rel.startswith("."):
        rel = "./" + rel
    return rel + frag


def parse_figure_id(fig_id: str) -> tuple[int, int, int] | None:
    match = re.fullmatch(r"fig-(\d+)-(\d+)-(\d+)", fig_id)
    if not match:
        return None
    return int(match.group(1)), int(match.group(2)), int(match.group(3))


def find_matching_end(text: str, env: str, body_start: int) -> tuple[int, int]:
    depth = 1
    i = body_start
    begin = re.compile(r"\\begin\{" + re.escape(env) + r"\}")
    end = re.compile(r"\\end\{" + re.escape(env) + r"\}")
    while i < len(text):
        b = begin.search(text, i)
        e = end.search(text, i)
        if e is None:
            raise LatexError(f"Unclosed environment '{env}'.")
        if b is not None and b.start() < e.start():
            depth += 1
            i = b.end()
        else:
            depth -= 1
            if depth == 0:
                return e.start(), e.end()
            i = e.end()
    raise LatexError(f"Unclosed environment '{env}'.")


def read_optional_title(text: str, index: int) -> tuple[str | None, int]:
    i = index
    while i < len(text) and text[i] in " \t":
        i += 1
    if i < len(text) and text[i] == "[":
        depth = 1
        j = i + 1
        while j < len(text) and depth:
            if text[j] == "[" and not is_escaped(text, j):
                depth += 1
            elif text[j] == "]" and not is_escaped(text, j):
                depth -= 1
            j += 1
        return text[i + 1 : j - 1].strip(), j
    return None, index



CHECKPOINT_OPTION_KEYS = {"type", "answer", "tol", "reltol", "vars", "domain", "multi"}


def parse_checkpoint_options(raw: str | None, path: Path, line: int) -> dict[str, str]:
    """Parse [type=mc, answer={...}, tol=0.001, multi=true] option lists."""
    if not raw or not raw.strip():
        return {}
    options: dict[str, str] = {}
    s = raw.strip()
    i = 0
    while i < len(s):
        while i < len(s) and s[i] in " \t\n,":
            i += 1
        if i >= len(s):
            break
        eq = s.find("=", i)
        if eq < 0:
            raise LatexError(
                f"Invalid checkpoint option near {s[i:]!r}. Options use key=value.",
                path,
                line,
            )
        key = s[i:eq].strip()
        if key not in CHECKPOINT_OPTION_KEYS:
            raise LatexError(
                f"Unknown checkpoint option {key!r}. "
                f"Supported: {', '.join(sorted(CHECKPOINT_OPTION_KEYS))}.",
                path,
                line,
            )
        j = eq + 1
        while j < len(s) and s[j] in " \t":
            j += 1
        if j < len(s) and s[j] == "{":
            try:
                val, j = read_braced(s, j)
            except LatexError as exc:
                raise LatexError(str(exc), path, line) from exc
        else:
            k = j
            while k < len(s) and s[k] != ",":
                k += 1
            val = s[j:k].strip()
            j = k
        options[key] = val
        i = j
    return options


def parse_exercise_options(raw: str | None) -> tuple[bool, str | None]:
    """Split an exercise optional argument into a [tech] flag and a title."""
    if not raw or not raw.strip():
        return False, None
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    for ch in raw:
        if ch in "[{":
            depth += 1
            buf.append(ch)
        elif ch in "]}":
            depth = max(0, depth - 1)
            buf.append(ch)
        elif ch == "," and depth == 0:
            parts.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    if buf or parts:
        parts.append("".join(buf).strip())
    tech = False
    title_parts = []
    for part in parts:
        if part.lower() == "tech":
            tech = True
        elif part:
            title_parts.append(part)
    title = ", ".join(title_parts) if title_parts else None
    return tech, title


def extract_checkpoint_inners(body: str, path: Path) -> tuple[str, list[dict], str | None, str | None]:
    """Pull \\choice, \\choice*, \\hint, and \\explanation out of a checkpoint body."""
    choices: list[dict] = []
    hint = None
    explanation = None
    out: list[str] = []
    i = 0
    while i < len(body):
        nexts = []
        for name in ("choice*", "choice", "hint", "explanation"):
            j = body.find("\\" + name, i)
            if j >= 0 and not is_escaped(body, j):
                after = j + 1 + len(name)
                # Do not match \\choice when the command is \\choice*
                if name == "choice" and after < len(body) and body[after] == "*":
                    continue
                nexts.append((j, name))
        if not nexts:
            out.append(body[i:])
            break
        start, name = min(nexts, key=lambda t: t[0])
        out.append(body[i:start])
        j = start + 1 + len(name)
        while j < len(body) and body[j] in " \t":
            j += 1
        if j >= len(body) or body[j] != "{":
            raise LatexError(
                f"\\{name} requires a {{...}} argument.",
                path,
                line_at(body, start),
            )
        arg, after = read_braced(body, j)
        if name == "choice*":
            choices.append({"text": arg, "correct": True})
        elif name == "choice":
            choices.append({"text": arg, "correct": False})
        elif name == "hint":
            hint = arg
        else:
            explanation = arg
        i = after
    prompt = "".join(out)
    return prompt, choices, hint, explanation


def first_label(text: str) -> str | None:
    match = LABEL_RE.search(text)
    return match.group(1).strip() if match else None


def strip_labels(text: str) -> str:
    return LABEL_RE.sub("", text)


def check_unknowns(text: str, path: Path, extra_macros: dict[str, str]) -> None:
    stripped = strip_tex_comments(text)
    known = set(KNOWN_MACROS)
    for name in extra_macros:
        known.add(name.lstrip("\\"))
    for match in BEGIN_RE.finditer(stripped):
        env = match.group(1)
        if env not in KNOWN_ENVIRONMENTS:
            raise LatexError(
                f"Unknown environment '{env}'.",
                path,
                line_at(text, match.start()),
            )
    for match in MACRO_RE.finditer(stripped):
        name = match.group(1)
        if name in {"begin", "end"}:
            continue
        if name not in known:
            raise LatexError(
                f"Unknown macro \\{name}.",
                path,
                line_at(text, match.start()),
            )


# ---------------------------------------------------------------------------
# Pass 1 — collect labels and assign numbers
# ---------------------------------------------------------------------------

def collect_page_labels(page: dict, index: LabelIndex) -> None:
    path: Path = page["source"]
    if path.suffix != ".tex":
        return
    text = strip_tex_comments(page["body"])
    href = page["href"]
    source = str(path)

    for match in INTERACTIVE_RE.finditer(text):
        _register_figure(match.group(1).strip(), index, page, match, text)
    for match in STATIC_RE.finditer(text):
        _register_figure(match.group(1).strip(), index, page, match, text)
    for match in RASTER_RE.finditer(text):
        fig_id = match.group(1).strip()
        parsed = parse_raster_id(fig_id)
        if parsed:
            index.add(
                LabelTarget(
                    name=fig_id, kind="figure", number=f"{parsed[0]}.{parsed[1]}",
                    href=f"{page['href']}#{fig_id}", page_href=page["href"],
                    source=str(page["source"]), line=line_at(text, match.start()),
                )
            )

    _scan_for_labels(text, page, index, href, source)


def _register_figure(fig_id: str, index: LabelIndex, page: dict, match, text: str) -> None:
    parsed = parse_figure_id(fig_id)
    number = f"{parsed[0]}.{parsed[1]}.{parsed[2]}" if parsed else fig_id
    index.add(
        LabelTarget(
            name=fig_id,
            kind="figure",
            number=number,
            href=f"{page['href']}#{fig_id}",
            page_href=page["href"],
            source=str(page["source"]),
            line=line_at(text, match.start()),
        )
    )


def _scan_for_labels(text: str, page: dict, index: LabelIndex, href: str, source: str) -> None:
    chapter, section = page["chapter"], page["section"]
    i = 0
    while i < len(text):
        begin = BEGIN_RE.search(text, i)
        section_m = SECTION_RE.search(text, i)
        display = _search_display_open(text, i)
        candidates = []
        if begin:
            candidates.append(("begin", begin.start(), begin))
        if section_m:
            candidates.append(("section", section_m.start(), section_m))
        if display:
            candidates.append(("display", display[0], display))
        if not candidates:
            break
        kind, _, obj = min(candidates, key=lambda c: c[1])

        if kind == "begin":
            env = obj.group(1)
            title, body_start = read_optional_title(text, obj.end())
            try:
                inner_end, after = find_matching_end(text, env, body_start)
            except LatexError as exc:
                raise LatexError(str(exc), page["source"], line_at(text, obj.start())) from exc
            body = text[body_start:inner_end]
            line = line_at(text, obj.start())
            if env in BOX_ENVS or env == "checkpoint":
                head = body.lstrip()
                num_m = re.match(r"(?:\\(?:boxnumber|boxname)\{[^}]*\}\s*)+", head)
                meta = num_m.group(0) if num_m else ""
                fixed = BOXNUMBER_RE.search(meta)
                named = BOXNAME_RE.search(meta)
                if fixed:
                    number = BoxNum(fixed.group(1).strip(), named.group(1).strip() if named else None)
                else:
                    number = index.next_number(chapter, section, env)
                    if named:
                        number = BoxNum(number, named.group(1).strip())
                label = first_label(body)
                if label:
                    index.add(
                        LabelTarget(
                            name=label, kind=env, number=number,
                            href=f"{href}#{sanitize_id(label)}", page_href=href,
                            source=source, line=line,
                        )
                    )
                page.setdefault("_box_numbers", []).append((env, number, label))
                _scan_for_labels(body, page, index, href, source)
            elif env in NUMBERED_MATH_ENVS:
                _collect_math_labels(page, index, env, body, href, source, line)
            elif env in UNNUMBERED_MATH_ENVS:
                pass
            else:
                _scan_for_labels(body, page, index, href, source)
            i = after
            continue

        if kind == "section":
            brace = obj.end() - 1
            try:
                _, after = read_braced(text, brace)
            except LatexError as exc:
                raise LatexError(str(exc), page["source"], line_at(text, obj.start())) from exc
            lab = re.match(r"\s*\\label\{([^}]*)\}", text[after:])
            if lab:
                name = lab.group(1).strip()
                index.add(
                    LabelTarget(
                        name=name, kind="section", number=page["section_label"],
                        href=f"{href}#{sanitize_id(name)}", page_href=href,
                        source=source, line=line_at(text, obj.start()),
                    )
                )
                after = after + lab.end()
            i = after
            continue

        # Display \[ or $$ with an optional label/tag.
        start, closer, inner_start = obj
        end = _find_closer(text, inner_start, closer)
        if end is None:
            raise LatexError(f"Unclosed {closer}.", page["source"], line_at(text, start))
        body = text[inner_start:end]
        if first_label(body) or TAG_RE.search(body):
            _collect_math_labels(page, index, "equation", body, href, source, line_at(text, start))
        i = end + len(closer)


def _search_display_open(text: str, i: int):
    n = len(text)
    while i < n:
        if text.startswith("$$", i) and not is_escaped(text, i):
            return (i, "$$", i + 2)
        if text.startswith("\\[", i) and not is_escaped(text, i):
            return (i, "\\]", i + 2)
        i += 1
    return None


def _find_closer(text: str, start: int, closer: str) -> int | None:
    j = start
    while j < len(text):
        if text.startswith(closer, j) and not is_escaped(text, j):
            return j
        j += 1
    return None


def _collect_math_labels(page, index: LabelIndex, env: str, body: str, href: str, source: str, line: int) -> None:
    chapter, section = page["chapter"], page["section"]
    if env == "equation":
        tag = TAG_RE.search(body)
        number = tag.group(1).strip() if tag else index.next_number(chapter, section, "equation")
        label = first_label(body)
        page.setdefault("_eq_numbers", []).append((env, [number], [label]))
        if label:
            index.add(
                LabelTarget(
                    name=label, kind="equation", number=number,
                    href=f"{href}#{sanitize_id(label)}", page_href=href,
                    source=source, line=line,
                )
            )
        return

    rows = _split_math_rows(body)
    numbers = []
    labels = []
    for row in rows:
        label = first_label(row)
        tag = TAG_RE.search(row)
        if NONUMBER_RE.search(row) and not tag:
            number = None
        elif tag:
            number = tag.group(1).strip()
        else:
            number = index.next_number(chapter, section, "equation")
        numbers.append(number)
        labels.append(label)
        if label and number:
            index.add(
                LabelTarget(
                    name=label, kind="equation", number=number,
                    href=f"{href}#{sanitize_id(label)}", page_href=href,
                    source=source, line=line,
                )
            )
    page.setdefault("_eq_numbers", []).append((env, numbers, labels))


def _split_math_rows(body: str) -> list[str]:
    rows: list[str] = []
    current: list[str] = []
    i = 0
    while i < len(body):
        if body[i] == "\\" and i + 1 < len(body) and body[i + 1] == "\\":
            rows.append("".join(current))
            current = []
            i += 2
            continue
        current.append(body[i])
        i += 1
    tail = "".join(current)
    if tail.strip():
        rows.append(tail)
    return rows or [body]


# ---------------------------------------------------------------------------
# Pass 2 — convert a page to HTML
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# One-line interactive figure components (assets/figures/):
#   \interactive[optional caption]{surface}{z = x^2 - y^2}{x: -2..2, y: -2..2}
#   \interactive{slider}{y = a sin(b x)}{x: -2pi..2pi, y: -3..3, a: 0..3 = 1, b: 1..4 = 2}
# ---------------------------------------------------------------------------
COMPONENT_RE = re.compile(r"\\interactive(?![A-Za-z])")
FIGURE_COMPONENTS = {
    "surface": {"x", "y", "z", "contour", "levels", "alt"},
    # slider graphs also accept any parameter name (a: 0..3 = 1) and NAME-step
    "slider": {"x", "y", "alt"},
}
FIGURE_COMPONENT_MODULE = "assets/figures/index.js"
_OPTION_KEY_RE = re.compile(r"^[A-Za-z][A-Za-z0-9]*(?:-step)?$")


def parse_figure_options(raw: str, kind: str, path, line: int) -> dict[str, str]:
    """'x: -2..2, a: 0..3 = 1' -> {'x': '-2..2', 'a': '0..3 = 1'} (commas inside () are kept)."""
    parts, depth, cur = [], 0, ""
    for ch in raw:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    out: dict[str, str] = {}
    for part in (p.strip() for p in parts):
        if not part:
            continue
        if ":" not in part:
            raise LatexError(f"\\interactive option {part!r} must look like name: value.", path, line)
        key, value = (x.strip() for x in part.split(":", 1))
        if not _OPTION_KEY_RE.match(key):
            raise LatexError(f"\\interactive option name {key!r} is not valid.", path, line)
        allowed = FIGURE_COMPONENTS[kind]
        if key not in allowed and kind != "slider":
            raise LatexError(
                f"\\interactive{{{kind}}} has no option {key!r} (allowed: {', '.join(sorted(allowed))}).",
                path, line,
            )
        if kind == "slider" and key not in allowed and not key.endswith("-step") and ".." not in value:
            raise LatexError(f"slider parameter {key!r} needs a range like 0..3 = 1.", path, line)
        out[key] = value
    return out


class TexConverter:
    def __init__(
        self,
        page: dict,
        index: LabelIndex,
        macros: dict[str, str],
        warnings: list[str],
        glossary: dict[str, dict] | None = None,
    ):
        self.page = page
        self.path: Path = page["source"]
        self.index = index
        self.macros = macros
        self.warnings = warnings
        self.glossary = glossary or {}
        self.html_slots: list[str] = []
        self.math_items: list[dict] = []
        self.box_i = 0
        self.eq_i = 0
        self.tip_i = 0
        self.term_i = 0
        self.terms: list[dict] = []
        self.component_i = 0
        self.original = strip_tex_comments(page["body"])

    def stash_html(self, fragment: str) -> str:
        self.html_slots.append(fragment)
        # No padding spaces: a slot next to punctuation must stay next to it
        # (written $PQ$. and Definition~\ref{...}. must not become "PQ .").
        return f"ZZHTMLZZ{len(self.html_slots) - 1}ZZ"

    def stash_math(self, tex: str, display: bool, line: int) -> str:
        self.math_items.append(
            {"tex": tex.strip(), "display": display, "file": str(self.path), "line": line}
        )
        return f"ZZMATHZZ{len(self.math_items) - 1}ZZ"

    def convert(self) -> str:
        text = self.original
        check_section_forbidden(text, self.path)
        check_unknowns(text, self.path, self.macros)
        text = self.replace_figures(text)
        text = self.replace_refs(text)
        # Extract $ \( \[ $$ first so an aligned block inside \[ stays one math item.
        text = self.replace_delims(text)
        text = self.replace_terms(text)
        text = self.replace_envs(text)
        text = self.replace_sections(text)
        fragment = run_pandoc(text, self.path)
        fragment = self.restore_html(fragment)
        rendered = render_math_items(self.math_items, self.macros)
        fragment = restore_math_slots(fragment, rendered)
        if re.search(r'class="math\b', fragment):
            raise LatexError(
                "Pandoc left raw math markup in the HTML; the pipeline should have extracted it.",
                self.path,
            )
        leftover = re.search(r"ZZ(?:HTML|MATH)ZZ\d+ZZ", fragment)
        if leftover:
            raise LatexError(f"Unresolved slot {leftover.group(0)}.", self.path)
        return cleanup_html(fragment).strip()

    def restore_html(self, html: str) -> str:
        def repl(match: re.Match) -> str:
            return self.html_slots[int(match.group(1))]

        # Inside-out: a slot may itself contain later-resolved tokens? We finalize
        # boxes inside-out, so slots contain complete HTML. One pass is enough,
        # but run a few times in case a slot still contains a sibling token.
        for _ in range(8):
            if "ZZHTMLZZ" not in html:
                break
            html = re.sub(r"ZZHTMLZZ(\d+)ZZ", repl, html)
        return html

    def render_rich_text(self, tex: str) -> str:
        """Render a short TeX fragment (box titles, captions) to HTML with math slots."""
        if not tex or not str(tex).strip():
            return ""
        text = self.replace_delims(str(tex).strip())
        fragment = cleanup_html(self.restore_html(run_pandoc(text, self.path))).strip()
        if fragment.startswith("<p>") and fragment.endswith("</p>") and fragment.count("<p>") == 1:
            fragment = fragment[3:-4].strip()
        return fragment

    def slots_to_tex(self, text: str) -> str:
        """Turn math/html slots back into TeX for data- attributes."""
        def repl(match: re.Match) -> str:
            kind, n = match.group(1), int(match.group(2))
            if kind == "MATH":
                item = self.math_items[n]
                tex = item["tex"]
                if item.get("display"):
                    return f"\\[{tex}\\]"
                return f"${tex}$"
            return ""

        return re.sub(r"ZZ(MATH|HTML)ZZ(\d+)ZZ", repl, text).strip()


    def inspect_interactive_module(self, path: Path) -> str | None:
        """Return a placeholder reason, or None if the module can be used."""
        if not path.is_file():
            return "module missing"
        if path.stat().st_size == 0:
            return "module error"
        try:
            proc = subprocess.run(
                ["node", "--check", str(path)],
                capture_output=True,
                text=True,
                timeout=15,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
        if proc.returncode != 0:
            return "module error"
        return None

    def render_figure_placeholder(
        self,
        fig_id: str,
        c: int,
        s: int,
        n: int,
        caption: str,
        reason: str,
        path: Path,
        line: int,
    ) -> str:
        reason_note = {
            "module missing": "missing interactive module",
            "module error": "interactive module error",
            "SVG missing": "missing static SVG",
        }.get(reason, reason)
        self.warnings.append(
            f"{path}:{line}: Figure {c}.{s}.{n} placeholder ({reason_note})."
        )
        cap_html = self.render_rich_text(f"Figure {c}.{s}.{n} {caption}".strip())
        msg = f"Figure {c}.{s}.{n}, interactive figure in progress"
        return self.stash_html(
            f'<figure class="tb-figure tb-figure--placeholder" '
            f'id="{htmlmod.escape(fig_id, quote=True)}" '
            f'data-tb-figure="{htmlmod.escape(fig_id, quote=True)}" '
            f'data-tb-placeholder="{htmlmod.escape(reason, quote=True)}">'
            f'<div class="tb-figure__placeholder">'
            f'<p class="tb-figure__placeholder-msg">{htmlmod.escape(msg)}</p>'
            f"</div>"
            f"<figcaption>{cap_html}</figcaption>"
            f"</figure>"
        )

    def replace_figures(self, text: str) -> str:
        def take_args(start: int, n_args: int, cmd: str) -> tuple[list[str], int]:
            j = start + len(cmd)
            args: list[str] = []
            for _ in range(n_args):
                while j < len(text) and text[j] in " 	":
                    j += 1
                if j >= len(text) or text[j] != "{":
                    raise LatexError(
                        f"\\{cmd[1:]} is missing a required argument.",
                        self.path,
                        line_at(text, start),
                    )
                arg, j = read_braced(text, j)
                args.append(arg)
            return args, j

        def interactive(fig_id: str, caption: str, start: int) -> str:
            fig_id = fig_id.strip()
            caption = caption.strip()
            parsed = parse_figure_id(fig_id)
            if not parsed:
                raise LatexError(
                    f"Figure id {fig_id!r} must look like fig-C-S-N.",
                    self.path,
                    line_at(text, start),
                )
            c, s, n = parsed
            here = self.page["href"]
            module = rel_href(here, f"figures/interactive/ch{c}/{fig_id}.js")
            png = rel_href(here, f"figures/static/ch{c}/{fig_id}.png")
            module_path = FIGURES_DIR / "interactive" / f"ch{c}" / f"{fig_id}.js"
            reason = self.inspect_interactive_module(module_path)
            if reason:
                return self.render_figure_placeholder(
                    fig_id, c, s, n, caption, reason, self.path, line_at(text, start)
                )
            cap_html = self.render_rich_text(f"Figure {c}.{s}.{n} {caption}".strip())
            html = (
                f'<figure class="tb-figure tb-figure--interactive" '
                f'id="{htmlmod.escape(fig_id, quote=True)}" '
                f'data-tb-figure="{htmlmod.escape(fig_id, quote=True)}" '
                f'data-tb-module="{htmlmod.escape(module, quote=True)}">'
                f'<div class="tb-figure__mount"></div>'
                f'<noscript><img src="{htmlmod.escape(png, quote=True)}" alt=""></noscript>'
                f"<figcaption>{cap_html}</figcaption>"
                f"</figure>"
            )
            return self.stash_html(html)

        def static(fig_id: str, alt: str, caption: str, start: int) -> str:
            fig_id = fig_id.strip()
            alt = alt.strip()
            caption = caption.strip()
            parsed = parse_figure_id(fig_id)
            if not parsed:
                raise LatexError(
                    f"Figure id {fig_id!r} must look like fig-C-S-N.",
                    self.path,
                    line_at(text, start),
                )
            c, s, n = parsed
            svg_path = FIGURES_DIR / "static" / f"ch{c}" / f"{fig_id}.svg"
            png_path = FIGURES_DIR / "static" / f"ch{c}" / f"{fig_id}.png"
            if not svg_path.is_file():
                if c == 0:
                    raise LatexError(
                        f"Missing static SVG {svg_path}.",
                        self.path,
                        line_at(text, start),
                    )
                return self.render_figure_placeholder(
                    fig_id, c, s, n, caption, "SVG missing",
                    self.path, line_at(text, start),
                )
            svg = sanitize_svg(svg_path.read_text(encoding="utf-8"), fig_id, alt)
            png = rel_href(self.page["href"], f"figures/static/ch{c}/{fig_id}.png")
            if not png_path.is_file():
                self.warnings.append(
                    f"{self.path}:{line_at(text, start)}: missing PNG fallback {png_path}."
                )
            cap_html = self.render_rich_text(f"Figure {c}.{s}.{n} {caption}".strip())
            html = (
                f'<figure class="tb-figure tb-figure--static" '
                f'id="{htmlmod.escape(fig_id, quote=True)}">'
                f'<div class="tb-figure__svg">{svg}</div>'
                f'<img class="tb-figure__print-fallback" src="{htmlmod.escape(png, quote=True)}" '
                f'alt="{htmlmod.escape(alt, quote=True)}">'
                f'<noscript><img src="{htmlmod.escape(png, quote=True)}" '
                f'alt="{htmlmod.escape(alt, quote=True)}"></noscript>'
                f"<figcaption>{cap_html}</figcaption>"
                f"</figure>"
            )
            return self.stash_html(html)

        def raster(fig_id: str, filename: str, caption: str, alt: str, start: int) -> str:
            """OpenStax trial: an exact raster image from the source book."""
            fig_id = fig_id.strip()
            filename = filename.strip()
            alt = unescape_plain(alt.strip())
            parsed = parse_raster_id(fig_id)
            chapter = parsed[0] if parsed else self.page["chapter"]
            img_path = FIGURES_DIR / OPENSTAX_DIR_NAME / f"ch{chapter}" / filename
            if not img_path.is_file():
                raise LatexError(f"Missing figure image {img_path}.", self.path, line_at(text, start))
            src = rel_href(self.page["href"], f"figures/{OPENSTAX_DIR_NAME}/ch{chapter}/{filename}")
            size = image_size(img_path)
            dims = f' width="{size[0]}" height="{size[1]}"' if size else ""
            img = (
                f'<img class="tb-figure__img" src="{htmlmod.escape(src, quote=True)}"{dims} '
                f'alt="{htmlmod.escape(alt, quote=True)}" loading="lazy">'
            )
            if parsed:
                label = f"Figure {parsed[0]}.{parsed[1]}"
                cap_html = self.render_rich_text(caption.strip())
                figcap = (
                    f'<figcaption><span class="tb-figure__label">{label}</span> {cap_html}</figcaption>'
                )
                anchor = f' id="{htmlmod.escape(fig_id, quote=True)}"'
            else:
                figcap = ""
                anchor = ""
            return self.stash_html(
                f'<figure class="tb-figure tb-figure--raster"{anchor}>{img}{figcap}</figure>'
            )

        def component(start: int) -> tuple[str, int]:
            """\\interactive[caption]{kind}{expression}{options} -> a figure the assets/figures library mounts."""
            line = line_at(text, start)
            j = start + len("\\interactive")
            caption = ""
            while j < len(text) and text[j] in " \t":
                j += 1
            if j < len(text) and text[j] == "[":
                depth, k = 0, j
                while k < len(text):
                    if text[k] == "{":
                        depth += 1
                    elif text[k] == "}":
                        depth -= 1
                    elif text[k] == "]" and depth == 0:
                        break
                    k += 1
                if k >= len(text):
                    raise LatexError("\\interactive[caption] is missing its closing ].", self.path, line)
                caption, j = text[j + 1 : k].strip(), k + 1
            args: list[str] = []
            for _ in range(3):
                while j < len(text) and text[j] in " \t":
                    j += 1
                if j >= len(text) or text[j] != "{":
                    raise LatexError(
                        "\\interactive needs three arguments: {kind}{expression}{options}.", self.path, line
                    )
                arg, j = read_braced(text, j)
                args.append(arg.strip())
            kind, expr, raw_opts = args
            if kind not in FIGURE_COMPONENTS:
                raise LatexError(
                    f"Unknown figure component {kind!r} (use one of: {', '.join(sorted(FIGURE_COMPONENTS))}).",
                    self.path, line,
                )
            if not expr:
                raise LatexError("\\interactive needs an expression, e.g. z = x^2 - y^2.", self.path, line)
            options = parse_figure_options(raw_opts, kind, self.path, line)
            self.component_i += 1
            fig_id = f"ifig-{Path(self.page['href']).stem}-{self.component_i}"
            module = rel_href(self.page["href"], FIGURE_COMPONENT_MODULE)
            params = json.dumps({"expr": expr, "options": options}, ensure_ascii=False, separators=(",", ":"))
            cap_html = self.render_rich_text(caption) if caption else ""
            html = (
                f'<figure class="tb-figure tb-figure--interactive tb-figure--component" '
                f'id="{htmlmod.escape(fig_id, quote=True)}" '
                f'data-tb-figure="{htmlmod.escape(fig_id, quote=True)}" '
                f'data-tb-module="{htmlmod.escape(module, quote=True)}" '
                f'data-tb-component="{htmlmod.escape(kind, quote=True)}" '
                f'data-tb-params="{htmlmod.escape(params, quote=True)}">'
                f'<div class="tb-figure__mount"></div>'
                + (f"<figcaption>{cap_html}</figcaption>" if cap_html else "")
                + "</figure>"
            )
            return self.stash_html(html), j

        out: list[str] = []
        i = 0
        while i < len(text):
            positions = []
            m_comp = COMPONENT_RE.search(text, i)
            while m_comp and is_escaped(text, m_comp.start()):
                m_comp = COMPONENT_RE.search(text, m_comp.end())
            if m_comp:
                positions.append((m_comp.start(), "\\interactive", 3, "component"))
            for cmd, n_args, kind in (
                ("\\interactivefigure", 2, "interactive"),
                ("\\staticfigure", 3, "static"),
                ("\\rasterfigure", 4, "raster"),
                ("\\rasterimage", 2, "rimage"),
            ):
                start = text.find(cmd, i)
                if start >= 0 and not is_escaped(text, start):
                    positions.append((start, cmd, n_args, kind))
            if not positions:
                out.append(text[i:])
                break
            start, cmd, n_args, kind = min(positions, key=lambda t: t[0])
            out.append(text[i:start])
            if kind == "component":
                html, i = component(start)
                out.append(html)
                continue
            args, after = take_args(start, n_args, cmd)
            if kind == "raster":
                out.append(raster(args[0], args[1], args[2], args[3], start))
            elif kind == "rimage":
                out.append(raster("img", args[0], "", args[1], start))
            elif kind == "interactive":
                out.append(interactive(args[0], args[1], start))
            else:
                out.append(static(args[0], args[1], args[2], start))
            i = after
        return "".join(out)

    def replace_refs(self, text: str) -> str:
        def repl(match: re.Match) -> str:
            is_eq = match.group(1) == "eqref"
            name = match.group(2).strip()
            target = self.index.by_name.get(name)
            if target is None:
                raise LatexError(
                    f"Unresolved \\{'eqref' if is_eq else 'ref'}{{{name}}}.",
                    self.path,
                    line_at(text, match.start()),
                )
            label_text = target.eqref_text if is_eq else target.number
            html = (
                f'<a class="tb-ref" href="{htmlmod.escape(rel_href(self.page["href"], target.href), quote=True)}">'
                f"{htmlmod.escape(label_text)}</a>"
            )
            return self.stash_html(html)

        return REF_RE.sub(repl, text)

    def replace_terms(self, text: str) -> str:
        """Replace \\term{key}{display} with a glossary popup trigger."""
        out: list[str] = []
        i = 0
        while True:
            start = text.find("\\term", i)
            if start < 0:
                out.append(text[i:])
                break
            if is_escaped(text, start) or (
                start + 5 < len(text) and text[start + 5].isalpha()
            ):
                out.append(text[i : start + 5])
                i = start + 5
                continue
            j = start + 5
            while j < len(text) and text[j] in " \t":
                j += 1
            if j >= len(text) or text[j] != "{":
                raise LatexError(
                    r"\term requires two arguments: \term{key}{display text}.",
                    self.path,
                    line_at(text, start),
                )
            try:
                key, after_key = read_braced(text, j)
                while after_key < len(text) and text[after_key] in " \t":
                    after_key += 1
                if after_key >= len(text) or text[after_key] != "{":
                    raise LatexError(
                        r"\term requires two arguments: \term{key}{display text}.",
                        self.path,
                        line_at(text, start),
                    )
                display, after = read_braced(text, after_key)
            except LatexError as exc:
                if "two arguments" in str(exc):
                    raise
                raise LatexError(str(exc), self.path, line_at(text, start)) from exc
            key = key.strip()
            if not key:
                raise LatexError(r"\term is missing a glossary key.", self.path, line_at(text, start))
            if key not in self.glossary:
                raise LatexError(
                    f"Unknown glossary key {key!r}. Add it to content/glossary.yaml.",
                    self.path,
                    line_at(text, start),
                )
            entry = self.glossary[key]
            self.term_i += 1
            panel_id = f"term-popup-{sanitize_id(key)}-{self.term_i}"
            display_html = display  # may already contain math slots
            definition_html = render_tex_fragment(
                entry["definition"], self.macros, GLOSSARY_PATH
            )
            html = (
                f'<span class="help-tip help-tip--term">'
                f'<button type="button" class="help-tip__btn term__trigger" '
                f'aria-expanded="false" aria-controls="{htmlmod.escape(panel_id, quote=True)}">'
                f'<dfn class="term" data-term="{htmlmod.escape(key, quote=True)}">{display_html}</dfn>'
                f"</button>"
                f'<span class="help-tip__panel term-popup" id="{htmlmod.escape(panel_id, quote=True)}" '
                f'role="dialog" aria-label="{htmlmod.escape(entry["term"], quote=True)}" hidden>'
                f'<span class="term-popup__term">{htmlmod.escape(entry["term"])}</span>'
                f'<span class="term-popup__def">{definition_html}</span>'
                f"</span></span>"
            )
            self.terms.append(
                {
                    "key": key,
                    "term": entry["term"],
                    "display": re.sub(r"ZZ(?:HTML|MATH)ZZ\d+ZZ", "", display).strip(),
                    "id": panel_id,
                    "page": self.page["href"],
                    "href": f"{self.page['href']}#{panel_id}",
                    "number_label": self.page.get("number_label", ""),
                    "title": self.page.get("subsection_title", ""),
                }
            )
            out.append(text[i:start])
            out.append(self.stash_html(html))
            i = after
        return "".join(out)

    def replace_delims(self, text: str) -> str:
        """Extract $...$, \\(...\\), \\[...\\], and $$...$$, numbering labeled displays."""
        out: list[str] = []
        i = 0
        n = len(text)
        while i < n:
            if text.startswith("$$", i) and not is_escaped(text, i):
                i = self._take_display(text, i, "$$", 2, out)
                continue
            if text.startswith("\\[", i) and not is_escaped(text, i):
                i = self._take_display(text, i, "\\]", 2, out)
                continue
            if text.startswith("\\(", i) and not is_escaped(text, i):
                line = line_at(text, i)
                end = _find_closer(text, i + 2, "\\)")
                if end is None:
                    raise LatexError("Unclosed \\(.", self.path, line)
                out.append(self.stash_math(text[i + 2 : end], False, line))
                i = end + 2
                continue
            if text[i] == "$" and not is_escaped(text, i):
                line = line_at(text, i)
                end = _find_closer(text, i + 1, "$")
                if end is None:
                    raise LatexError("Unclosed $.", self.path, line)
                out.append(self.stash_math(text[i + 1 : end], False, line))
                i = end + 1
                continue
            out.append(text[i])
            i += 1
        return "".join(out)

    def _take_display(self, text: str, i: int, closer: str, open_len: int, out: list[str]) -> int:
        line = line_at(text, i)
        end = _find_closer(text, i + open_len, closer)
        if end is None:
            raise LatexError(f"Unclosed {closer}.", self.path, line)
        body = text[i + open_len : end]
        if first_label(body) or TAG_RE.search(body):
            env, numbers, labels = self._next_eq("equation", line)
            tex = _apply_math_tags("equation", body, numbers)
            out.append(self._anchored_math(tex, labels, line))
        else:
            out.append(self.stash_math(body, True, line))
        return end + len(closer)

    def _next_eq(self, env: str, line: int):
        nums = self.page.get("_eq_numbers") or []
        if self.eq_i >= len(nums):
            raise LatexError(f"Internal error: missing equation number for {env}.", self.path, line)
        got = nums[self.eq_i]
        self.eq_i += 1
        return got

    def _anchored_math(self, tex: str, labels: list[str | None], line: int) -> str:
        anchor = ""
        for lab in labels:
            if lab:
                anchor += (
                    f'<span class="tb-eq-anchor" id="'
                    f'{htmlmod.escape(sanitize_id(lab), quote=True)}"></span>'
                )
        math_slot = self.stash_math(tex, True, line)
        return (self.stash_html(anchor) + math_slot) if anchor else math_slot

    def replace_envs(self, text: str) -> str:
        pieces: list[str] = []
        i = 0
        while i < len(text):
            begin = BEGIN_RE.search(text, i)
            if not begin:
                pieces.append(text[i:])
                break
            env = begin.group(1)
            pieces.append(text[i : begin.start()])
            _title, body_start = read_optional_title(text, begin.end())
            title = _title
            try:
                inner_end, after = find_matching_end(text, env, body_start)
            except LatexError as exc:
                raise LatexError(str(exc), self.path, line_at(text, begin.start())) from exc
            body = text[body_start:inner_end]
            line = line_at(text, begin.start())
            if env in BOX_ENVS:
                body = strip_box_meta(body)

            if env == "tip":
                inner = self.replace_envs(strip_labels(body))
                inner_html = cleanup_html(self.restore_html(run_pandoc(inner, self.path)))
                self.tip_i += 1
                title_html = self.render_rich_text(title) if title else None
                pieces.append(self.stash_html(render_tip(inner_html, title_html, self.page, self.tip_i, already_html=True)))
            elif env == "checkpoint":
                options = parse_checkpoint_options(title, self.path, line)
                prompt, choices, hint, explanation = extract_checkpoint_inners(body, self.path)
                inner = self.replace_envs(strip_labels(prompt))
                prompt_html = cleanup_html(self.restore_html(run_pandoc(inner, self.path)))
                choice_html = []
                for choice in choices:
                    rendered = cleanup_html(
                        self.restore_html(run_pandoc(self.replace_envs(choice["text"]), self.path))
                    )
                    if rendered.startswith("<p>") and rendered.endswith("</p>") and rendered.count("<p>") == 1:
                        rendered = rendered[3:-4].strip()
                    choice_html.append(rendered)
                boxes = self.page.get("_box_numbers") or []
                if self.box_i >= len(boxes):
                    raise LatexError(f"Internal error: missing number for {env}.", self.path, line)
                _env, number, label = boxes[self.box_i]
                self.box_i += 1
                hint_html = ""
                if hint:
                    hint_html = cleanup_html(
                        self.restore_html(run_pandoc(self.replace_envs(hint), self.path))
                    )
                    if hint_html.startswith("<p>") and hint_html.endswith("</p>") and hint_html.count("<p>") == 1:
                        hint_html = hint_html[3:-4].strip()
                explanation_html = ""
                if explanation:
                    explanation_html = cleanup_html(
                        self.restore_html(run_pandoc(self.replace_envs(explanation), self.path))
                    )
                    if explanation_html.startswith("<p>") and explanation_html.endswith("</p>") and explanation_html.count("<p>") == 1:
                        explanation_html = explanation_html[3:-4].strip()
                pieces.append(self.stash_html(self.render_checkpoint(
                    number, label, options, prompt_html, choices, choice_html,
                    hint, explanation, hint_html, explanation_html,
                )))
            elif env in BOX_ENVS or env in COLLAPSIBLE_ENVS:
                tech = False
                box_title = title
                if env == "exercise":
                    tech, box_title = parse_exercise_options(title)
                # Take this box's number before converting its body: numbers are
                # listed outer box first, then boxes nested inside it.
                number = label = None
                if env in BOX_ENVS:
                    boxes = self.page.get("_box_numbers") or []
                    if self.box_i >= len(boxes):
                        raise LatexError(f"Internal error: missing number for {env}.", self.path, line)
                    _env, number, label = boxes[self.box_i]
                    self.box_i += 1
                example_parts: tuple[str, str, str] | None = None
                if env in ("example", "exercise"):
                    example_parts = self.render_example_parts(strip_labels(body))
                    inner_html = example_parts[0]
                else:
                    inner = self.replace_envs(strip_labels(body))
                    inner_html = cleanup_html(self.restore_html(run_pandoc(inner, self.path)))
                if env in BOX_ENVS:
                    title_html = self.render_rich_text(box_title) if box_title else ""
                    if example_parts is not None:
                        pieces.append(self.stash_html(render_example(
                            env, number, title_html, inner_html, example_parts[1], example_parts[2], label,
                            tech=tech,
                        )))
                    elif env == "definition" or env in NOTE_BOX_ENVS:
                        pieces.append(self.stash_html(render_card(
                            env, number, title_html, inner_html, label
                        )))
                    else:
                        pieces.append(self.stash_html(render_box(
                            env, number, title_html, inner_html, label, tech=tech, title_is_html=True
                        )))
                else:
                    pieces.append(self.stash_html(render_collapsible(env, inner_html)))
            elif env in MATH_ENVS:
                if env in NUMBERED_MATH_ENVS:
                    _e, numbers, labels = self._next_eq(env, line)
                    tex = _apply_math_tags(env, body, numbers)
                    pieces.append(self._anchored_math(tex, labels, line))
                else:
                    tex = f"\\begin{{{env}}}{strip_labels(body)}\\end{{{env}}}"
                    pieces.append(self.stash_math(tex, True, line))
            else:
                # Leave itemize etc. for Pandoc, but convert nested boxes/math first.
                converted = self.replace_envs(body)
                opt = f"[{_title}]" if _title is not None else ""
                pieces.append(f"\\begin{{{env}}}{opt}{converted}\\end{{{env}}}")
            i = after
        return "".join(pieces)


    def render_example_parts(self, body: str) -> tuple[str, str, str]:
        """Split an example body into (problem, approach, solution) HTML.

        A top-level \\begin{approach}...\\end{approach} marks the "How to Approach"
        callout. Top-level \\begin{solution}...\\end{solution} blocks become the
        hidden worked solution. An approach written inside the solution is lifted
        out so it still renders as the callout above the solution.
        """
        problem, approaches, solutions = split_example_parts(body)
        lifted: list[str] = []
        kept: list[str] = []
        for sol in solutions:
            rest, inner_approaches, _ = split_example_parts(sol, envs=("approach",))
            lifted.extend(inner_approaches)
            kept.append(rest)
        approaches = approaches + lifted

        def render(tex: str) -> str:
            if not tex.strip():
                return ""
            return cleanup_html(
                self.restore_html(run_pandoc(self.replace_envs(tex), self.path))
            )

        return (
            render(problem),
            "".join(render(a) for a in approaches),
            "".join(render(k) for k in kept),
        )

    def render_checkpoint(
        self,
        number: str,
        label: str | None,
        options: dict[str, str],
        prompt_html: str,
        choices: list[dict],
        choice_html: list[str],
        hint: str | None,
        explanation: str | None,
        hint_html: str = "",
        explanation_html: str = "",
    ) -> str:
        payload = {key: options[key] for key in CHECKPOINT_OPTION_KEYS if key in options}
        if "multi" in payload:
            payload["multi"] = payload["multi"].strip().lower() in {"true", "1", "yes"}
        if choices:
            payload["choices"] = [
                {"text": self.slots_to_tex(ch["text"]), "correct": bool(ch["correct"])}
                for ch in choices
            ]
        if hint:
            payload["hint"] = self.slots_to_tex(hint)
        if explanation:
            payload["explanation"] = self.slots_to_tex(explanation)
        data = htmlmod.escape(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), quote=True)
        anchor = f' id="{htmlmod.escape(sanitize_id(label), quote=True)}"' if label else ""
        items = []
        for html in choice_html:
            items.append(f"<li>{html}</li>")
        choices_block = (
            f'<ul class="checkpoint__choices">{"".join(items)}</ul>' if items else ""
        )
        out = (
            f'<section class="checkpoint"{anchor} data-checkpoint="{data}">'
            f"<h3 class=\"checkpoint__heading\">"
            f'<span class="env-label env-label--checkpoint">Quick Check {number}</span></h3>'
            f'<div class="checkpoint__prompt">{prompt_html}</div>'
            f"{choices_block}"
            f'<p class="checkpoint__soon">Interactive answer checking coming soon</p>'
        )
        if hint_html:
            out += f'<template class="checkpoint__hint">{hint_html}</template>'
        if explanation_html:
            out += f'<template class="checkpoint__explanation">{explanation_html}</template>'
        out += "</section>"
        return out

    def replace_sections(self, text: str) -> str:
        out: list[str] = []
        i = 0
        tag_for = {"section": "h2", "subsection": "h3", "subsubsection": "h4"}
        while True:
            match = SECTION_RE.search(text, i)
            if not match:
                out.append(text[i:])
                break
            out.append(text[i : match.start()])
            level = match.group(1)
            brace = match.end() - 1
            try:
                title, after = read_braced(text, brace)
            except LatexError as exc:
                raise LatexError(str(exc), self.path, line_at(text, match.start())) from exc
            lab = re.match(r"\s*\\label\{([^}]*)\}", text[after:])
            anchor = ""
            if lab:
                after = after + lab.end()
                anchor = f' id="{htmlmod.escape(sanitize_id(lab.group(1).strip()), quote=True)}"'
            tag = tag_for[level]
            out.append(self.stash_html(f"<{tag}{anchor}>{title}</{tag}>"))
            i = after
        return "".join(out)


def convert_tex_page(
    page: dict,
    index: LabelIndex,
    macros: dict[str, str],
    warnings: list[str],
    glossary: dict[str, dict] | None = None,
) -> str:
    converter = TexConverter(page, index, macros, warnings, glossary=glossary)
    html = converter.convert()
    page["terms"] = converter.terms
    return html


def render_tip(
    inner: str,
    title: str | None,
    page: dict,
    n: int,
    already_html: bool = False,
) -> str:
    """Unnumbered help-tip box. Supported, but not a polished primary environment."""
    slug = sanitize_id(page.get("slug") or Path(page["href"]).stem)
    panel_id = f"tip-{slug}-{n}"
    if title:
        label = title if already_html else htmlmod.escape(title)
    else:
        label = "Tip"
    return (
        f'<aside class="help-tip help-tip--box">'
        f'<button type="button" class="help-tip__btn" aria-expanded="false" '
        f'aria-controls="{panel_id}">{label} '
        f'<span class="guillemet" aria-hidden="true">»</span></button>'
        f'<div class="help-tip__panel" id="{panel_id}" hidden>{inner}</div>'
        f"</aside>"
    )


def render_tex_fragment(tex: str, macros: dict[str, str], path: Path | None = None) -> str:
    """Render a short TeX fragment (glossary definitions) to HTML."""
    if not tex or not tex.strip():
        return ""
    page = {
        "source": path or GLOSSARY_PATH,
        "body": tex,
        "href": "glossary.html",
        "chapter": 0,
        "section": 0,
        "section_label": "0",
        "slug": "glossary",
        "number_label": "",
        "subsection_title": "Glossary",
    }
    # Avoid recursing into \term inside a definition.
    converter = TexConverter(page, LabelIndex(), macros, [], glossary={})
    text = strip_tex_comments(tex)
    text = converter.replace_delims(text)
    fragment = run_pandoc(text, page["source"])
    fragment = converter.restore_html(fragment)
    rendered = render_math_items(converter.math_items, macros)
    fragment = restore_math_slots(fragment, rendered)
    fragment = cleanup_html(fragment).strip()
    # A short definition is usually one paragraph; unwrap so it can live in a popup.
    if fragment.startswith("<p>") and fragment.endswith("</p>") and fragment.count("<p>") == 1:
        fragment = fragment[3:-4].strip()
    return fragment



def split_example_parts(
    body: str, envs: tuple[str, ...] = ("solution", "approach")
) -> tuple[str, list[str], list[str]]:
    """Cut top-level approach/solution environments out of an example body.

    Returns (rest, approaches, solutions) where each list holds the raw TeX
    inside one environment. Only the listed environments are cut out.
    """
    pattern = re.compile(r"\\begin\{(" + "|".join(re.escape(e) for e in envs) + r")\}")
    rest: list[str] = []
    approaches: list[str] = []
    solutions: list[str] = []
    i = 0
    while True:
        match = pattern.search(body, i)
        if not match:
            rest.append(body[i:])
            break
        rest.append(body[i : match.start()])
        env = match.group(1)
        inner_end, after = find_matching_end(body, env, match.end())
        (approaches if env == "approach" else solutions).append(body[match.end() : inner_end])
        i = after
    return "".join(rest), approaches, solutions


def _box_head(env: str, number: str, title: str | None) -> tuple[str, str]:
    """Return (bar_label_html, heading_html) for a card-style box."""
    label_text = box_label_text(env, number)
    label = f'<span class="box__label">{label_text}</span>'
    if title:
        heading = (
            f'<h3 class="box__title"><span class="box__sr">{label_text}: </span>{title}</h3>'
        )
    else:
        heading = f'<h3 class="box__sr">{label_text}</h3>'
    return label, heading


def render_card(env: str, number: str, title: str | None, inner: str, label: str | None) -> str:
    """Definition: header bar, left accent bar, always open (no toggle)."""
    bar_label, heading = _box_head(env, number, title)
    anchor = f' id="{htmlmod.escape(sanitize_id(label), quote=True)}"' if label else ""
    return (
        f'<section class="{env} box box--{env}"{anchor}>'
        f'<div class="box__bar">{bar_label}</div>'
        f'<div class="box__body">{heading}{inner}</div>'
        f"</section>"
    )


def render_example(
    env: str,
    number: str,
    title: str | None,
    problem: str,
    approach: str,
    solution: str,
    label: str | None,
    tech: bool = False,
) -> str:
    """Example or Exercise card. The answer/solution sits in a hidden panel behind Show/Hide.

    Exercises use the heading "Answer" (Michael's mockup). Examples keep "Solution".
    An exercise with no answer or solution gets the same header and no toggle.
    """
    bar_label, heading = _box_head(env, number, title)
    if tech:
        bar_label = (
            '<span class="tech-badge" title="Technology problem">T</span>' + bar_label
        )
    anchor = f' id="{htmlmod.escape(sanitize_id(label), quote=True)}"' if label else ""
    more_parts: list[str] = []
    panel_id = env + "-more-" + re.sub(r"[^A-Za-z0-9_-]", "-", box_label_text(env, number).lower())
    if label:
        panel_id = env + "-more-" + re.sub(r"[^A-Za-z0-9_-]", "-", label)
    if approach.strip():
        more_parts.append(
            f'<aside class="example__approach" aria-labelledby="{panel_id}-approach">'
            f'<h4 class="example__approach-heading" id="{panel_id}-approach">How to Approach</h4>'
            f"{approach}</aside>"
        )
    if solution.strip():
        # Exercises: "Answer" (the approved mockup). Examples: "Solution".
        answer_heading = "Answer" if env == "exercise" else "Solution"
        more_parts.append(
            f'<div class="example__solution">'
            f'<h4 class="example__solution-heading">{answer_heading}</h4>'
            f'<div class="solution__body">{solution}</div></div>'
        )
    toggle = ""
    panel = ""
    if more_parts:
        box_name = box_label_text(env, number)
        toggle_text = "Show Solution" if env == "exercise" else "Show"
        toggle = (
            f'<button type="button" class="box__toggle" data-box-toggle '
            f'aria-expanded="false" aria-controls="{panel_id}" '
            f'data-box-name="{htmlmod.escape(box_name, quote=True)}" '
            f'aria-label="Show solution for {htmlmod.escape(box_name, quote=True)}">'
            f'<span class="box__toggle-text">{toggle_text}</span>'
            f'<span class="box__toggle-icon" aria-hidden="true">\u25b8</span></button>'
        )
        panel = (
            f'<div class="{env}__more box__more" id="{panel_id}" hidden>'
            f'{"".join(more_parts)}</div>'
        )
    return (
        f'<section class="{env} box box--{env}"{anchor}>'
        f'<div class="box__bar">{bar_label}{toggle}</div>'
        f'<div class="box__body">{heading}{problem}</div>'
        f"{panel}"
        f"</section>"
    )



def render_box(
    env: str,
    number: str,
    title: str | None,
    inner: str,
    label: str | None,
    tech: bool = False,
    title_is_html: bool = False,
) -> str:
    display = ENV_DISPLAY_NAME[env]
    label_class = ENV_LABEL_CLASS[env]
    heading_class = ' class="exercise__heading"' if env == "exercise" else ""
    anchor = f' id="{htmlmod.escape(sanitize_id(label), quote=True)}"' if label else ""
    if title:
        title_inner = title if title_is_html else htmlmod.escape(title)
        title_html = f' <span class="env-title">{title_inner}</span>'
    else:
        title_html = ""
    badge = (
        '<span class="tech-badge" title="Technology problem">T</span>' if tech else ""
    )
    return (
        f'<section class="{env}"{anchor}>'
        f"<h3{heading_class}>{badge}<span class=\"{label_class}\">{box_label_text(env, number)}</span>"
        f"{title_html}</h3>{inner}</section>"
    )


def render_collapsible(env: str, inner: str) -> str:
    word = "Solution" if env == "solution" else "Note"
    body_class = "solution__body" if env == "solution" else "note__body"
    return (
        f'<details class="{env}">'
        f'<summary>{word} <span class="guillemet" aria-hidden="true">»</span></summary>'
        f'<div class="{body_class}">{inner}</div>'
        f"</details>"
    )


def _apply_math_tags(env: str, body: str, numbers: list[str | None]) -> str:
    body = strip_labels(body)
    if env == "equation":
        body = TAG_RE.sub("", body)
        number = numbers[0] if numbers else None
        if number:
            body = body.rstrip() + f"\\tag{{{number}}}"
        return f"\\begin{{equation}}{body}\\end{{equation}}"
    rows = _split_math_rows(body)
    out_rows = []
    for idx, row in enumerate(rows):
        row = TAG_RE.sub("", row)
        row = NONUMBER_RE.sub("", row)
        number = numbers[idx] if idx < len(numbers) else None
        if number:
            row = row.rstrip() + f"\\tag{{{number}}}"
        out_rows.append(row)
    inner = " \\\\\n".join(out_rows)
    return f"\\begin{{{env}}}{inner}\\end{{{env}}}"


def run_pandoc(tex: str, path: Path) -> str:
    if not tex.strip():
        return ""
    macros = MACROS_PATH.read_text(encoding="utf-8") + "\n" if MACROS_PATH.exists() else ""
    try:
        proc = subprocess.run(
            ["pandoc", "-f", "latex", "-t", "html5", "--mathjax", "--wrap=none"],
            input=macros + tex,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError as exc:
        raise LatexError(
            "Pandoc is not installed. Install the pandoc package and retry.", path
        ) from exc
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "pandoc failed").strip()
        raise LatexError(f"Pandoc failed: {err}", path)
    return proc.stdout


BLOCK_TAGS = (
    "section", "figure", "details", "div", "aside", "article",
    "blockquote", "table", "ul", "ol", "dl", "h1", "h2", "h3", "h4", "h5", "h6",
    "pre", "hr",
)

def _matching_span_end(html: str, start: int) -> int:
    """Return the index just after the closing </span> that matches start."""
    if not html.startswith("<span", start):
        return -1
    i = html.find(">", start)
    if i < 0:
        return -1
    i += 1
    depth = 1
    lower = html
    while i < len(lower) and depth:
        nxt_open = lower.find("<span", i)
        nxt_close = lower.find("</span>", i)
        if nxt_close < 0:
            return -1
        if nxt_open >= 0 and nxt_open < nxt_close:
            depth += 1
            i = nxt_open + 5
        else:
            depth -= 1
            i = nxt_close + 7
    return i


def tighten_math_ref_spacing(html: str) -> str:
    """Drop stray spaces Pandoc may leave around refs and inline math.

    - no space before punctuation after a ref or inline KaTeX
    - no space inside a .tb-ref link
    - no extra space between a nbsp (from TeX ~) and a following ref
    """
    if not html:
        return html
    html = re.sub(
        r'(<a class="tb-ref"[^>]*>)\s*([^<]*?)\s*(</a>)',
        lambda m: m.group(1) + m.group(2) + m.group(3),
        html,
    )
    html = re.sub(r"(</a>)\s+([.,;:!?])", r"\1\2", html)
    html = re.sub(r"(&nbsp;|&#160;|\xa0)\s+(<a class=\"tb-ref\")", r"\1\2", html)

    out: list[str] = []
    i = 0
    lower = html
    needle = '<span class="katex"'
    alt = "<span class='katex'"
    while True:
        a = lower.find(needle, i)
        b = lower.find(alt, i)
        if a < 0 and b < 0:
            out.append(html[i:])
            break
        start = a if (a >= 0 and (b < 0 or a < b)) else b
        out.append(html[i:start])
        end = _matching_span_end(html, start)
        if end < 0:
            out.append(html[start:])
            break
        out.append(html[start:end])
        j = end
        while j < len(html) and html[j] in " \t\n\r\f\v\u00a0":
            j += 1
        if j > end and j < len(html) and html[j] in ".,;:!?":
            # drop the whitespace before punctuation
            i = end
            # skip whitespace; next loop iteration is not used — just set i to end
            # and continue from end so punctuation is kept.
            i = end
            # consume whitespace now
            i = j
            continue
        i = end
    html = "".join(out)
    return html


def cleanup_html(html: str) -> str:
    """Unwrap block elements that Pandoc wrapped in a paragraph."""
    if not html:
        return html
    prev = None
    while prev != html:
        prev = html
        for tag in BLOCK_TAGS:
            html = re.sub(
                rf"<p>\s*(<{tag}\b[\s\S]*?</{tag}>)\s*</p>",
                r"\1",
                html,
                flags=re.I,
            )
            # Pandoc sometimes opens a <p> before a stashed block and
            # never writes the matching </p> (the next heading closes it).
            html = re.sub(rf"<p>\s*(<{tag}\b)", r"\1", html, flags=re.I)
            html = re.sub(rf"(</{tag}>)\s*</p>", r"\1", html, flags=re.I)
    html = re.sub(r'<span id="[^"]+"\s+label="[^"]+"></span>\s*', "", html)
    html = tighten_math_ref_spacing(html)
    return html


def restore_math_slots(html: str, rendered: list[str]) -> str:
    def repl(match: re.Match) -> str:
        return rendered[int(match.group(1))]

    html = re.sub(r"ZZMATHZZ(\d+)ZZ", repl, html)
    html = re.sub(
        r"<p>(<span class=\"katex-display\">.*?</span>)</p>",
        r"\1",
        html,
        flags=re.DOTALL,
    )
    return html


def render_math_items(items: list[dict], macros: dict[str, str]) -> list[str]:
    if not items:
        return []
    payload = {"macros": macros, "items": items}
    proc = subprocess.run(
        ["node", str(SCRIPTS_DIR / "render_math.js")],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        check=False,
    )
    if proc.stderr.strip():
        sys.stderr.write(proc.stderr)
    if not proc.stdout.strip():
        raise LatexError(f"KaTeX renderer returned no output (exit {proc.returncode}).")
    results = json.loads(proc.stdout)
    rendered = [""] * len(items)
    errors = []
    for result in results:
        idx = result.get("index", 0)
        if result.get("ok"):
            rendered[idx] = result["html"]
        else:
            item = items[idx]
            loc = f"{item.get('file', '?')}:{item.get('line', '?')}"
            tex = (result.get("tex") or "").replace("\n", " ")
            errors.append(f"{loc}: KaTeX failed: {result.get('error')}  (tex: {tex})")
    if errors or proc.returncode != 0:
        raise LatexError("\n".join(errors) or "KaTeX failed to render math.")
    return rendered


# ---------------------------------------------------------------------------
# SVG sanitization
# ---------------------------------------------------------------------------

ON_ATTR = re.compile(r"^on[A-Za-z]+$")
URL_REF = re.compile(r"url\(#([^)]+)\)", re.I)


def sanitize_svg(svg_text: str, fig_id: str, alt: str) -> str:
    cleaned = re.sub(r"<\?xml[^?]*\?>", "", svg_text, flags=re.I)
    cleaned = re.sub(r"<!DOCTYPE[^>]+>", "", cleaned, flags=re.I | re.S)
    try:
        root = ET.fromstring(cleaned)
    except ET.ParseError as exc:
        raise LatexError(f"Could not parse SVG for {fig_id}: {exc}") from exc

    prefix = fig_id + "-"
    _strip_and_prefix(root, prefix)
    if _local_name(root.tag) == "svg":
        root.set("role", "img")
        root.set("aria-label", alt)
    return ET.tostring(root, encoding="unicode")


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def _strip_and_prefix(elem: ET.Element, prefix: str) -> None:
    for child in list(elem):
        if _local_name(child.tag) == "script":
            elem.remove(child)
            continue
        _strip_and_prefix(child, prefix)

    doomed = []
    updates = {}
    for attr, value in list(elem.attrib.items()):
        local = _local_name(attr)
        if ON_ATTR.match(local):
            doomed.append(attr)
            continue
        if local.lower() == "id":
            updates[attr] = prefix + value
            continue
        if local.lower() == "href" or local.lower().endswith("href"):
            if value.startswith("#"):
                updates[attr] = "#" + prefix + value[1:]
            continue
        if "url(#" in value:
            updates[attr] = URL_REF.sub(lambda m, p=prefix: f"url(#{p}{m.group(1)})", value)
    for attr in doomed:
        del elem.attrib[attr]
    elem.attrib.update(updates)


# ---------------------------------------------------------------------------
# Public helpers used by the test script
# ---------------------------------------------------------------------------

def validate_tex_source(path: Path, macros: dict[str, str] | None = None) -> None:
    """Raise LatexError if the file has an unknown macro or environment."""
    text = path.read_text(encoding="utf-8")
    parse_tex_header(text, path)  # validate the header, if any
    macros = macros if macros is not None else load_macros()
    # Scan the full file so error lines match the source on disk.
    check_section_forbidden(text, path)
    check_unknowns(strip_tex_comments(text), path, macros)


def resolve_refs_in_source(path: Path, index: LabelIndex, macros: dict[str, str] | None = None) -> None:
    """Raise LatexError on the first unresolved \\ref or \\eqref."""
    text = path.read_text(encoding="utf-8")
    parse_tex_header(text, path)
    macros = macros if macros is not None else load_macros()
    body = strip_tex_comments(text)
    check_unknowns(body, path, macros)

    def check_ref(match: re.Match) -> str:
        name = match.group(2).strip()
        if name not in index.by_name:
            raise LatexError(
                f"Unresolved \\{match.group(1)}{{{name}}}.",
                path,
                line_at(body, match.start()),
            )
        return match.group(0)

    REF_RE.sub(check_ref, body)
