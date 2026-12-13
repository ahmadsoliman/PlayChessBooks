# SPDX-License-Identifier: GPL-3.0-or-later
"""In-memory extraction jobs (PRD §16). Results live 10 minutes and never contain images."""

from __future__ import annotations

import asyncio
import logging
import os
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from app.metrics import METRICS
from app.pipeline.errors import PipelineError
from app.pipeline.run import Analysis, Step

log = logging.getLogger(__name__)

RESULT_TTL_S = 600
FILE_TTL_S = 600

Status = Literal["queued", "running", "done", "error"]
Runner = Callable[[bytes, Callable[[Step], None]], Awaitable[Analysis]]


@dataclass
class Job:
    id: str
    owner: str = ""  # the account that started it; only it may read the result
    status: Status = "queued"
    step: Step | None = None
    analysis: Analysis | None = None
    error: dict[str, Any] | None = None
    partial: dict[str, Any] | None = None
    created: float = field(default_factory=time.monotonic)
    finished: float | None = None
    step_started: float = 0.0


class JobStore:
    def __init__(self, tmp_dir: str, timeout_s: float, max_running: int = 2) -> None:
        self.tmp = Path(tmp_dir)
        self.timeout_s = timeout_s
        self.jobs: dict[str, Job] = {}
        self.tasks: set[asyncio.Task[None]] = set()
        self.slots = asyncio.Semaphore(max_running)

    def active(self, owner: str) -> int:
        """How many of this account's jobs are queued or running."""
        return sum(1 for j in self.jobs.values() if j.owner == owner and j.finished is None)

    def submit(self, data: bytes, runner: Runner, owner: str = "") -> Job:
        self.purge()
        job = Job(id=uuid.uuid4().hex, owner=owner)
        self.jobs[job.id] = job
        self.tmp.mkdir(parents=True, exist_ok=True)
        path = self.tmp / f"{job.id}.upload"
        # The upload goes to TMP_DIR (tmpfs in compose) and is deleted when the job ends.
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        task = asyncio.create_task(self._run(job, path, runner))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)
        return job

    @staticmethod
    def _record(job: Job) -> None:
        seconds = (job.finished or job.created) - job.created
        if job.step is not None and job.finished is not None:
            METRICS.observe("pcb_step_seconds", job.finished - job.step_started, step=job.step)
        code = (job.error or {}).get("code", "")
        METRICS.count("pcb_jobs_total", status=job.status, code=str(code))
        METRICS.observe("pcb_job_seconds", seconds, status=job.status)
        record: dict[str, object] = {
            "status": job.status,
            "code": code,
            "seconds": round(seconds, 1),
            "lastStep": job.step,
        }
        if job.analysis:
            notes = len(job.analysis.lesson.reading_notes)
            METRICS.count("pcb_text_source_total", source=job.analysis.text_reader)
            METRICS.observe("pcb_reading_notes", notes)
            record |= {"source": job.analysis.text_reader, "readingNotes": notes}
        METRICS.job_finished(record)

    def get(self, job_id: str) -> Job | None:
        self.purge()
        return self.jobs.get(job_id)

    async def _run(self, job: Job, path: Path, runner: Runner) -> None:
        try:
            async with self.slots:
                job.status = "running"
                data = path.read_bytes()

                def progress(step: Step) -> None:
                    if job.step == step:
                        return
                    now = time.monotonic()
                    if job.step is not None:
                        METRICS.observe("pcb_step_seconds", now - job.step_started, step=job.step)
                    job.step, job.step_started = step, now

                job.analysis = await asyncio.wait_for(runner(data, progress), self.timeout_s)
                job.status = "done"
        except PipelineError as e:
            job.status = "error"
            job.error = {"code": e.code, "message": e.message, "detail": e.detail}
            job.partial = e.partial
        except TimeoutError:
            job.status = "error"
            job.error = {
                "code": "TIMEOUT",
                "message": "Reading the page took too long.",
                "detail": {},
            }
        except Exception:  # never leak internals to the client
            log.exception("job %s failed", job.id)
            job.status = "error"
            job.error = {"code": "PROVIDER_ERROR", "message": "Something went wrong.", "detail": {}}
        finally:
            job.finished = time.monotonic()
            path.unlink(missing_ok=True)
            self._record(job)

    def purge(self) -> None:
        now = time.monotonic()
        for jid in [
            j.id
            for j in self.jobs.values()
            if j.finished is not None and now - j.finished > RESULT_TTL_S
        ]:
            del self.jobs[jid]

    def sweep_files(self, max_age_s: float = FILE_TTL_S) -> int:
        """Delete uploads older than `max_age_s` (crash leftovers). Returns the count."""
        if not self.tmp.exists():
            return 0
        removed = 0
        cutoff = time.time() - max_age_s
        for f in self.tmp.glob("*.upload"):
            try:
                if f.stat().st_mtime < cutoff:
                    f.unlink()
                    removed += 1
            except FileNotFoundError:
                pass
        return removed


class RateLimiter:
    """Per-IP token bucket. In memory; a Redis version can replace it for many workers."""

    def __init__(self, spec: str) -> None:
        count, _, unit = spec.partition("/")
        seconds = {"second": 1, "minute": 60, "hour": 3600, "day": 86400}[unit.strip() or "hour"]
        self.capacity = float(count)
        self.rate = self.capacity / seconds
        self.buckets: dict[str, tuple[float, float]] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        tokens, last = self.buckets.get(key, (self.capacity, now))
        tokens = min(self.capacity, tokens + (now - last) * self.rate)
        if tokens < 1:
            self.buckets[key] = (tokens, now)
            return False
        self.buckets[key] = (tokens - 1, now)
        if len(self.buckets) > 10_000:  # keep memory bounded
            self.buckets = {k: v for k, v in self.buckets.items() if v[0] < self.capacity}
        return True
