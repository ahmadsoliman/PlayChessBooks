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


def test_client_error_reports_from_browser_extensions_are_dropped(caplog) -> None:  # type: ignore[no-untyped-def]
    from app.api.deps import default_services
    from app.main import create_app
    from app.settings import get_settings

    c = TestClient(create_app(default_services(get_settings())))
    wallet = "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"
    dropped = [
        {"message": wallet, "stack": "global code@https://playchessbooks.site/about:1:16"},
        {"message": "x is not a function", "stack": "global code@https://playchessbooks.site/:1:3"},
        {"message": "boom", "stack": "Error: boom\n    at chrome-extension://abc/x.js:1:2"},
    ]
    kept = [
        {
            "message": "ours",
            "stack": "render@https://playchessbooks.site/assets/index-abc.js:1:500\n"
            "global code@https://playchessbooks.site/about:1:16",
        },
        {"message": "theme", "stack": "global code@https://playchessbooks.site/theme-init.js:1:9"},
    ]
    with caplog.at_level("ERROR", logger="app.api.routes"):
        for report in dropped + kept:
            assert c.post("/api/v1/client-errors", json=report).status_code == 204
    lines = [m for m in caplog.messages if m.startswith("CLIENT_ERROR")]
    assert len(lines) == 2
    assert "message='ours'" in lines[0] and "message='theme'" in lines[1]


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
