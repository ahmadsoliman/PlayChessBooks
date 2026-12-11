# SPDX-License-Identifier: GPL-3.0-or-later
"""Counters for how reading does in the wild (no images, no text, no IP addresses).

Served as Prometheus text at GET /api/v1/metrics when METRICS_TOKEN is set, and each finished
job is also logged as one JSON line, so a self-hoster can read them without Prometheus."""

from __future__ import annotations

import json
import logging
import threading
from collections import defaultdict

log = logging.getLogger("app.metrics")

Labels = tuple[tuple[str, str], ...]

HELP = {
    "pcb_jobs_total": "Lesson reads that ended, by status and error code.",
    "pcb_text_source_total": "Which text source gave the kept reading.",
    "pcb_reading_notes": "Reading notes (moves that could not be read) per finished lesson.",
    "pcb_step_seconds": "Seconds spent in each reading step.",
    "pcb_job_seconds": "Seconds from start to end of a lesson read.",
    "pcb_board_reads_total": "Board checks (/board) by result.",
    "pcb_marker_total": "How the W/B side marker was read.",
}


def _labels(labels: dict[str, str]) -> Labels:
    return tuple(sorted(labels.items()))


class Metrics:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.counters: dict[str, dict[Labels, float]] = defaultdict(lambda: defaultdict(float))
        self.sums: dict[str, dict[Labels, list[float]]] = defaultdict(
            lambda: defaultdict(lambda: [0.0, 0.0])
        )

    def count(self, name: str, **labels: str) -> None:
        with self.lock:
            self.counters[name][_labels(labels)] += 1

    def observe(self, name: str, value: float, **labels: str) -> None:
        with self.lock:
            s = self.sums[name][_labels(labels)]
            s[0] += value
            s[1] += 1

    def render(self) -> str:
        """Prometheus text format: counters, and summaries as _sum/_count."""
        out: list[str] = []

        def fmt(labels: Labels) -> str:
            return "{" + ",".join(f'{k}="{v}"' for k, v in labels) + "}" if labels else ""

        with self.lock:
            for name, series in sorted(self.counters.items()):
                out += [f"# HELP {name} {HELP.get(name, name)}", f"# TYPE {name} counter"]
                out += [f"{name}{fmt(lb)} {v:g}" for lb, v in sorted(series.items())]
            for name, sums in sorted(self.sums.items()):
                out += [f"# HELP {name} {HELP.get(name, name)}", f"# TYPE {name} summary"]
                for lb, (total, n) in sorted(sums.items()):
                    out += [f"{name}_sum{fmt(lb)} {total:g}", f"{name}_count{fmt(lb)} {n:g}"]
        return "\n".join(out) + "\n"

    def job_finished(self, record: dict[str, object]) -> None:
        """One JSON log line per lesson read; the counters are updated by the caller."""
        log.info(json.dumps({"event": "job", **record}, sort_keys=True))


METRICS = Metrics()
