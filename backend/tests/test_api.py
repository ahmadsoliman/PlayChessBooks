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
        {
            "kind": "unhandledrejection",
            "message": "Rejected",
            "stack": "Error: Rejected\n"
            "    at ServiceWorkerContainer.<anonymous> (<anonymous>:573:453)\n"
            "    at ServiceWorkerContainer.register (<anonymous>:364:195)\n"
            "    at https://playchessbooks.site/registerSW.js:1:98",
        },
        {
            "kind": "unhandledrejection",
            "message": "Failed to register a ServiceWorker for scope ('https://playchessbooks.site/')"
            " with script ('https://playchessbooks.site/sw.js'): An unknown error occurred when"
            " fetching the script.",
        },
        {"message": "Object Not Found Matching Id:1, MethodName:update, ParamCount:4"},
        {"message": "ResizeObserver loop completed with undelivered notifications."},
        {"message": "ResizeObserver loop limit exceeded"},
    ]
    kept = [
        {
            "message": "ours",
            "stack": "render@https://playchessbooks.site/assets/index-abc.js:1:500\n"
            "global code@https://playchessbooks.site/about:1:16",
        },
        {"message": "theme", "stack": "global code@https://playchessbooks.site/theme-init.js:1:9"},
        {
            "message": "Rejected",
            "stack": "Error: Rejected\n    at https://playchessbooks.site/assets/index-abc.js:1:5",
        },
        {
            "message": "Failed to fetch dynamically imported module: "
            "https://playchessbooks.site/assets/AuthScreen-03RY1_Fp.js",
        },
    ]
    with caplog.at_level("ERROR", logger="app.api.routes"):
        for report in dropped + kept:
            assert c.post("/api/v1/client-errors", json=report).status_code == 204
    lines = [m for m in caplog.messages if m.startswith("CLIENT_ERROR")]
    assert len(lines) == 4
    assert "message='ours'" in lines[0] and "message='theme'" in lines[1]
    assert "message='Rejected'" in lines[2] and "dynamically imported" in lines[3]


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


def test_client_error_reports_from_search_crawlers_are_not_errors(caplog) -> None:  # type: ignore[no-untyped-def]
    from app.api.deps import default_services
    from app.main import create_app
    from app.settings import get_settings

    c = TestClient(create_app(default_services(get_settings())))
    chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"
    crawlers = [
        f"Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) {chrome} "
        "(compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        f"Mozilla/5.0 {chrome} (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
        "Mozilla/5.0 (compatible; YandexRenderResourcesBot/1.0; +http://yandex.com/bots)",
    ]
    readers = [
        f"Mozilla/5.0 (Windows NT 10.0; Win64; x64) {chrome}",
        # A phone with "bot" in its name.
        f"Mozilla/5.0 (Linux; Android 11; CUBOT X30) {chrome}",
    ]
    report = {
        "kind": "react",
        "message": "Failed to fetch dynamically imported module: "
        "https://playchessbooks.site/assets/ContentRoutes-BCV2-4yq.js",
        "path": "/openings/kings-gambit?x=1",
        "release": "abc",
    }
    with caplog.at_level("INFO", logger="app.api.routes"):
        for agent in crawlers + readers:
            r = c.post("/api/v1/client-errors", json=report, headers={"User-Agent": agent})
            assert r.status_code == 204
    assert len([m for m in caplog.messages if m.startswith("CLIENT_ERROR")]) == len(readers)
    kept = [r for r in caplog.records if r.getMessage().startswith("CLIENT_CRAWLER")]
    assert [r.levelname for r in kept] == ["INFO"] * len(crawlers)
    assert "path=/openings/kings-gambit " in kept[0].getMessage()
    assert "Googlebot" in kept[0].getMessage()


def test_client_reload_report_is_logged_apart_from_errors(caplog) -> None:  # type: ignore[no-untyped-def]
    from app.api.deps import default_services
    from app.main import create_app
    from app.settings import get_settings

    c = TestClient(create_app(default_services(get_settings())))
    message = (
        "'text/html' is not a valid JavaScript MIME type for module script "
        "'https://playchessbooks.site/assets/FeatureDemos-nMtf1nNn.js'."
    )
    with caplog.at_level("INFO", logger="app.api.routes"):
        r = c.post(
            "/api/v1/client-errors",
            json={"kind": "reload", "message": message, "path": "/?x=1", "release": "abc"},
        )
    assert r.status_code == 204
    assert not [m for m in caplog.messages if m.startswith("CLIENT_ERROR")]
    line = next(m for m in caplog.messages if m.startswith("CLIENT_RELOAD"))
    assert "path=/ " in line and "release=abc" in line and "FeatureDemos" in line
    record = next(r for r in caplog.records if r.getMessage().startswith("CLIENT_RELOAD"))
    assert record.levelname == "INFO"
