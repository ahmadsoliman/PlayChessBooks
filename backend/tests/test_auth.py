# SPDX-License-Identifier: GPL-3.0-or-later
"""The API needs a signed-in Supabase user (access token) on every endpoint that reads pages."""

import asyncio
import time
from pathlib import Path
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app.api.deps import Services
from app.auth import AuthError, SupabaseAuth
from app.jobs import JobStore, RateLimiter
from app.main import create_app
from app.pipeline.run import Readers
from app.settings import Settings
from tests.test_extract_api import SAMPLE_MD, StubBoard, StubText, page_png

URL = "https://example-ref.supabase.co"
ISSUER = f"{URL}/auth/v1"
KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())
JWK = {**jwt.algorithms.ECAlgorithm.to_jwk(KEY.public_key(), as_dict=True), "kid": "k1"}
JWK["alg"] = "ES256"


def token(sub: str = "user-a", key: Any = KEY, kid: str = "k1", **over: Any) -> str:
    claims = {
        "sub": sub,
        "aud": "authenticated",
        "iss": ISSUER,
        "role": "authenticated",
        "exp": int(time.time()) + 3600,
        "email": f"{sub}@example.com",
    } | over
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": kid})


class FakeSupabase:
    """Answers the JWKS and /user requests that SupabaseAuth makes."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.hs_users: dict[str, str] = {}

    async def __call__(self, url: str, headers: dict[str, str]) -> tuple[int, Any]:
        self.calls.append(url)
        if url.endswith("/.well-known/jwks.json"):
            return 200, {"keys": [JWK]}
        if url.endswith("/auth/v1/user"):
            assert headers["apikey"] == "sb_publishable_test"
            tok = headers["Authorization"].removeprefix("Bearer ")
            if tok in self.hs_users:
                return 200, {"id": self.hs_users[tok], "email": "hs@example.com"}
            return 401, {"msg": "invalid JWT"}
        return 404, None


def make(tmp_path: Path) -> tuple[TestClient, FakeSupabase]:
    fake = FakeSupabase()
    settings = Settings(tmp_dir=str(tmp_path), auth_required=True)
    services = Services(
        settings,
        JobStore(str(tmp_path), 30),
        RateLimiter("100/hour"),
        lambda: Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)),
        auth=SupabaseAuth(URL, "sb_publishable_test", fetch=fake),
    )
    return TestClient(create_app(services)), fake


def bearer(t: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {t}"}


def post_board(client: TestClient, headers: dict[str, str] | None = None) -> Any:
    files = {"image": ("page.png", page_png(), "image/png")}
    return client.post("/api/v1/board", files=files, headers=headers or {})


def test_public_endpoints_stay_open(tmp_path: Path) -> None:
    client, _ = make(tmp_path)
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/styles").status_code == 200


@pytest.mark.parametrize("path", ["/api/v1/board", "/api/v1/extract", "/api/v1/regions"])
def test_page_endpoints_need_a_token(tmp_path: Path, path: str) -> None:
    client, _ = make(tmp_path)
    files = {"image": ("page.png", page_png(), "image/png")}
    r = client.post(path, files=files)
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "AUTH_REQUIRED"
    assert r.headers["www-authenticate"] == "Bearer"


def test_job_status_needs_a_token(tmp_path: Path) -> None:
    client, _ = make(tmp_path)
    assert client.get("/api/v1/jobs/abc").status_code == 401


def test_valid_token_is_accepted(tmp_path: Path) -> None:
    client, _ = make(tmp_path)
    r = post_board(client, bearer(token()))
    assert r.status_code == 200, r.text


@pytest.mark.parametrize(
    ("tok", "code"),
    [
        (token(key=OTHER_KEY), "AUTH_INVALID"),  # signed by someone else
        (token(exp=int(time.time()) - 3600), "AUTH_EXPIRED"),
        (token(aud="something-else"), "AUTH_INVALID"),
        (token(iss="https://evil.example/auth/v1"), "AUTH_INVALID"),
        (token(role="anon"), "AUTH_INVALID"),  # the publishable key's own token
        (token(is_anonymous=True), "AUTH_INVALID"),
        (token(kid="unknown"), "AUTH_INVALID"),
        ("not-a-jwt", "AUTH_INVALID"),
    ],
)
def test_bad_tokens_are_refused(tmp_path: Path, tok: str, code: str) -> None:
    client, _ = make(tmp_path)
    r = post_board(client, bearer(tok))
    assert r.status_code == 401
    assert r.json()["error"]["code"] == code


def test_alg_none_is_refused(tmp_path: Path) -> None:
    client, _ = make(tmp_path)
    unsigned = jwt.encode(
        {"sub": "a", "aud": "authenticated", "iss": ISSUER, "role": "authenticated"},
        None,  # type: ignore[arg-type]
        algorithm="none",
    )
    assert post_board(client, bearer(unsigned)).status_code == 401


def test_jobs_belong_to_the_account_that_started_them(tmp_path: Path) -> None:
    client, _ = make(tmp_path)
    files = {"image": ("page.png", page_png(), "image/png")}
    r = client.post("/api/v1/extract", files=files, headers=bearer(token("user-a")))
    assert r.status_code == 202, r.text
    job = r.json()["jobId"]
    assert client.get(f"/api/v1/jobs/{job}", headers=bearer(token("user-a"))).status_code == 200
    assert client.get(f"/api/v1/jobs/{job}", headers=bearer(token("user-b"))).status_code == 404


def test_rate_limit_counts_per_account(tmp_path: Path) -> None:
    fake = FakeSupabase()
    settings = Settings(tmp_dir=str(tmp_path), auth_required=True)
    services = Services(
        settings,
        JobStore(str(tmp_path), 30),
        RateLimiter("100/hour"),
        lambda: Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)),
        board_limiter=RateLimiter("1/hour"),
        auth=SupabaseAuth(URL, "sb_publishable_test", fetch=fake),
    )
    client = TestClient(create_app(services))
    assert post_board(client, bearer(token("user-a"))).status_code == 200
    assert post_board(client, bearer(token("user-a"))).status_code == 429
    assert post_board(client, bearer(token("user-b"))).status_code == 200


def test_legacy_hs256_tokens_are_checked_with_supabase_auth() -> None:
    fake = FakeSupabase()
    auth = SupabaseAuth(URL, "sb_publishable_test", fetch=fake)
    good = jwt.encode({"sub": "u1", "exp": int(time.time()) + 600}, "x" * 32, algorithm="HS256")
    fake.hs_users[good] = "u1"
    user = asyncio.run(auth.verify(good))
    assert user.id == "u1"
    asyncio.run(auth.verify(good))  # cached: no second call
    assert sum(u.endswith("/user") for u in fake.calls) == 1
    forged = jwt.encode({"sub": "u1", "exp": int(time.time()) + 600}, "y" * 32, algorithm="HS256")
    with pytest.raises(AuthError):
        asyncio.run(auth.verify(forged))


def test_server_without_supabase_refuses_by_default(tmp_path: Path) -> None:
    settings = Settings(tmp_dir=str(tmp_path), auth_required=True)
    services = Services(
        settings,
        JobStore(str(tmp_path), 30),
        RateLimiter("100/hour"),
        lambda: Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)),
    )
    r = post_board(TestClient(create_app(services)))
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "AUTH_NOT_CONFIGURED"


def test_keys_are_fetched_even_right_after_the_machine_starts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # time.monotonic() counts from boot on Linux, so it can be below the JWKS TTL.
    monkeypatch.setattr("app.auth.time.monotonic", lambda: 5.0)
    fake = FakeSupabase()
    auth = SupabaseAuth(URL, "sb_publishable_test", fetch=fake)
    assert asyncio.run(auth.verify(token())).id == "user-a"


def test_one_read_at_a_time_per_account(tmp_path: Path) -> None:
    fake = FakeSupabase()
    settings = Settings(tmp_dir=str(tmp_path), auth_required=True)
    slow = StubText("local_ocr", SAMPLE_MD, delay=5)
    services = Services(
        settings,
        JobStore(str(tmp_path), 30),
        RateLimiter("100/hour"),
        lambda: Readers(StubBoard(), slow),
        auth=SupabaseAuth(URL, "sb_publishable_test", fetch=fake),
    )
    with TestClient(create_app(services)) as client:
        files = {"image": ("page.png", page_png(), "image/png")}
        first = client.post("/api/v1/extract", files=files, headers=bearer(token("user-a")))
        assert first.status_code == 202, first.text
        again = client.post("/api/v1/extract", files=files, headers=bearer(token("user-a")))
        assert again.status_code == 429
        assert again.json()["error"]["code"] == "BUSY"
        other = client.post("/api/v1/extract", files=files, headers=bearer(token("user-b")))
        assert other.status_code == 202


def test_verified_users_carry_their_token(tmp_path: Path) -> None:
    auth = SupabaseAuth(URL, "sb_publishable_test", fetch=FakeSupabase())
    tok = token("user-a")
    user = asyncio.run(auth.verify(tok))
    assert user.id == "user-a" and user.token == tok
    assert tok not in repr(user)
