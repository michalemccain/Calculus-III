#!/usr/bin/env python3
"""Build the Interactive Lessons site (standard library only).

Writes site-output/:
  index.html                       shell for the chapter list
  01-01-parametric-equations.html  shell for Section 1.1 (the URL Canvas embeds)
  content/index.html               the chapter list itself
  content/01-01-parametric-equations.html  Section 1.1 itself, copied from OpenStax
  fonts/

Cache workaround: GitHub Pages tells browsers to keep pages for 10 minutes
(cache-control: max-age=600), so a plain refresh could show an old copy.
Each public page is therefore a small shell that never changes. On every load
the shell fetches its content file from content/ with a fresh timestamp and
cache: "no-store", and puts it on the page. The stylesheet is inside that
content file, so styles update the same way. Images are named by the SHA-1 of
their contents, so a changed image gets a new file name.
Change the shell templates only when necessary: a changed shell can take up
to 10 minutes to reach a browser that has the old shell cached.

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


NOTE_RE = re.compile(r'<div data-type="note"([^>]*)>(\s*<h\d class="os-title"[^>]*>)(.*?)(</h\d>)', re.S)


SOLUTION_OPEN = re.compile(r'<div\b[^>]*\bdata-type="solution"[^>]*>')
BOX_OPEN = re.compile(r'<div\b[^>]*\bdata-type="(example|exercise|note)"[^>]*>')


def enclosing_boxes(body: str, pos: int):
    """[(kind, start, open tag)] of every example/exercise/note <div> that contains pos, innermost last."""
    found = []
    for m in BOX_OPEN.finditer(body, 0, pos):
        if end_of_div(body, m.start()) > pos:
            found.append((m.group(1), m.start(), m.group(0)))
    return found


def collapse_solutions(body: str) -> str:
    """Old site behavior (c9f8a91): the solution of an Example, Checkpoint or section Exercise
    sits in a panel that starts hidden, with a Show/Hide button in the box's label bar.
    Here the panel is a native <details> whose <summary> is styled as that button, so it
    works without script (the content is loaded by the shell, which cannot run scripts)."""
    starts = [m.start() for m in SOLUTION_OPEN.finditer(body)]
    for start in reversed(starts):
        end = end_of_div(body, start)
        boxes = enclosing_boxes(body, start)
        if not boxes:
            continue
        # the solution sits inside the example's inner exercise wrapper, so look at all enclosing boxes
        pick = None
        for kind_, bstart_, btag_ in reversed(boxes):
            if kind_ == "example" or (kind_ == "note" and "checkpoint" in btag_):
                pick = (kind_, bstart_, btag_)
                break
        if pick is None:
            pick = boxes[-1]
            for kind_, bstart_, btag_ in reversed(boxes):
                if kind_ == "exercise":
                    pick = (kind_, bstart_, btag_)
                    break
        kind, bstart, btag = pick
        if kind == "example":
            name_m = re.search(r'<span class="os-number">([^<]*)</span>', body[bstart:bstart + 600])
            name = "Example " + (name_m.group(1).strip() if name_m else "")
            show, hide, cls = "Show", "Hide", "sol-example"
        elif kind == "note" and "checkpoint" in btag:
            name_m = re.search(r'<span class="os-number">([^<]*)</span>', body[bstart:bstart + 600])
            name = "Checkpoint " + (name_m.group(1).strip() if name_m else "")
            show, hide, cls = "Show Solution", "Hide Solution", "sol-exercise"
        else:
            # a section exercise: only if it is inside the section-exercises container
            if kind != "exercise":
                continue
            container = body.rfind('os-section-exercises-container', 0, bstart)
            if container < 0:
                continue
            num_m = re.search(r'class="os-number"[^>]*>([^<]*)<', body[bstart:start])
            name = "Exercise " + (num_m.group(1).strip() if num_m else "")
            show, hide, cls = "Show Solution", "Hide Solution", "sol-exercise"
        name = name.strip()
        summary = (
            '<summary class="box__toggle" aria-label="Show or hide the solution for %s">'
            '<span class="box__toggle-text box__toggle-show">%s</span>'
            '<span class="box__toggle-text box__toggle-hide">%s</span>'
            '<span class="box__toggle-icon" aria-hidden="true"></span></summary>'
            % (html.escape(name), show, hide)
        )
        panel = '<details class="sol-toggle %s" open>%s%s</details>' % (cls, summary, body[start:end])
        body = body[:start] + panel + body[end:]
    return body


SUBSECTION_OPEN = re.compile(r'<section\b[^>]*\bdata-depth="1"[^>]*>')
EXERCISES_OPEN = '<div class="os-eos os-section-exercises-container"'


def end_of_section(s: str, start: int) -> int:
    depth = 0
    for m in re.finditer(r"<section\b[^>]*>|</section\s*>", s[start:]):
        if m.group(0).startswith("</"):
            depth -= 1
            if depth == 0:
                return start + m.end()
        else:
            depth += 1
    raise ValueError("unclosed <section>")


def subsection_panel(inner: str, heading_re: str, number: str = "") -> str:
    """Wrap a subsection: its heading becomes the <summary> of an open <details>.
    A subsection gets its number (1.1.1, 1.1.2, ...) as a label before the title."""
    m = re.search(heading_re, inner, flags=re.S)
    if not m:
        return inner
    head = m.group(0)
    if number:
        head = re.sub(r"(<h2\b[^>]*>)", r'\1<span class="sub-num">%s</span>' % number, head, count=1)
    rest = inner[:m.start()] + inner[m.end():]
    return ('<details class="sub-toggle" open><summary class="sub-summary">%s'
            '<span class="sub-icon" aria-hidden="true"></span></summary>'
            '<div class="sub-body">%s</div></details>' % (head, rest))


ACCORDION_CONTROLS = (
    '<div class="sub-controls">'
    '<button type="button" class="sub-all" data-sub-all="open">Expand all</button>'
    '<button type="button" class="sub-all" data-sub-all="close">Collapse all</button>'
    '</div>'
)


def make_accordion(body: str) -> str:
    """Each subsection (and the section exercises) becomes an accordion panel.
    Panels are written open; the shell script collapses them after loading, so
    without script, and when printing, everything is open.
    Subsections are numbered from the section number in the page title
    ("1.1" -> "1.1.1", "1.1.2", ...); the section exercises get no number."""
    spans = []
    for m in SUBSECTION_OPEN.finditer(body):
        if "section-exercises" in m.group(0):
            continue
        spans.append((m.start(), end_of_section(body, m.start()), "sub"))
    e = body.find(EXERCISES_OPEN)
    if e >= 0:
        spans.append((e, end_of_div(body, e), "ex"))
    if not spans:
        return body
    spans.sort()
    num_m = re.search(r'<h1\b[^>]*\bdata-type="document-title"[^>]*>\s*<span class="os-number">([^<]+)</span>', body)
    sec = num_m.group(1).strip() if num_m else ""
    out = []
    pos = 0
    k = 0
    for n, (start, end, kind) in enumerate(spans):
        out.append(body[pos:start])
        if kind == "sub" and k == 0:
            out.append(ACCORDION_CONTROLS)
        chunk = body[start:end]
        if kind == "sub":
            k += 1
            number = "%s.%d" % (sec, k) if sec else ""
            out.append(subsection_panel(chunk, r'<h2\b[^>]*\bdata-type="title"[^>]*>.*?</h2>', number))
        else:
            # Section exercises are not an accordion: a normal, always-visible heading.
            out.append(chunk)
        pos = end
    out.append(body[pos:])
    return "".join(out)


def classify_notes(body: str) -> str:
    """Give each note box a kind for the old site's box colors (see assets/style.css):
    Definition = light brown, Media = teal, Problem-Solving Strategy = green, Checkpoint = blue
    (it already has class="checkpoint"); any other note (Theorem, Rule, ...) gets the plain bordered box."""
    def kind(m):
        attrs = m.group(1)
        if "checkpoint" in attrs or "note-" in attrs:
            return m.group(0)
        label = " ".join(re.sub(r"<[^>]+>", "", m.group(3)).split()).lower()
        if label.startswith("definition"):
            k = "note-definition"
        elif label.startswith("media") or "link to learning" in label:
            k = "note-media"
        elif "strategy" in label:
            k = "note-strategy"
        else:
            k = "note-theorem"
        if 'class="' in attrs:
            attrs = attrs.replace('class="', 'class="%s ' % k, 1)
        else:
            attrs += ' class="%s"' % k
        return '<div data-type="note"%s>%s%s%s' % (attrs, m.group(2), m.group(3), m.group(4))
    return NOTE_RE.sub(kind, body)



# runs before the heading levels move up, so the heading is still an h3 here
ABSTRACT_RE = re.compile(r'<div data-type="abstract"([^>]*)>(\s*)<(h[23])\b([^>]*)>(.*?)</\3>', re.S)


def box_objectives(body: str) -> str:
    """Learning Objectives becomes a label-bar card like Definition/Example/Checkpoint:
    the heading is the label bar, the bullet list sits in the card body."""
    def rep(m):
        attrs = m.group(1)
        if 'class="' in attrs:
            attrs = attrs.replace('class="', 'class="objectives-box ', 1)
        else:
            attrs += ' class="objectives-box"'
        return ('<div data-type="abstract"%s>%s<%s class="os-title"%s>%s</%s>\n<div class="os-note-body">'
                % (attrs, m.group(2), m.group(3), m.group(4), m.group(5), m.group(3)))
    out = []
    pos = 0
    for m in ABSTRACT_RE.finditer(body):
        out.append(body[pos:m.start()])
        out.append(rep(m))
        end = end_of_div(body, m.start())
        out.append(body[m.end():end - len("</div>")] + "</div></div>")
        pos = end
    out.append(body[pos:])
    return "".join(out)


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
    # Learning Objectives: drop the 1.1.x numbers; CSS shows the list with round bullets.
    body = re.sub(r'<span class="os-abstract-token">.*?</span>\s*', "", body, flags=re.S)
    body, removed = remove_student_projects(body)
    # A forced line break right before a block (equation, table) only adds an empty line.
    body = re.sub(r'<span data-type="newline"><br></br?></span>\s*(?=<div)', "", body)
    body = re.sub(r'<span data-type="newline"><br\s*/?></span>\s*(?=<div)', "", body)
    body = classify_notes(body)
    body = box_objectives(body)
    body = collapse_solutions(body)
    # Page title becomes the h1; the other headings move up one level (h3 -> h2, h4 -> h3).
    body = re.sub(r"<(/?)h([234])\b", lambda m: "<%sh%d" % (m.group(1), int(m.group(2)) - 1), body)
    body = make_accordion(body)
    return body, removed


SHELL = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
{robots}  <title>{title}</title>
  <link rel="preload" href="fonts/STIXTwoText-Regular.woff2" as="font" type="font/woff2" crossorigin>
  <style>body{{margin:0;background:#fff}}</style>
  <script>
  (function () {{
    var src = "content/{content}";
    function show(html) {{
      var doc = new DOMParser().parseFromString(html, "text/html");
      var head = document.head;
      Array.prototype.forEach.call(doc.head.querySelectorAll("style, link"), function (n) {{
        head.appendChild(document.importNode(n, true));
      }});
      document.body.className = doc.body.className;
      if (doc.body.hasAttribute("data-build")) {{
        document.body.setAttribute("data-build", doc.body.getAttribute("data-build"));
      }}
      var main = document.getElementById("content");
      /* Solutions are written open, so they show when script does not run. With
         script, collapse them, as the old site did (a #anchor inside one opens it below). */
      Array.prototype.forEach.call(doc.querySelectorAll("details.sol-toggle, details.sub-toggle"), function (d) {{
        d.removeAttribute("open");
      }});
      main.innerHTML = "";
      Array.prototype.forEach.call(doc.body.childNodes, function (n) {{
        main.appendChild(document.importNode(n, true));
      }});
      if (location.hash.length > 1) {{
        var id = decodeURIComponent(location.hash.slice(1));
        var el = document.getElementById(id) || document.getElementsByName(id)[0];
        if (el) {{
          for (var d = el.parentElement; d; d = d.parentElement) {{
            if (d.tagName === "DETAILS") d.open = true;
          }}
          el.scrollIntoView();
        }}
      }}
    }}
    window.addEventListener("hashchange", function () {{
      if (location.hash.length > 1) {{
        var id;
        try {{ id = decodeURIComponent(location.hash.slice(1)); }} catch (e) {{ return; }}
        var el = document.getElementById(id);
        for (var d = el && el.parentElement; d; d = d.parentElement) {{
          if (d.tagName === "DETAILS" && !d.open) {{ d.open = true; el.scrollIntoView(); }}
        }}
      }}
    }});
    document.addEventListener("click", function (e) {{
      var btn = e.target && e.target.closest ? e.target.closest("[data-sub-all]") : null;
      if (!btn) return;
      var open = btn.getAttribute("data-sub-all") === "open";
      Array.prototype.forEach.call(document.querySelectorAll("details.sub-toggle"), function (d) {{
        d.open = open;
      }});
    }});
    function load() {{
      fetch(src + "?v=" + Date.now(), {{ cache: "no-store" }})
        .then(function (r) {{ if (!r.ok) throw new Error(r.status); return r.text(); }})
        .then(show)
        .catch(function () {{
          document.getElementById("content").innerHTML =
            '<p style="font:18px system-ui,sans-serif;padding:1.25rem">This page could not be loaded. <a href="' + src + '">Open it directly.</a></p>';
        }});
    }}
    load();
    window.addEventListener("pageshow", function (e) {{ if (e.persisted) load(); }});
  }})();
  </script>
</head>
<body>
<main id="content"><noscript><p style="font:18px system-ui,sans-serif;padding:1.25rem"><a href="content/{content}">Open this page</a></p></noscript></main>
</body>
</html>
"""

FRAGMENT = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
{robots}  <title>{title}</title>
  <link rel="preload" href="fonts/SourceSans3-Variable.woff2" as="font" type="font/woff2" crossorigin>
  <style>
{css}  </style>
</head>
<body class="{body_class}" data-build="{stamp}">
{body}
</body>
</html>
"""


def build_stamp() -> str:
    """Short commit SHA, put on the content files only (never on the shells)."""
    import os
    import subprocess
    sha = os.environ.get("GITHUB_SHA") or os.environ.get("TB_PREVIEW_SHA")
    if not sha:
        try:
            sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True,
                                 text=True, check=True).stdout.strip()
        except Exception:
            sha = "unknown"
    return sha[:7]


def prerender_math(fragment_path) -> None:
    """Standard step for every content file: draw its equations with MathJax (Node)."""
    import subprocess
    subprocess.run(["node", str(ROOT / "scripts" / "mathjax_prerender.mjs"), str(fragment_path)],
                   check=True, cwd=ROOT)


def shell_page(title: str, content: str, preview: bool) -> str:
    return SHELL.format(robots=robots_tag(preview), title=html.escape(title), content=content)


def site_css() -> str:
    """The old site's settings file (tokens.css) followed by the rules that use it."""
    return ((ASSETS / "tokens.css").read_text(encoding="utf-8") + "\n"
            + (ASSETS / "style.css").read_text(encoding="utf-8"))


def fragment(title: str, body_class: str, body: str, preview: bool, stamp: str) -> str:
    css = site_css()
    css = "\n".join(("    " + line if line.strip() else line) for line in css.splitlines()) + "\n"
    return FRAGMENT.format(robots=robots_tag(preview), title=html.escape(title), css=css,
                           body_class=body_class, stamp=stamp, body=body)


HEADER = (
    '<header class="site-header"><div class="site-header__inner">'
    '<div class="site-title"><span class="site-title__book">Interactive Lessons</span>'
    '<span class="site-title__sub">Calculus III &middot; MATH V21C</span></div>'
    '<p class="site-byline">Michael McCain, Ventura College</p>'
    '</div></header>'
)


def build_section(chapter, page, preview: bool) -> str:
    data = json.loads((SRC / page["source"]).read_text(encoding="utf-8"))
    url = OPENSTAX_BOOK + page["openstax_slug"]
    body, removed = transform(data["content"], url)
    crumbs = (
        '<nav class="crumbs" aria-label="Breadcrumb"><ol><li>%s</li><li>Chapter %d &middot; %s</li>'
        '<li aria-current="page">%s %s</li></ol></nav>'
        % (SITE, chapter["number"], html.escape(chapter["title"]), page["number"], html.escape(page["title"]))
    )
    footer = (
        '<footer class="site-footer"><div class="site-footer__inner"><p>%s</p><p>%s</p></div></footer>'
        % (ATTRIBUTION.format(url=url), changes_text(removed))
    )
    title = "%s %s \u2013 %s" % (page["number"], page["title"], SITE)
    return (HEADER + '\n<div class="layout">\n' + crumbs + '\n<div class="article">\n' + body
            + '\n</div>\n</div>\n' + footer), title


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
    return HEADER + '\n<div class="layout">\n' + "\n".join(parts) + "\n</div>"


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the Interactive Lessons site.")
    parser.add_argument("--preview", action="store_true", help="preview build (adds noindex)")
    args, _ = parser.parse_known_args()
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    stamp = build_stamp()
    content = OUT / "content"
    content.mkdir()
    (OUT / "index.html").write_text(shell_page(SITE, "index.html", args.preview), encoding="utf-8")
    (content / "index.html").write_text(
        fragment(SITE, "index", build_index(args.preview), args.preview, stamp), encoding="utf-8")
    for ch in CHAPTERS:
        for pg in ch["pages"]:
            body, title = build_section(ch, pg, args.preview)
            (OUT / pg["file"]).write_text(shell_page(title, pg["file"], args.preview), encoding="utf-8")
            (content / pg["file"]).write_text(
                fragment(title, "section", body, args.preview, stamp), encoding="utf-8")
            print("wrote", OUT / pg["file"], "and", content / pg["file"])
    # Copy only the images the built pages actually use.
    used = set()
    for f in content.glob("*.html"):
        used.update(re.findall(r'src="images/([^"]+)"', f.read_text(encoding="utf-8")))
    (OUT / "images").mkdir()
    for name in sorted(used):
        shutil.copy(SRC / "images" / name, OUT / "images" / name)
    # Content files refer to images as "images/...", relative to the page (the site root).
    # Every content file: link the shared stylesheet, then draw the equations.
    (OUT / "style.css").write_text(site_css(), encoding="utf-8")
    for f in sorted(content.glob("*.html")):
        text = f.read_text(encoding="utf-8")
        # <base> only matters when the content file is opened directly (noscript
        # fallback): it makes fonts/ and images/ resolve to the site root. The
        # shell copies only <style> and <link> from the fragment, not <base>.
        # before the inline <style>, so its font URLs use the new base
        text = text.replace("<head>\n", '<head>\n  <base href="../">\n', 1)
        f.write_text(text, encoding="utf-8")
        prerender_math(f)
    shutil.copytree(ASSETS / "fonts", OUT / "fonts")
    print("wrote", OUT / "index.html")


if __name__ == "__main__":
    main()

# Cache check (Dec 15, 2026): second preview deploy to confirm a cached shell loads the new content.
