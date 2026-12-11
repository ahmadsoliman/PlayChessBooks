# SPDX-License-Identifier: GPL-3.0-or-later
from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.deps import Services
from app.jobs import JobStore, RateLimiter
from app.main import create_app
from app.metrics import Metrics
from app.pipeline.run import Readers
from app.settings import Settings
from tests.test_extract_api import SAMPLE_MD, StubBoard, StubText, page_png, post, wait


def test_render_counters_and_summaries() -> None:
    m = Metrics()
    m.count("pcb_jobs_total", status="done", code="")
    m.count("pcb_jobs_total", status="done", code="")
    m.observe("pcb_reading_notes", 3)
    text = m.render()
    assert 'pcb_jobs_total{code="",status="done"} 2' in text
    assert "pcb_reading_notes_sum 3" in text
    assert "pcb_reading_notes_count 1" in text


def _client(tmp_path: Path, token: str | None) -> TestClient:
    settings = Settings(tmp_dir=str(tmp_path), metrics_token=SecretStr(token) if token else None)
    services = Services(
        settings,
        JobStore(str(tmp_path), 30),
        RateLimiter("100/hour"),
        lambda: Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)),
    )
    return TestClient(create_app(services))


def test_metrics_endpoint_needs_its_token(tmp_path: Path) -> None:
    assert _client(tmp_path, None).get("/api/v1/metrics").status_code == 404
    client = _client(tmp_path, "s3cret")
    assert client.get("/api/v1/metrics").status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert client.get("/api/v1/metrics", headers=bad).status_code == 401


def test_a_finished_read_is_counted(tmp_path: Path) -> None:
    client = _client(tmp_path, "s3cret")
    with client:
        wait(client, post(client, page_png()).json()["jobId"])
        text = client.get("/api/v1/metrics", headers={"Authorization": "Bearer s3cret"}).text
    assert 'pcb_text_source_total{source="local_ocr"}' in text
    assert 'pcb_step_seconds_count{step="text"}' in text
    assert "pcb_job_seconds_count" in text
