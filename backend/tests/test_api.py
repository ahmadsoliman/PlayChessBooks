# SPDX-License-Identifier: GPL-3.0-or-later
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_styles() -> None:
    assert client.get("/api/v1/styles").json() == ["figurine-wb"]
