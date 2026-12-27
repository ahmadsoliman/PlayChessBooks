# SPDX-License-Identifier: GPL-3.0-or-later
"""/billing/cancel and /billing/portal (docs/billing.md): the account's own subscription,
read with the user's token, then Paddle with the server's key."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.deps import Services
from app.auth import SupabaseAuth
from app.jobs import JobStore, RateLimiter
from app.main import create_app
from app.pipeline.run import Readers
from app.settings import Settings
from tests.test_auth import URL, FakeSupabase, bearer, token
from tests.test_extract_api import SAMPLE_MD, StubBoard, StubText


class Backends:
    """Supabase's REST API (the subscription row) and Paddle's API, recorded."""

    def __init__(
        self,
        rows: list[dict[str, Any]],
        paddle_status: int = 200,
        repeats: list[dict[str, Any]] | None = None,
    ) -> None:
        self.rows = rows
        self.paddle_status = paddle_status
        self.repeats = repeats
        self.seen: list[httpx.Request] = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.seen.append(req)
        if req.url.host == "example-ref.supabase.co":
            assert req.headers["apikey"] == "sb_publishable_test"
            if req.url.path == "/rest/v1/repeat_trials":
                if self.repeats is None:  # the migration isn't applied yet
                    return httpx.Response(404, json={"code": "PGRST205"})
                return httpx.Response(200, json=self.repeats)
            assert req.url.path == "/rest/v1/subscriptions"
            return httpx.Response(200, json=self.rows)
        assert req.url.host == "sandbox-api.paddle.com"
        assert req.headers["authorization"] == "Bearer pdl_sdbx_apikey_test"
        if self.paddle_status != 200:
            return httpx.Response(self.paddle_status, json={"error": {"code": "x"}})
        if req.url.path.endswith("/cancel"):
            return httpx.Response(
                200,
                json={
                    "data": {
                        "id": "sub_1",
                        "scheduled_change": {
                            "action": "cancel",
                            "effective_at": "2026-12-22T10:00:00Z",
                        },
                    }
                },
            )
        if req.method == "PATCH":
            return httpx.Response(
                200, json={"data": {"id": "sub_1", "next_billed_at": "2026-12-22T10:00:00Z"}}
            )
        return httpx.Response(
            200, json={"data": {"urls": {"general": {"overview": "https://portal.example/x"}}}}
        )


ROW = {
    "provider_subscription_id": "sub_1",
    "provider_customer_id": "ctm_1",
    "status": "trialing",
    "cancel_at_period_end": False,
}


def make(
    tmp_path: Path, backends: Backends, key: str | None = "pdl_sdbx_apikey_test"
) -> TestClient:
    settings = Settings(
        tmp_dir=str(tmp_path),
        supabase_url=URL,
        supabase_publishable_key="sb_publishable_test",
        paddle_api_key=SecretStr(key) if key else None,
    )
    services = Services(
        settings,
        JobStore(str(tmp_path), 30),
        RateLimiter("100/hour"),
        lambda: Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)),
        auth=SupabaseAuth(URL, "sb_publishable_test", fetch=FakeSupabase()),
        billing_transport=httpx.MockTransport(backends),
    )
    return TestClient(create_app(services))


def test_cancel_ends_the_subscription_at_the_end_of_the_period(tmp_path: Path) -> None:
    backends = Backends([ROW])
    client = make(tmp_path, backends)
    t = token()
    r = client.post("/api/v1/billing/cancel", headers=bearer(t))
    assert r.status_code == 200, r.text
    assert r.json() == {"ends_at": "2026-12-22T10:00:00Z"}
    read, cancel = backends.seen
    assert read.headers["authorization"] == f"Bearer {t}"  # as the user: RLS shows only theirs
    assert cancel.url.path == "/subscriptions/sub_1/cancel"
    assert json.loads(cancel.content) == {"effective_from": "next_billing_period"}


def test_keep_takes_back_a_cancel_before_it_happens(tmp_path: Path) -> None:
    backends = Backends([ROW | {"cancel_at_period_end": True}])
    r = make(tmp_path, backends).post("/api/v1/billing/keep", headers=bearer(token()))
    assert r.status_code == 200, r.text
    assert r.json() == {"renews_at": "2026-12-22T10:00:00Z"}
    keep = backends.seen[1]
    assert (keep.method, keep.url.path) == ("PATCH", "/subscriptions/sub_1")
    assert json.loads(keep.content) == {"scheduled_change": None}

    # Nothing to take back: not cancelled, or already ended. Paddle isn't asked.
    for row in (ROW, ROW | {"status": "canceled", "cancel_at_period_end": True}):
        backends = Backends([row])
        r = make(tmp_path, backends).post("/api/v1/billing/keep", headers=bearer(token()))
        assert r.status_code == 409 and r.json()["error"]["code"] == "NOT_CANCELED"
        assert len(backends.seen) == 1


def test_a_second_free_week_is_cancelled_at_once(tmp_path: Path) -> None:
    path = "/api/v1/billing/repeat-trial/cancel"
    backends = Backends([ROW], repeats=[{"provider_subscription_id": "sub_2"}])
    t = token()
    r = make(tmp_path, backends).post(path, headers=bearer(t))
    assert r.status_code == 200, r.text
    read, cancel = backends.seen
    assert read.headers["authorization"] == f"Bearer {t}"
    assert read.url.params["activated_at"] == "is.null"  # never one that has been paid
    assert cancel.url.path == "/subscriptions/sub_2/cancel"  # not the account's own plan
    assert json.loads(cancel.content) == {"effective_from": "immediately"}

    r = make(tmp_path, Backends([ROW], repeats=[])).post(path, headers=bearer(token()))
    assert r.status_code == 404 and r.json()["error"]["code"] == "NO_SUBSCRIPTION"
    r = make(tmp_path, Backends([ROW])).post(path, headers=bearer(token()))
    assert r.status_code == 503
    assert make(tmp_path, Backends([ROW], repeats=[])).post(path).status_code == 401


def test_portal_link_for_the_accounts_subscription(tmp_path: Path) -> None:
    backends = Backends([ROW])
    r = make(tmp_path, backends).post("/api/v1/billing/portal", headers=bearer(token()))
    assert r.status_code == 200, r.text
    assert r.json() == {"url": "https://portal.example/x"}
    portal = backends.seen[1]
    assert portal.url.path == "/customers/ctm_1/portal-sessions"
    assert json.loads(portal.content) == {"subscription_ids": ["sub_1"]}


def test_without_a_subscription_or_billing(tmp_path: Path) -> None:
    r = make(tmp_path, Backends([])).post("/api/v1/billing/cancel", headers=bearer(token()))
    assert r.status_code == 404 and r.json()["error"]["code"] == "NO_SUBSCRIPTION"
    ended = Backends([ROW | {"status": "canceled"}])
    r = make(tmp_path, ended).post("/api/v1/billing/cancel", headers=bearer(token()))
    assert r.status_code == 409
    r = make(tmp_path, Backends([ROW]), key=None).post(
        "/api/v1/billing/portal", headers=bearer(token())
    )
    assert r.status_code == 503 and r.json()["error"]["code"] == "BILLING_OFF"


def test_paddle_errors_and_sign_in(tmp_path: Path) -> None:
    r = make(tmp_path, Backends([ROW], paddle_status=400)).post(
        "/api/v1/billing/cancel", headers=bearer(token())
    )
    assert r.status_code == 502 and r.json()["error"]["code"] == "PROVIDER_ERROR"
    assert make(tmp_path, Backends([ROW])).post("/api/v1/billing/cancel").status_code == 401
