#!/usr/bin/env python3
"""Build the Interactive Lessons site: one plain page.

Writes site-output/index.html. Accepts --preview (used by the preview
workflow); the preview page carries a noindex tag, which the preview
publisher checks for.
"""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site-output"

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
{robots}  <title>Interactive Lessons</title>
</head>
<body>
  <h1>Interactive Lessons</h1>
</body>
</html>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the Interactive Lessons site.")
    parser.add_argument("--preview", action="store_true", help="preview build (adds noindex)")
    args, _ = parser.parse_known_args()
    robots = '  <meta name="robots" content="noindex, nofollow">\n' if args.preview else ""
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "index.html").write_text(PAGE.format(robots=robots), encoding="utf-8")
    print(f"wrote {OUT / 'index.html'}")


if __name__ == "__main__":
    main()
