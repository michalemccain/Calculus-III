#!/usr/bin/env python3
"""Build static textbook pages from LaTeX (primary) or Markdown subsections.

A change to templates/ or assets/ is picked up on the next run and
applied to every page. Math is rendered with KaTeX at build time;
any KaTeX error fails the build.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from site_lock import acquire_lock, publish_staging, release_lock
from search_index import dump_index, extract_page, glossary_records

import markdown
import yaml
from jinja2 import Environment, FileSystemLoader, select_autoescape
from markdown.extensions.toc import slugify as md_slugify

from latex_pipeline import (
    LatexError,
    LabelIndex,
    collect_page_labels,
    convert_tex_page,
    load_glossary,
    load_macros,
    parse_tex_header,
    rel_href,
    render_tex_fragment,
)

ROOT = Path(__file__).resolve().parents[1]
CONTENT_DIR = ROOT / "content"
TEMPLATE_DIR = ROOT / "templates"
ASSET_DIR = ROOT / "assets"
OUTPUT_DIR = ROOT / "site-output"
BOOK_FILE = ROOT / "book.yaml"
RENDER_MATH = ROOT / "scripts" / "render_math.js"

FRONT_MATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n?", re.DOTALL)
FENCE_RE = re.compile(r"(^```.*?^```)", re.MULTILINE | re.DOTALL)
INLINE_CODE_RE = re.compile(r"`[^`]+`")
# Display math first, then inline. Allow whitespace inside delimiters.
DISPLAY_RE = re.compile(r"\$\$(.+?)\$\$|\\\[(.+?)\\\]", re.DOTALL)
INLINE_RE = re.compile(r"(?<!\$)\$(?!\$)(.+?)(?<!\$)\$(?!\$)|\\\((.+?)\\\)", re.DOTALL)
SLOT_RE = re.compile(r"@@MATH(\d+)@@")


class BuildError(Exception):
    pass


def load_book() -> dict:
    data = yaml.safe_load(BOOK_FILE.read_text(encoding="utf-8")) or {}
    data.setdefault("title", "Calculus III")
    data.setdefault("subtitle", "")
    data.setdefault("author", "")
    data.setdefault("institution", "")
    data.setdefault("description", "")
    return data


def parse_front_matter(text: str) -> tuple[dict, str]:
    match = FRONT_MATTER_RE.match(text)
    if not match:
        raise BuildError("Missing YAML front matter (opening and closing ---).")
    meta = yaml.safe_load(match.group(1)) or {}
    body = text[match.end() :]
    return meta, body


def required_int(meta: dict, key: str, path: Path) -> int:
    if key not in meta:
        raise BuildError(f"{path.name}: front matter is missing '{key}'.")
    try:
        return int(meta[key])
    except (TypeError, ValueError) as exc:
        raise BuildError(f"{path.name}: '{key}' must be an integer.") from exc


def slugify_title(title: str) -> str:
    return md_slugify(title, "-")


def page_slug(meta: dict, source: Path) -> str:
    # Keep the source filename stem so authors can write stable relative links.
    return source.stem


def number_label(chapter: int, section: int, subsection: int) -> str:
    return f"{chapter}.{section}.{subsection}"


def section_label(chapter: int, section: int) -> str:
    return f"{chapter}.{section}"


def is_exercises_entry(sub: dict) -> bool:
    """True for the section exercises page (yaml flag or canonical filename)."""
    if sub.get("exercises"):
        return True
    return str(sub.get("file", "")).endswith("section-exercises.tex")


def exercises_title(chapter: int, section: int, title: str) -> str:
    """Always 'Section X.Y Exercises', even if a source title was shortened to 'Exercises'."""
    expected = f"Section {section_label(chapter, section)} Exercises"
    stripped = title.strip()
    if stripped in {"Exercises", "Section Exercises"} or not stripped:
        return expected
    return stripped


def nav_label(number: str, title: str) -> str:
    """Visible name for headings, breadcrumbs, the pager, and <title>."""
    number = (number or "").strip()
    return f"{number} {title}".strip() if number else title


def href_for(slug: str) -> str:
    return f"{slug}.html"


def extract_math(body: str) -> tuple[str, list[dict]]:
    """Replace TeX with slots, skipping fenced and inline code."""
    items: list[dict] = []
    pieces: list[str] = []
    last = 0

    def add_math(tex: str, display: bool) -> str:
        items.append({"tex": tex.strip(), "display": display})
        return f"@@MATH{len(items) - 1}@@"

    def handle_text(text: str) -> str:
        def display_sub(match: re.Match) -> str:
            tex = match.group(1) if match.group(1) is not None else match.group(2)
            return add_math(tex, True)

        text = DISPLAY_RE.sub(display_sub, text)

        def inline_sub(match: re.Match) -> str:
            tex = match.group(1) if match.group(1) is not None else match.group(2)
            return add_math(tex, False)

        return INLINE_RE.sub(inline_sub, text)

    # Protect fenced code, then inline code, then extract math from the rest.
    for fence in FENCE_RE.finditer(body):
        pieces.append(handle_inline_and_math(body[last : fence.start()], handle_text))
        pieces.append(fence.group(0))
        last = fence.end()
    pieces.append(handle_inline_and_math(body[last:], handle_text))
    return "".join(pieces), items


def handle_inline_and_math(text: str, handle_text) -> str:
    parts: list[str] = []
    last = 0
    for code in INLINE_CODE_RE.finditer(text):
        parts.append(handle_text(text[last : code.start()]))
        parts.append(code.group(0))
        last = code.end()
    parts.append(handle_text(text[last:]))
    return "".join(parts)


def render_math(items: list[dict], source: Path, macros: dict | None = None) -> list[str]:
    if not items:
        return []
    node_modules = ROOT / "node_modules" / "katex"
    if not node_modules.exists():
        raise BuildError(
            "KaTeX is not installed. From the project root run: npm install"
        )
    proc = subprocess.run(
        ["node", str(RENDER_MATH)],
        input=json.dumps({"macros": macros or {}, "items": items}),
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        check=False,
    )
    if proc.stderr.strip():
        sys.stderr.write(proc.stderr)
    if not proc.stdout.strip():
        raise BuildError(
            f"{source.name}: KaTeX renderer returned no output "
            f"(exit {proc.returncode})."
        )
    try:
        results = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise BuildError(
            f"{source.name}: KaTeX renderer returned invalid JSON."
        ) from exc

    errors = [r for r in results if not r.get("ok")]
    if errors or proc.returncode != 0:
        lines = [f"{source.name}: KaTeX failed to render {len(errors)} expression(s):"]
        for err in errors:
            tex = (err.get("tex") or "").replace("\n", " ")
            lines.append(
                f"  [{err.get('index')}] {err.get('error')}  (tex: {tex})"
            )
        raise BuildError("\n".join(lines))
    return [r["html"] for r in results]


def restore_math(html: str, rendered: list[str], source: Path) -> str:
    def replace(match: re.Match) -> str:
        index = int(match.group(1))
        if index >= len(rendered):
            raise BuildError(f"{source.name}: missing rendered math slot {index}.")
        return rendered[index]

    html = SLOT_RE.sub(replace, html)
    # Display math must not stay wrapped in a paragraph.
    html = re.sub(
        r"<p>(<span class=\"katex-display\">.*?</span>)</p>",
        r"\1",
        html,
        flags=re.DOTALL,
    )
    leftover = SLOT_RE.search(html)
    if leftover:
        raise BuildError(f"{source.name}: unresolved math slot {leftover.group(0)}.")
    return html


def markdown_to_html(body: str) -> str:
    return markdown.markdown(
        body,
        extensions=[
            "extra",
            "sane_lists",
            "smarty",
            "toc",
            "attr_list",
        ],
        extension_configs={
            "toc": {"permalink": False, "slugify": md_slugify},
        },
        output_format="html5",
    )


def load_pages(book: dict, dev: bool = False, drafts: bool = False) -> tuple[list[dict], list[dict], list[str]]:
    """Load subsection pages in book.yaml toc order.

    The toc is the single source for the sidebar, breadcrumbs, and
    previous/next links. Content files supply the body (and may repeat
    chapter/section/subsection numbers for a consistency check).

    Chapter 0 (pipeline tests and placeholders) is included only in a
    --dev / TB_DEV build so it is not visible to students.

    Sections marked draft: true (imported but not approved) are included
    only when drafts=True (the --preview build). The live build skips them,
    and a chapter with no published sections is left out of the contents.
    """
    toc_data = book.get("toc")
    if not toc_data:
        raise BuildError("book.yaml must define a toc: list of chapters.")

    pages: list[dict] = []
    toc: list[dict] = []
    seen_files: set[str] = set()
    seen_slugs: dict[str, str] = {}

    for ch in toc_data:
        chapter_num = int(ch["chapter"])
        if chapter_num == 0 and not dev:
            # Keep the files "seen" so they are not warned as unlisted drafts.
            for sec in ch.get("sections") or []:
                for sub in sec.get("subsections") or []:
                    if sub.get("file"):
                        seen_files.add(sub["file"])
            continue
        chapter_title = str(ch["title"])
        chapter_entry = {
            "number": chapter_num,
            "title": chapter_title,
            "href": None,
            "sections": [],
        }
        for sec in ch.get("sections") or []:
            if sec.get("draft") and not drafts:
                for sub in sec.get("subsections") or []:
                    if sub.get("file"):
                        seen_files.add(sub["file"])
                continue
        # (drafts filtered above; the loop below sees only sections to build)
        visible = [sec for sec in ch.get("sections") or [] if drafts or not sec.get("draft")]
        if visible:
            toc.append(chapter_entry)
        for sec in visible:
            section_num = int(sec["section"])
            section_title = str(sec["title"])
            section_entry = {
                "number": section_num,
                "title": section_title,
                "number_label": section_label(chapter_num, section_num),
                "href": None,
                "subsections": [],
                "draft": bool(sec.get("draft", False)),
            }
            chapter_entry["sections"].append(section_entry)
            for sub in sec.get("subsections") or []:
                filename = sub["file"]
                path = CONTENT_DIR / filename
                if not path.exists():
                    raise BuildError(f"toc refers to missing file: {filename}")
                if filename in seen_files:
                    raise BuildError(f"Duplicate toc entry: {filename}")
                seen_files.add(filename)
                raw = path.read_text(encoding="utf-8")
                if path.suffix == ".tex":
                    try:
                        meta, body = parse_tex_header(raw, path)
                    except LatexError as exc:
                        raise BuildError(str(exc)) from exc
                    if not raw.lstrip().startswith("%---"):
                        raise BuildError(
                            f"{filename}: missing %--- header. Each section file "
                            "needs chapter, section, subsection, and title."
                        )
                    missing_keys = [
                        key for key in ("chapter", "section", "subsection", "title")
                        if key not in meta
                    ]
                    if missing_keys:
                        raise BuildError(
                            f"{filename}: %--- header is missing {', '.join(missing_keys)}."
                        )
                    # Keep a %--- comment header in the body so later error
                    # messages can name file:line against the on-disk source.
                    body = raw
                elif path.suffix == ".md":
                    meta, body = parse_front_matter(raw)
                else:
                    raise BuildError(
                        f"{filename}: unsupported source type (use .tex or .md)."
                    )
                subsection = int(sub["subsection"])
                for key, expected in (
                    ("chapter", chapter_num),
                    ("section", section_num),
                    ("subsection", subsection),
                ):
                    if key in meta and int(meta[key]) != expected:
                        raise BuildError(
                            f"{filename}: metadata {key}={meta[key]} "
                            f"does not match book.yaml toc ({expected})."
                        )
                exercises = is_exercises_entry(sub)
                title = str(sub["title"])
                if exercises:
                    title = exercises_title(chapter_num, section_num, title)
                slug = path.stem
                if slug in seen_slugs:
                    raise BuildError(
                        f"{filename}: output slug {slug!r} already used by "
                        f"{seen_slugs[slug]}. Filenames must be unique."
                    )
                seen_slugs[slug] = filename
                page = {
                    "source": path,
                    "body": body,
                    "chapter": chapter_num,
                    "chapter_title": chapter_title,
                    "section": section_num,
                    "section_title": section_title,
                    "subsection": subsection,
                    "subsection_title": title,
                    "placeholder": bool(
                        sub.get("placeholder", meta.get("placeholder", False))
                    ),
                    "slug": slug,
                    "href": href_for(slug),
                    "number_label": (
                        "" if (sub.get("intro") or exercises)
                        else number_label(chapter_num, section_num, subsection)
                    ),
                    "section_label": section_label(chapter_num, section_num),
                    "intro": bool(sub.get("intro", False)),
                    "exercises": exercises,
                    # OpenStax trial: attribution for imported sections.
                    "attribution": sec.get("source"),
                    "draft": bool(sec.get("draft", False)),
                }
                page["label"] = nav_label(page["number_label"], page["subsection_title"])
                pages.append(page)
                section_entry["subsections"].append(page)
                if section_entry["href"] is None:
                    section_entry["href"] = page["href"]
                if chapter_entry["href"] is None:
                    chapter_entry["href"] = page["href"]

    extras = []
    for path in sorted(CONTENT_DIR.rglob("*")):
        if not path.is_file():
            continue
        if path.name == "macros.tex":
            continue
        if path.suffix not in {".md", ".tex"}:
            continue
        rel = path.relative_to(CONTENT_DIR).as_posix()
        if rel.startswith("preview/"):
            continue  # preview-only pages (book.yaml preview_pages), built with --preview
        if rel not in seen_files:
            extras.append(rel)
    warnings: list[str] = []
    if extras:
        warnings.append(
            "Draft content not listed in book.yaml toc (warning only): "
            + ", ".join(extras)
        )
    if not pages:
        # A live build can have zero published sections when every section is
        # still a draft. Write the site shell (home, 404, glossary) with an
        # empty Contents. Dev and preview builds should still have pages.
        if dev or drafts:
            raise BuildError("book.yaml toc produced no pages.")
        warnings.append(
            "No published sections in book.yaml; writing the site shell only."
        )
        return pages, toc, warnings
    return pages, toc, warnings


def attach_navigation(pages: list[dict]) -> None:
    # First page of each (chapter, section), in reading order.
    first_of_section: list[dict] = []
    seen: set[tuple[int, int]] = set()
    for page in pages:
        key = (page["chapter"], page["section"])
        if key not in seen:
            seen.add(key)
            first_of_section.append(page)

    section_index = {
        (p["chapter"], p["section"]): i for i, p in enumerate(first_of_section)
    }

    for i, page in enumerate(pages):
        page["prev"] = pages[i - 1] if i > 0 else None
        page["next"] = pages[i + 1] if i + 1 < len(pages) else None
        s_i = section_index[(page["chapter"], page["section"])]
        page["prev_section"] = first_of_section[s_i - 1] if s_i > 0 else None
        page["next_section"] = (
            first_of_section[s_i + 1] if s_i + 1 < len(first_of_section) else None
        )


def copy_tree(src: Path, dest: Path) -> None:
    """Copy src to dest as real files (no symlinks) for a GitHub Pages artifact."""
    if dest.is_symlink() or dest.is_file():
        dest.unlink()
    elif dest.is_dir():
        shutil.rmtree(dest)
    if not src.exists():
        return
    if src.is_dir():
        shutil.copytree(src, dest, symlinks=False)
    else:
        shutil.copy2(src, dest)


def copy_assets() -> None:
    dest = OUTPUT_DIR / "assets"
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ASSET_DIR / "tokens.css", dest / "tokens.css")  # site settings, @imported by theme.css
    shutil.copy2(ASSET_DIR / "theme.css", dest / "theme.css")
    shutil.copy2(ASSET_DIR / "textbook.css", dest / "textbook.css")
    shutil.copy2(ASSET_DIR / "textbook.js", dest / "textbook.js")
    shutil.copy2(ASSET_DIR / "search.css", dest / "search.css")   # search dialog
    shutil.copy2(ASSET_DIR / "search.js", dest / "search.js")

    # Local KaTeX CSS + fonts (relative url(fonts/...)), used by the
    # template and by harness/*.html. Fall back to node_modules if needed.
    local_katex = ASSET_DIR / "katex.min.css"
    katex_dist = ROOT / "node_modules" / "katex" / "dist"
    if local_katex.is_file():
        shutil.copy2(local_katex, dest / "katex.min.css")
    elif (katex_dist / "katex.min.css").is_file():
        shutil.copy2(katex_dist / "katex.min.css", dest / "katex.min.css")
    else:
        raise BuildError("KaTeX CSS missing; expected assets/katex.min.css or node_modules/katex/dist.")

    fonts_dest = dest / "fonts"
    if fonts_dest.exists():
        shutil.rmtree(fonts_dest)
    fonts_dest.mkdir(parents=True)
    if (ASSET_DIR / "fonts").is_dir():
        for font in (ASSET_DIR / "fonts").iterdir():
            if font.is_file():
                shutil.copy2(font, fonts_dest / font.name)
    if (katex_dist / "fonts").is_dir():
        for font in (katex_dist / "fonts").iterdir():
            if font.is_file() and not (fonts_dest / font.name).exists():
                shutil.copy2(font, fonts_dest / font.name)

    css_path = dest / "katex.min.css"
    css = css_path.read_text(encoding="utf-8")
    if "url(fonts/" not in css and "url('fonts/" not in css and 'url("fonts/' not in css:
        css = css.replace("url(", "url(fonts/")
        css_path.write_text(css, encoding="utf-8")

    # Optional control-library files, owned by the controls worker.
    controls_js = ASSET_DIR / "tb-controls.js"
    if controls_js.is_file():
        shutil.copy2(controls_js, dest / "tb-controls.js")
    controls_dir = ASSET_DIR / "controls"
    if controls_dir.is_dir():
        shutil.copytree(controls_dir, dest / "controls", dirs_exist_ok=True)
    controls_css = ASSET_DIR / "controls.css"
    if controls_css.is_file():
        shutil.copy2(controls_css, dest / "controls.css")

    # Quick Check answer engine.
    questions_js = ASSET_DIR / "tb-questions.js"
    if questions_js.is_file():
        shutil.copy2(questions_js, dest / "tb-questions.js")
    questions_dir = ASSET_DIR / "questions"
    if questions_dir.is_dir():
        copy_tree(questions_dir, dest / "questions")
    questions_css = ASSET_DIR / "questions.css"
    if questions_css.is_file():
        shutil.copy2(questions_css, dest / "questions.css")

    # One-line interactive figure components (\\interactive{...}); see assets/figures/index.js.
    figures_lib = ASSET_DIR / "figures"
    if figures_lib.is_dir():
        copy_tree(figures_lib, dest / "figures")

    # Real copies, not symlinks: GitHub Pages artifacts cannot rely on them.
    if (ROOT / "figures").exists():
        copy_tree(ROOT / "figures", OUTPUT_DIR / "figures")
    if (ROOT / "figlib").exists():
        copy_tree(ROOT / "figlib", OUTPUT_DIR / "figlib")

    (OUTPUT_DIR / ".nojekyll").write_text("", encoding="utf-8")


def hoist_inline_styles(html: str, class_map: dict[str, str]) -> str:
    """Move style="..." attributes into generated classes (no inline styles)."""
    # Tables scroll sideways on narrow screens instead of breaking the page.
    html = re.sub(r"<table\b[\s\S]*?</table>", lambda m: '<div class="table-wrap">' + m.group(0) + "</div>", html)
    style_re = re.compile(r"\sstyle=(['\"])(.*?)\1", re.I | re.S)

    def class_name(decls: str) -> str:
        cleaned = " ".join(decls.strip().rstrip(";").split())
        if cleaned not in class_map:
            digest = hashlib.sha1(cleaned.encode("utf-8")).hexdigest()[:12]
            class_map[cleaned] = f"s-{digest}"
        return class_map[cleaned]

    # First pass: replace style attrs with data-s="class"
    pieces: list[str] = []
    pos = 0
    for match in style_re.finditer(html):
        pieces.append(html[pos:match.start()])
        decls = match.group(2).strip()
        if decls:
            pieces.append(f' data-s="{class_name(decls)}"')
        pos = match.end()
    pieces.append(html[pos:])
    html = "".join(pieces)

    def merge_tag(tag_match: re.Match) -> str:
        tag = tag_match.group(0)
        names = re.findall(r'data-s="([^"]+)"', tag)
        if not names:
            return tag
        tag = re.sub(r"\sdata-s=\"([^\"]+)\"", "", tag)
        extra = " ".join(names)
        class_attr = re.search(r'\sclass=(["\'])(.*?)\1', tag)
        if class_attr:
            quote = class_attr.group(1)
            existing = class_attr.group(2)
            tag = (
                tag[: class_attr.start()]
                + f" class={quote}{existing} {extra}{quote}"
                + tag[class_attr.end() :]
            )
        else:
            # Insert a class attribute before the closing > or />
            if tag.endswith("/>"):
                tag = tag[:-2] + f' class="{extra}"/>'
            else:
                tag = tag[:-1] + f' class="{extra}">'
        return tag

    html = re.sub(r"<[^>]+data-s=\"([^\"]+)\"[^>]*>", merge_tag, html)
    leftover = re.search(r"\sstyle=", html, re.I)
    if leftover:
        raise BuildError("Failed to hoist an inline style attribute from the HTML.")
    return html


def write_generated_layout_css(class_map: dict[str, str]) -> None:
    dest = OUTPUT_DIR / "assets" / "generated-layout.css"
    dest.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        "/* Generated layout declarations hoisted from KaTeX (and any other)",
        "   inline styles. This file must not contain color literals. */",
        "",
    ]
    for decls, name in class_map.items():
        lines.append(f".{name} {{ {decls if decls.endswith(';') else decls + ';'} }}")
    dest.write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_glossary(book, toc, glossary, macros, occurrences, template, class_map, tex_macros_json: str = "{}") -> None:
    """Write site-output/terms.json and glossary.html."""
    import json
    from collections import OrderedDict

    by_key = OrderedDict()
    for key, entry in glossary.items():
        by_key[key] = {
            "key": key,
            "term": entry["term"],
            "definition": entry["definition"],
            "occurrences": [],
        }
    for occ in occurrences:
        key = occ["key"]
        if key not in by_key:
            continue
        by_key[key]["occurrences"].append(
            {
                "display": occ.get("display", ""),
                "id": occ.get("id", ""),
                "page": occ.get("page", ""),
                "href": occ.get("href", ""),
                "number_label": occ.get("number_label", ""),
                "title": occ.get("title", ""),
            }
        )
    payload = {"terms": list(by_key.values())}
    (OUTPUT_DIR / "terms.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print("  wrote site-output/terms.json")

    items = []
    for entry in by_key.values():
        definition_html = render_tex_fragment(entry["definition"], macros)
        items.append((entry["key"], entry["term"], definition_html))

    # Build the glossary body without inline styles.
    parts = [
        '<p class="lede">Key terms used in the Interactive Lessons. Open a term in the text to see the same definition in a popup.</p>',
        '<dl class="glossary">',
    ]
    import html as htmlmod
    for key, term, definition_html in items:
        parts.append(
            f'<div class="glossary__item" id="glossary-{htmlmod.escape(key, quote=True)}">'
            f"<dt>{htmlmod.escape(term)}</dt>"
            f"<dd>{definition_html}</dd>"
            f"</div>"
        )
    parts.append("</dl>")
    body = "\n".join(parts)
    html = template.render(
        book=book,
        page=None,
        toc=toc,
        content=body,
        rel=make_rel("glossary.html"),
        not_found=False,
        is_glossary=True,
        tex_macros_json=tex_macros_json,
    )
    html = hoist_inline_styles(html, class_map)
    (OUTPUT_DIR / "glossary.html").write_text(html, encoding="utf-8")
    print("  wrote site-output/glossary.html")


def make_rel(from_page: str):
    """Jinja helper: site-root path → URL relative to from_page."""

    def rel(target: str | None) -> str:
        if not target:
            return ""
        return rel_href(from_page, target)

    return rel


def render_pages(book: dict, pages: list[dict], toc: list[dict], preview: dict | None = None) -> dict[str, str]:
    env = Environment(
        loader=FileSystemLoader(str(TEMPLATE_DIR)),
        autoescape=select_autoescape(["html"]),
    )
    # Preview builds only: banner, noindex, and the preview_pages (figure gallery).
    env.globals["preview"] = preview
    template = env.get_template("page.html")
    class_map: dict[str, str] = {}
    macros = load_macros()
    tex_macros_json = json.dumps(macros, ensure_ascii=False, separators=(",", ":"))

    index_html = template.render(
        book=book,
        page=None,
        toc=toc,
        content="",
        rel=make_rel("index.html"),
        not_found=False,
        tex_macros_json=tex_macros_json,
    )
    index_html = hoist_inline_styles(index_html, class_map)
    (OUTPUT_DIR / "index.html").write_text(index_html, encoding="utf-8")

    glossary = load_glossary()
    warnings: list[str] = []
    index = LabelIndex()
    all_terms: list[dict] = []
    search_records: list[dict] = []   # search-index.json (one per page + blocks + terms)
    draft_problems: list[dict] = []   # preview builds: a broken draft page is reported, not fatal
    for page in pages:
        try:
            collect_page_labels(page, index)
        except LatexError as exc:
            if not page.get("draft"):
                raise BuildError(str(exc)) from exc
            draft_problems.append({"page": page["href"], "stage": "labels", "error": str(exc)})

    for page in pages:
        try:
            if page["source"].suffix == ".tex":
                html_body = convert_tex_page(page, index, macros, warnings, glossary=glossary)
                n_math = "tex"
            else:
                slotted, items = extract_math(page["body"])
                rendered = render_math(items, page["source"], macros)
                html_body = markdown_to_html(slotted)
                html_body = restore_math(html_body, rendered, page["source"])
                n_math = str(len(items))
        except (LatexError, BuildError) as exc:
            if not page.get("draft"):
                raise BuildError(str(exc)) from exc
            draft_problems.append({"page": page["href"], "stage": "convert", "error": str(exc)})
            import html as _h
            html_body = (
                '<p class="placeholder-banner" role="note">This draft page could not be built yet. '
                "It is listed in draft-problems.json on the preview site.</p>"
                f"<pre>{_h.escape(str(exc))}</pre>"
            )
            n_math = "error"
        # Search index: records for this page, and ids on blocks that had none.
        page_records, html_body = extract_page(html_body, page)
        search_records.extend(page_records)
        chapter_first = next(p for p in pages if p["chapter"] == page["chapter"])
        section_first = next(
            p
            for p in pages
            if p["chapter"] == page["chapter"] and p["section"] == page["section"]
        )
        context_page = dict(page)
        context_page["chapter_href"] = chapter_first["href"]
        context_page["section_href"] = section_first["href"]
        out = template.render(
            book=book,
            page=context_page,
            toc=toc,
            content=html_body,
            rel=make_rel(page["href"]),
            not_found=False,
            tex_macros_json=tex_macros_json,
        )
        out = hoist_inline_styles(out, class_map)
        (OUTPUT_DIR / page["href"]).write_text(out, encoding="utf-8")
        kind = "LaTeX" if page["source"].suffix == ".tex" else f"{n_math} math expressions"
        print(f"  wrote site-output/{page['href']}  ({kind})")
        all_terms.extend(page.get("terms") or [])
    for note in warnings:
        print(f"  warning: {note}", file=sys.stderr)
    if draft_problems:
        (OUTPUT_DIR / "draft-problems.json").write_text(
            json.dumps(draft_problems, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  DRAFT PROBLEMS: {len(draft_problems)} draft page(s) failed; see draft-problems.json", file=sys.stderr)

    not_found = template.render(
        book=book,
        page=None,
        toc=toc,
        content="",
        rel=make_rel("404.html"),
        not_found=True,
        tex_macros_json=tex_macros_json,
    )
    not_found = hoist_inline_styles(not_found, class_map)
    (OUTPUT_DIR / "404.html").write_text(not_found, encoding="utf-8")
    print("  wrote site-output/404.html")

    write_glossary(book, toc, glossary, macros, all_terms, template, class_map, tex_macros_json)
    write_search_index(search_records, glossary, all_terms, include_drafts=bool(preview))
    if preview:
        write_preview_pages(book, toc, template, class_map, macros, index, glossary, tex_macros_json)
    return class_map


def write_search_index(records: list[dict], glossary: dict, occurrences: list[dict], include_drafts: bool) -> None:
    """Write site-output/search-index.json.

    The live build indexes only published pages: draft records are dropped here
    even though load_pages already leaves draft pages out of a live build.
    Glossary terms are indexed in a live build only when a published page uses
    them. A --preview build includes everything (records from drafts carry d=1).
    """
    if not include_drafts:
        records = [r for r in records if not r.get("d")]
    records = records + glossary_records(glossary, occurrences, published_only=not include_drafts)
    text = dump_index(records)
    (OUTPUT_DIR / "search-index.json").write_text(text, encoding="utf-8")
    print(f"  wrote site-output/search-index.json  ({len(records)} records, {len(text.encode('utf-8')) // 1024} KB)")


def write_preview_pages(book, toc, template, class_map, macros, index, glossary, tex_macros_json) -> None:
    """Pages listed under preview_pages: in book.yaml (e.g. the figure gallery). Not in the
    contents, not in the student build; only a --preview build writes them."""
    for entry in book.get("preview_pages") or []:
        path = CONTENT_DIR / entry["file"]
        if not path.is_file():
            raise BuildError(f"preview_pages refers to missing file: {entry['file']}")
        slug = path.stem
        page = {
            "source": path, "body": path.read_text(encoding="utf-8"),
            "chapter": 0, "chapter_title": "Preview only", "section": 0,
            "section_title": "Preview only", "subsection": 0,
            "subsection_title": str(entry["title"]), "placeholder": False,
            "slug": slug, "href": href_for(slug), "number_label": "",
            "section_label": "", "intro": True, "exercises": False, "attribution": None,
            "prev": None, "next": None, "prev_section": None, "next_section": None,
        }
        page["label"] = nav_label(page["number_label"], page["subsection_title"])
        page["chapter_href"] = page["section_href"] = page["href"]
        try:
            collect_page_labels(page, index)
            body = convert_tex_page(page, index, macros, [], glossary=glossary)
        except LatexError as exc:
            raise BuildError(str(exc)) from exc
        out = template.render(book=book, page=page, toc=toc, content=body, rel=make_rel(page["href"]),
                              not_found=False, tex_macros_json=tex_macros_json)
        out = hoist_inline_styles(out, class_map)
        (OUTPUT_DIR / page["href"]).write_text(out, encoding="utf-8")
        print(f"  wrote site-output/{page['href']}  (preview only)")
    (OUTPUT_DIR / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")


def format_whats_new(raw: str) -> str:
    """Turn commit subjects (or a preformatted line) into the banner's what's-new text."""
    text = (raw or "").strip()
    if not text or text == "Same as the live book.":
        return "Same as the live book."
    if text.startswith("What's new:") or text.startswith("Same as the live book"):
        return text
    items = [line.strip() for line in text.splitlines() if line.strip()]
    if len(items) == 1 and " · " in items[0]:
        items = [part.strip() for part in items[0].split(" · ") if part.strip()]
    extra = len(items) > 3
    line = " · ".join(items[:3])
    if extra:
        line += " · …"
    return f"What's new: {line}"


def preview_whats_new(git) -> str:
    raw = os.environ.get("TB_PREVIEW_WHATS_NEW")
    if raw is not None and raw.strip():
        return format_whats_new(raw)
    log = git("log", "origin/main..HEAD", "--format=%s")
    return format_whats_new(log)


def preview_info(args: argparse.Namespace, book: dict) -> dict | None:
    if not (args.preview or os.environ.get("TB_PREVIEW", "").strip().lower() in {"1", "true", "yes", "on"}):
        return None
    def git(*cmd: str) -> str:
        try:
            return subprocess.run(["git", *cmd], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        except Exception:
            return ""
    from datetime import datetime
    from zoneinfo import ZoneInfo
    gallery = next((e for e in book.get("preview_pages") or []), None)
    built = (os.environ.get("TB_PREVIEW_BUILT") or "").strip() or (
        datetime.now(ZoneInfo("America/Los_Angeles")).strftime("%a %b %-d, %-I:%M %p PT")
    )
    return {
        "branch": os.environ.get("TB_PREVIEW_BRANCH") or git("rev-parse", "--abbrev-ref", "HEAD") or "local",
        "sha": (os.environ.get("TB_PREVIEW_SHA") or git("rev-parse", "HEAD"))[:7],
        "built": built,
        "whats_new": preview_whats_new(git),
        "gallery": href_for(Path(gallery["file"]).stem) if gallery else None,
        "live_url": "https://michalemccain.github.io/Calculus-III/",
    }


def reset_output() -> None:
    """Ensure the current OUTPUT_DIR exists and is empty (used for the staging dir)."""
    if OUTPUT_DIR.exists():
        for child in OUTPUT_DIR.iterdir():
            if child.is_symlink() or child.is_file():
                child.unlink()
            elif child.is_dir():
                shutil.rmtree(child)
    else:
        OUTPUT_DIR.mkdir(parents=True)


def is_dev_build(args: argparse.Namespace | None = None) -> bool:
    if args is not None and getattr(args, "dev", False):
        return True
    return os.environ.get("TB_DEV", "").strip().lower() in {"1", "true", "yes", "on"}


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build the Interactive Textbook site.")
    parser.add_argument(
        "--dev",
        action="store_true",
        help="Include chapter 0 (pipeline tests and placeholders). "
        "Also enabled when TB_DEV=1.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Destination directory (default: site-output/). Built in a "
        "staging folder and swapped in atomically.",
    )
    parser.add_argument(
        "--preview",
        action="store_true",
        help="Preview build: Latest preview banner, noindex, robots.txt, and the "
        "preview_pages from book.yaml (figure gallery). Also TB_PREVIEW=1. "
        "Never deploy a preview build to the live site.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    global OUTPUT_DIR
    args = parse_args(argv)
    dev = is_dev_build(args)
    dest = (args.output if args.output is not None else ROOT / "site-output").resolve()
    lock_fh = acquire_lock()
    staging: Path | None = None
    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
        staging = Path(tempfile.mkdtemp(prefix=".site-output-tmp-", dir=str(dest.parent)))
        OUTPUT_DIR = staging
        book = load_book()
        include_drafts = bool(args.preview or os.environ.get("TB_PREVIEW"))
        pages, toc, load_warnings = load_pages(book, dev=dev, drafts=include_drafts)
        for note in load_warnings:
            print(f"  warning: {note}", file=sys.stderr)
        attach_navigation(pages)
        reset_output()
        copy_assets()
        preview = preview_info(args, book)
        class_map = render_pages(book, pages, toc, preview)
        write_generated_layout_css(class_map)
        publish_staging(staging, dest)
        staging = None
        OUTPUT_DIR = dest
    except BuildError as exc:
        print(f"Build failed: {exc}", file=sys.stderr)
        return 1
    finally:
        if staging is not None and staging.exists():
            shutil.rmtree(staging, ignore_errors=True)
        OUTPUT_DIR = dest if dest.exists() else ROOT / "site-output"
        release_lock(lock_fh)
    kind = ("dev" if dev else "default") + (" + PREVIEW" if (args.preview or os.environ.get("TB_PREVIEW")) else "")
    print(
        f"Built {len(pages)} subsection page(s) plus index.html "
        f"({kind} build) → {dest}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
