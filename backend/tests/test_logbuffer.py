# SPDX-License-Identifier: GPL-3.0-or-later
import logging
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.logbuffer import MAX_CHARS, MAX_LINES, LogBuffer
from app.main import create_app
from app.settings import get_settings


@pytest.fixture
def drained(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("LOG_DRAIN", "true")
    get_settings.cache_clear()
    yield TestClient(create_app())
    get_settings.cache_clear()
    for name in ("app", "uvicorn.error"):
        log = logging.getLogger(name)
        for h in [h for h in log.handlers if isinstance(h, LogBuffer)]:
            log.removeHandler(h)


def test_hands_out_each_line_once(drained: TestClient) -> None:
    drained.post("/internal/logs")
    logging.getLogger("app.jobs").warning("DAILY_LIMIT_REACHED reader=%s", "gemini")
    logging.getLogger("uvicorn.error").info("Application startup complete.")
    try:
        raise ValueError("boom")
    except ValueError:
        logging.getLogger("uvicorn.error").exception("Exception in ASGI application")
    lines = drained.post("/internal/logs").json()
    assert lines[0] == {
        "level": "WARNING",
        "text": "WARNING app.jobs: DAILY_LIMIT_REACHED reader=gemini",
    }
    assert len(lines) == 2 and lines[1]["level"] == "ERROR"
    assert "ValueError: boom" in lines[1]["text"]
    assert drained.post("/internal/logs").json() == []


def test_browser_reports_reach_it(drained: TestClient) -> None:
    drained.post("/internal/logs")
    r = drained.post("/api/v1/client-errors", json={"message": "boom", "path": "/book"})
    assert r.status_code == 204
    texts = [line["text"] for line in drained.post("/internal/logs").json()]
    assert any(t.startswith("ERROR app.api.routes: CLIENT_ERROR ") for t in texts)


def test_is_off_unless_asked_for() -> None:
    assert TestClient(create_app()).post("/internal/logs").status_code == 404


def test_keeps_a_limited_amount() -> None:
    buffer = LogBuffer()
    for i in range(MAX_LINES + 10):
        buffer.emit(logging.LogRecord("app", logging.INFO, "", 0, f"{i} " + "x" * 9000, None, None))
    lines = buffer.drain()
    assert len(lines) == MAX_LINES and lines[0]["text"].startswith("10 ")
    assert len(lines[0]["text"]) == MAX_CHARS
