# SPDX-License-Identifier: GPL-3.0-or-later
import logging
import threading
from collections.abc import Iterator
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.api.deps import Services, default_services
from app.main import create_app
from app.pipeline.run import Readers
from app.settings import get_settings


@pytest.fixture(autouse=True)
def fresh_settings() -> Iterator[None]:
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def services(asked: threading.Event) -> Services:
    def readers() -> Readers:
        asked.set()
        raise RuntimeError("no model here")

    return replace(default_services(get_settings()), readers=readers)


def test_loads_the_readers_at_the_start_when_asked(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("PRELOAD_BOARD_MODEL", "true")
    asked = threading.Event()
    app = create_app(services(asked))
    monkeypatch.setattr(logging.getLogger("app"), "propagate", True)
    with caplog.at_level(logging.ERROR), TestClient(app) as client:
        assert asked.wait(5)
        # A model that can't be loaded doesn't stop the server.
        assert client.get("/api/v1/health").status_code == 200
        for t in threading.enumerate():
            if t.name == "preload":
                t.join(5)
    assert "PRELOAD_FAILED" in caplog.text


def test_waits_for_the_first_page_otherwise() -> None:
    asked = threading.Event()
    with TestClient(create_app(services(asked))) as client:
        assert client.get("/api/v1/health").status_code == 200
    assert not asked.is_set()
