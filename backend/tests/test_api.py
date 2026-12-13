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


def test_client_error_report_is_logged_in_one_line(caplog) -> None:  # type: ignore[no-untyped-def]
    with caplog.at_level("ERROR", logger="app.api.routes"):
        r = client.post(
            "/api/v1/client-errors",
            json={
                "kind": "error",
                "message": "boom",
                "stack": "Error: boom\n    at a.js:1",
                "path": "/lesson/abc?token=secret#x",
                "release": "abc123",
            },
        )
    assert r.status_code == 204
    line = next(m for m in caplog.messages if m.startswith("CLIENT_ERROR"))
    assert "\n" not in line
    assert "path=/lesson/abc " in line
    assert "secret" not in line


def test_client_error_reports_are_limited_and_bad_ones_ignored(caplog) -> None:  # type: ignore[no-untyped-def]
    from app.api.deps import default_services
    from app.main import create_app
    from app.settings import get_settings

    svc = default_services(get_settings())
    c = TestClient(create_app(svc))
    with caplog.at_level("ERROR", logger="app.api.routes"):
        assert c.post("/api/v1/client-errors", content=b"not json").status_code == 204
        assert c.post("/api/v1/client-errors", json={"message": "x" * 5000}).status_code == 204
        assert not [m for m in caplog.messages if m.startswith("CLIENT_ERROR")]
        for _ in range(40):
            c.post("/api/v1/client-errors", json={"message": "again"})
    # 30 an hour per IP, and the two bad reports above counted too.
    assert len([m for m in caplog.messages if m.startswith("CLIENT_ERROR")]) == 28
