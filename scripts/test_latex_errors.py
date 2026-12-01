#!/usr/bin/env python3
"""Negative tests for the LaTeX pipeline.

Proves that an unknown macro and an unresolved \\ref fail the build
and that the error names the source file and line.
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from latex_pipeline import (  # noqa: E402
    LabelIndex,
    LatexError,
    check_unknowns,
    convert_tex_page,
    load_macros,
    resolve_refs_in_source,
    strip_tex_comments,
    validate_tex_source,
)


def write(path: Path, text: str) -> Path:
    path.write_text(text, encoding="utf-8")
    return path


def assert_error_has_context(exc: LatexError, path: Path, line: int, needle: str) -> None:
    message = str(exc)
    if path.name not in message and path.as_posix() not in message:
        raise AssertionError(f"Error does not name the file {path}: {message}")
    if exc.path is None or Path(exc.path).name != path.name:
        raise AssertionError(f"LatexError.path is {exc.path!r}, expected {path}")
    if exc.line != line:
        raise AssertionError(f"LatexError.line is {exc.line!r}, expected {line}. Message: {message}")
    if f":{line}" not in message:
        raise AssertionError(f"Error message does not include :{line}: {message}")
    if needle not in message:
        raise AssertionError(f"Error message does not include {needle!r}: {message}")


def test_unknown_macro(tmp: Path, macros: dict) -> None:
    # Line 8 is the unknown macro (1-based, after a 6-line header plus a blank).
    source = write(
        tmp / "unknown-macro.tex",
        "%---\n"
        "% chapter: 0\n"
        "% section: 0\n"
        "% subsection: 1\n"
        "% title: Unknown macro\n"
        "%---\n"
        "\n"
        "This sentence uses \\notARealMacro{x} and should fail.\n",
    )
    try:
        validate_tex_source(source, macros)
    except LatexError as exc:
        assert_error_has_context(exc, source, 8, r"Unknown macro \notARealMacro")
        print(f"  ok unknown macro: {exc}")
        return
    raise AssertionError("Unknown macro did not fail the build.")


def test_unresolved_ref(tmp: Path, macros: dict) -> None:
    source = write(
        tmp / "bad-ref.tex",
        "%---\n"
        "% chapter: 0\n"
        "% section: 0\n"
        "% subsection: 1\n"
        "% title: Bad ref\n"
        "%---\n"
        "\n"
        "See Theorem~\\ref{thm:does-not-exist}.\n",
    )
    try:
        resolve_refs_in_source(source, LabelIndex(), macros)
    except LatexError as exc:
        assert_error_has_context(exc, source, 8, r"Unresolved \ref{thm:does-not-exist}")
        print(f"  ok unresolved ref: {exc}")
        return
    raise AssertionError("Unresolved \\ref did not fail the build.")


def test_unknown_environment(tmp: Path, macros: dict) -> None:
    source = write(
        tmp / "unknown-env.tex",
        "%---\n"
        "% chapter: 0\n"
        "% section: 0\n"
        "% subsection: 1\n"
        "% title: Unknown environment\n"
        "%---\n"
        "\n"
        "\\begin{notARealEnv}hi\\end{notARealEnv}\n",
    )
    try:
        validate_tex_source(source, macros)
    except LatexError as exc:
        assert_error_has_context(exc, source, 8, "Unknown environment 'notARealEnv'")
        print(f"  ok unknown environment: {exc}")
        return
    raise AssertionError("Unknown environment did not fail the build.")



def _page(source: Path) -> dict:
    return {
        "source": source,
        "body": source.read_text(encoding="utf-8"),
        "href": source.with_suffix(".html").name,
        "chapter": 0,
        "section": 0,
        "section_label": "0",
        "slug": source.stem,
        "number_label": "0.0.1",
        "subsection_title": source.stem,
        "_box_numbers": [],
        "_eq_numbers": [],
    }


def test_missing_glossary_key(tmp: Path, macros: dict) -> None:
    source = write(
        tmp / "missing-glossary-key.tex",
        "%---\n"
        "% chapter: 0\n"
        "% section: 0\n"
        "% subsection: 1\n"
        "% title: Missing glossary key\n"
        "%---\n"
        "\n"
        "This sentence uses \\term{not-a-real-key}{display} and should fail.\n",
    )
    try:
        convert_tex_page(_page(source), LabelIndex(), macros, [], glossary={})
    except LatexError as exc:
        assert_error_has_context(exc, source, 8, "Unknown glossary key 'not-a-real-key'")
        print(f"  ok missing glossary key: {exc}")
        return
    raise AssertionError("Missing glossary key did not fail the build.")


def test_newcommand_in_section(tmp: Path, macros: dict) -> None:
    source = write(
        tmp / "newcommand-in-section.tex",
        "%---\n"
        "% chapter: 0\n"
        "% section: 0\n"
        "% subsection: 1\n"
        "% title: Command in section\n"
        "%---\n"
        "\n"
        "\\newcommand{\\badmacro}{nope}\n",
    )
    try:
        validate_tex_source(source, macros)
    except LatexError as exc:
        assert_error_has_context(exc, source, 8, r"\newcommand")
        print(f"  ok newcommand in section: {exc}")
        return
    raise AssertionError(r"\newcommand in a section file did not fail the build.")



def test_unknown_checkpoint_option(tmp: Path, macros: dict) -> None:
    source = write(
        tmp / "bad-checkpoint-option.tex",
        "%---\n"
        "% chapter: 0\n"
        "% section: 0\n"
        "% subsection: 1\n"
        "% title: Bad checkpoint option\n"
        "%---\n"
        "\n"
        "\\begin{checkpoint}[type=numeric, bogus=1]x\\end{checkpoint}\n",
    )
    try:
        convert_tex_page(_page(source), LabelIndex(), macros, [], glossary={})
    except LatexError as exc:
        assert_error_has_context(exc, source, 8, "Unknown checkpoint option 'bogus'")
        print(f"  ok unknown checkpoint option: {exc}")
        return
    raise AssertionError("Unknown checkpoint option did not fail the build.")


def main() -> int:
    macros = load_macros()
    # Spot-check that a known source with only course macros is accepted.
    good = SCRIPTS_DIR.parent / "content" / "macros.tex"
    check_unknowns(strip_tex_comments(good.read_text(encoding="utf-8")), good, macros)

    with tempfile.TemporaryDirectory(prefix="latex-errors-") as raw:
        tmp = Path(raw)
        print("Running LaTeX negative tests")
        test_unknown_macro(tmp, macros)
        test_unresolved_ref(tmp, macros)
        test_unknown_environment(tmp, macros)
        test_missing_glossary_key(tmp, macros)
        test_newcommand_in_section(tmp, macros)
        test_unknown_checkpoint_option(tmp, macros)
    print("All LaTeX negative tests passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
