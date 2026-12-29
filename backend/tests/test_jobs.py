# SPDX-License-Identifier: GPL-3.0-or-later
"""The job store with Cloud Run's request-based billing: no CPU while no request is open."""

import asyncio
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from app import jobs
from app.jobs import Job, JobStore


def test_an_open_request_ends_after_the_hold_time(tmp_path: Path) -> None:
    store = JobStore(str(tmp_path), timeout_s=5)
    job = Job(id="a", status="running", step="text")

    async def run() -> float:
        loop = asyncio.get_running_loop()
        t0 = loop.time()
        await store.wait_for_change(job, "text", hold_s=0.3)
        return loop.time() - t0

    assert 0.25 < asyncio.run(run()) < 2


def test_a_pause_of_the_server_does_not_count_towards_the_time_limit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The server stood still for an hour in the middle of a page: the page is still read."""
    clock = {"now": 0.0}
    monkeypatch.setattr(jobs, "time", SimpleNamespace(monotonic=lambda: clock["now"]))
    monkeypatch.setattr(jobs, "TICK_S", 0.01)
    store = JobStore(str(tmp_path), timeout_s=1)

    async def work() -> Any:
        await asyncio.sleep(0.05)
        clock["now"] += 3600
        await asyncio.sleep(0.05)
        return "read"

    assert asyncio.run(store._within_limit(work())) == "read"


def test_work_past_the_time_limit_is_stopped(tmp_path: Path) -> None:
    store = JobStore(str(tmp_path), timeout_s=0.2)
    stopped = []

    async def work() -> Any:
        try:
            await asyncio.sleep(30)
        except asyncio.CancelledError:
            stopped.append(True)
            raise

    with pytest.raises(TimeoutError):
        asyncio.run(store._within_limit(work()))
    assert stopped == [True]
