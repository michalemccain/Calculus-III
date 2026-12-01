"""Exclusive lock and atomic publish for site-output.

build.py and check.py share this lock so a rebuild never tears out pages
from under a check, and two builds cannot interleave writes. The lock file
lives next to site-output, not inside it, because the output directory is
replaced on every build.
"""
from __future__ import annotations

import fcntl
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCK_PATH = ROOT / ".build.lock"


def acquire_lock():
    """Block until this process holds an exclusive flock on LOCK_PATH."""
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    fh = open(LOCK_PATH, "a+")
    fcntl.flock(fh, fcntl.LOCK_EX)
    return fh


def release_lock(fh) -> None:
    if fh is None:
        return
    try:
        fcntl.flock(fh, fcntl.LOCK_UN)
    finally:
        fh.close()


def publish_staging(staging: Path, dest: Path) -> None:
    """Replace dest with staging via a same-filesystem rename.

    Readers either see the previous complete tree or the new complete tree,
    never a half-written site-output. If dest and staging are on different
    filesystems, fall back to a copy, still restoring dest if the swap fails.
    """
    dest = Path(dest)
    staging = Path(staging)
    dest.parent.mkdir(parents=True, exist_ok=True)
    backup = dest.parent / f".{dest.name}.prev-{os.getpid()}"
    if backup.exists():
        shutil.rmtree(backup, ignore_errors=True)

    moved_dest = False
    try:
        if dest.exists():
            dest.rename(backup)
            moved_dest = True
        try:
            staging.rename(dest)
        except OSError:
            # Cross-device link: copy the staged tree into place.
            if dest.exists():
                shutil.rmtree(dest, ignore_errors=True)
            shutil.copytree(staging, dest, symlinks=False)
            shutil.rmtree(staging, ignore_errors=True)
        if backup.exists():
            shutil.rmtree(backup, ignore_errors=True)
    except Exception:
        if moved_dest and not dest.exists() and backup.exists():
            backup.rename(dest)
        raise
