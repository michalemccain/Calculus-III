"""Tiny shared wall-clock profiler for the check scripts.

Usage:  from _timing import T
        with T.span("hook: check_figures"): ...
        T.add("page 13-01-01 screenshot", seconds)
Spans are summed by label. check.py prints the table at the end; set
TB_TIMING_JSON=/path/file.json to also write it as JSON.
"""
from __future__ import annotations

import json
import os
import time
from contextlib import contextmanager


class Timings:
    def __init__(self) -> None:
        self.t0 = time.monotonic()
        self.totals: dict[str, float] = {}
        self.counts: dict[str, int] = {}

    def add(self, label: str, seconds: float) -> None:
        self.totals[label] = self.totals.get(label, 0.0) + seconds
        self.counts[label] = self.counts.get(label, 0) + 1

    @contextmanager
    def span(self, label: str):
        start = time.monotonic()
        try:
            yield
        finally:
            self.add(label, time.monotonic() - start)

    def report(self, top: int = 40) -> None:
        wall = time.monotonic() - self.t0
        print(f"\ntiming: wall clock {wall:.0f}s ({wall / 60:.1f} min)")
        rows = sorted(self.totals.items(), key=lambda kv: -kv[1])
        for label, secs in rows[:top]:
            n = self.counts[label]
            extra = f" x{n}" if n > 1 else ""
            print(f"  {secs:7.1f}s  {label}{extra}")
        path = os.environ.get("TB_TIMING_JSON")
        if path:
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"wall": wall, "spans": self.totals, "counts": self.counts}, fh, indent=1)


T = Timings()
