#!/usr/bin/env python3
"""Build the Interactive Lessons site (standard library only).

Writes site-output/:
  index.html                       list of chapters and pages
  01-01-parametric-equations.html  Section 1.1, copied from OpenStax
  style.css, images/, fonts/

Section 1.1 is OpenStax Calculus Volume 3, section 1.1, copied word for word.
The source is the unmodified OpenStax archive JSON saved in
content/openstax/ with the original image files in content/openstax/images/.
OpenStax "Student Project" boxes are left out of every section, at Michael's request
(Dec 15, 2026), so each page is an adaptation.
This script only wraps it in the site layout: it drops OpenStax's developer
head/script, turns the MathML-Content annotations off, points figures at the
local copies of the images, and points links to other OpenStax pages at
openstax.org.

--preview (used by the preview workflow) adds a noindex tag to every page;
the preview publisher checks index.html for it.
"""
import argparse
import html
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site-output"
SRC = ROOT / "content" / "openstax"
ASSETS = ROOT / "assets"

SITE = "Interactive Lessons"
OPENSTAX_BOOK = "https://openstax.org/books/calculus-volume-3/pages/"

# Chapters and their pages. Only pages that exist are linked.
CHAPTERS = [
    {
        "number": 1,
        "title": "Parametric Equations and Polar Coordinates",
        "pages": [
            {
                "number": "1.1",
                "title": "Parametric Equations",
                "file": "01-01-parametric-equations.html",
                "source": "1-1-parametric-equations.page.json",
                "openstax_slug": "1-1-parametric-equations",
            },
        ],
    },
]

ATTRIBUTION = (
    'This page is adapted from <a href="{url}">OpenStax Calculus Volume 3</a> '
    "(Gilbert Strang, Edwin &ldquo;Jed&rdquo; Herman, et al.), {url}, licensed under "
    '<a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a> '
    "(https://creativecommons.org/licenses/by-nc-sa/4.0/). "
    'Download for free at <a href="https://openstax.org">openstax.org</a>.'
)
CHANGES = "Changes: %s. This page is shared under the same license."


def changes_text(removed: int) -> str:
    if removed == 0:
        return ("Changes: only the page layout was changed. "
                "This page is shared under the same license.")
    noun = "Student Project" if removed == 1 else "Student Projects"
    return CHANGES % ("the %s %s removed" % (noun, "was" if removed == 1 else "were"))

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
{robots}  <title>{title}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body class="{body_class}">
<main>
{body}
</main>
</body>
</html>
"""


def robots_tag(preview: bool) -> str:
    return '  <meta name="robots" content="noindex, nofollow">\n' if preview else ""


def extract_body(xhtml: str) -> str:
    """The section content: OpenStax's page div, through its closing tag."""
    start = xhtml.index('<div data-type="page"')
    seg = xhtml[start:xhtml.rindex("</body>")].rstrip()
    if not seg.endswith("</div>"):
        raise ValueError("unexpected end of OpenStax page content")
    return seg


VOID = {"br", "img", "mspace", "hr", "input", "meta", "link", "col", "wbr"}


def expand_self_closing(s: str) -> str:
    """HTML ignores the XML-style slash on non-void tags (<td/> must become <td></td>)."""
    def fix(m):
        name = m.group(1)
        if name.lower() in VOID:
            return m.group(0)
        return "<" + name + m.group(2) + "></" + name + ">"
    return re.sub(r"<([A-Za-z][A-Za-z0-9:-]*)([^<>]*?)\s*/>", fix, s)


def end_of_div(s: str, start: int) -> int:
    """Index just after the </div> that closes the <div> starting at start."""
    depth = 0
    for m in re.finditer(r"<div\b[^>]*>|</div\s*>", s[start:]):
        if m.group(0).startswith("</"):
            depth -= 1
            if depth == 0:
                return start + m.end()
        elif not m.group(0).endswith("/>"):
            depth += 1
    raise ValueError("unclosed <div>")


PROJECT_OPEN = re.compile(r'<div\b[^>]*\bclass="[^"]*\bproject\b[^"]*"[^>]*>')


def remove_student_projects(body: str):
    """Drop every OpenStax Student Project box (div.project: heading, text,
    parts and figures), plus links elsewhere that point into a removed box.
    Returns (new body, number of boxes removed)."""
    removed = 0
    ids = set()
    while True:
        m = PROJECT_OPEN.search(body)
        if not m:
            break
        end = end_of_div(body, m.start())
        ids.update(re.findall(r'id="([^"]+)"', body[m.start():end]))
        body = body[:m.start()].rstrip("\n") + "\n" + body[end:].lstrip("\n")
        removed += 1

    def unlink(m):
        frag = re.search(r'href="[^"]*#([^"]+)"', m.group(0))
        if frag and frag.group(1) in ids:
            return m.group(1)
        return m.group(0)
    if ids:
        body = re.sub(r"<a\b[^>]*>(.*?)</a>", unlink, body, flags=re.S)
    return body, removed


def transform(xhtml: str, openstax_url: str) -> str:
    body = extract_body(xhtml)
    # MathML: keep the presentation MathML, drop the unused MathML-Content copy.
    body = re.sub(r"<annotation-xml.*?</annotation-xml>", "", body, flags=re.S)
    # Figures: local copies of the original image files.
    body = re.sub(r'src="\.\./resources/([0-9a-f]+)"', r'src="images/\1.jpg"', body)
    # Links to other OpenStax pages (the answer key, other sections) go to openstax.org.
    def link(m):
        tag = m.group(0)
        slug = re.search(r'data-page-slug="([^"]+)"', tag)
        frag = re.search(r'data-page-fragment="([^"]*)"', tag)
        href = re.search(r'href="[^"]*\.xhtml[^"]*"', tag)
        if not (slug and href):
            return tag
        url = OPENSTAX_BOOK + slug.group(1) + ("#" + frag.group(1) if frag and frag.group(1) else "")
        return tag.replace(href.group(0), 'href="' + url + '"')
    body = re.sub(r"<a [^>]*>", link, body)
    body = expand_self_closing(body)
    # Leave out OpenStax Student Project boxes.
    body, removed = remove_student_projects(body)
    # A forced line break right before a block (equation, table) only adds an empty line.
    body = re.sub(r'<span data-type="newline"><br></br?></span>\s*(?=<div)', "", body)
    body = re.sub(r'<span data-type="newline"><br\s*/?></span>\s*(?=<div)', "", body)
    # Page title becomes the h1; the other headings move up one level (h3 -> h2, h4 -> h3).
    body = re.sub(r"<(/?)h([234])\b", lambda m: "<%sh%d" % (m.group(1), int(m.group(2)) - 1), body)
    return body, removed


def build_section(chapter, page, preview: bool) -> str:
    data = json.loads((SRC / page["source"]).read_text(encoding="utf-8"))
    url = OPENSTAX_BOOK + page["openstax_slug"]
    body, removed = transform(data["content"], url)
    crumbs = (
        '<p class="crumbs">%s &rsaquo; Chapter %d &ldquo;%s&rdquo;</p>'
        % (SITE, chapter["number"], html.escape(chapter["title"]))
    )
    footer = (
        '<footer class="attribution"><p>%s</p><p>%s</p></footer>'
        % (ATTRIBUTION.format(url=url), changes_text(removed))
    )
    title = "%s %s \u2013 %s" % (page["number"], page["title"], SITE)
    return PAGE.format(
        robots=robots_tag(preview),
        title=html.escape(title),
        body_class="section",
        body=crumbs + "\n" + body + "\n" + footer,
    )


def build_index(preview: bool) -> str:
    parts = ["<h1>%s</h1>" % SITE]
    for ch in CHAPTERS:
        parts.append('<section class="chapter"><h2>Chapter %d &nbsp;%s</h2><ul>' % (ch["number"], html.escape(ch["title"])))
        for pg in ch["pages"]:
            parts.append(
                '<li><a href="%s"><span class="num">%s</span> %s</a></li>'
                % (pg["file"], pg["number"], html.escape(pg["title"]))
            )
        parts.append("</ul></section>")
    return PAGE.format(robots=robots_tag(preview), title=SITE, body_class="index", body="\n".join(parts))


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the Interactive Lessons site.")
    parser.add_argument("--preview", action="store_true", help="preview build (adds noindex)")
    args, _ = parser.parse_known_args()
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    (OUT / "index.html").write_text(build_index(args.preview), encoding="utf-8")
    for ch in CHAPTERS:
        for pg in ch["pages"]:
            (OUT / pg["file"]).write_text(build_section(ch, pg, args.preview), encoding="utf-8")
            print("wrote", OUT / pg["file"])
    shutil.copy(ASSETS / "style.css", OUT / "style.css")
    # Copy only the images the built pages actually use.
    used = set()
    for f in OUT.glob("*.html"):
        used.update(re.findall(r'src="images/([^"]+)"', f.read_text(encoding="utf-8")))
    (OUT / "images").mkdir()
    for name in sorted(used):
        shutil.copy(SRC / "images" / name, OUT / "images" / name)
    shutil.copytree(ASSETS / "fonts", OUT / "fonts")
    print("wrote", OUT / "index.html")


if __name__ == "__main__":
    main()
