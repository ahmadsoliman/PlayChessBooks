# SPDX-License-Identifier: GPL-3.0-or-later
"""Who is calling: checks the Supabase Auth access token on each API request.

The frontend sends the signed-in user's access token as `Authorization: Bearer <jwt>`.
Tokens signed with an asymmetric key (ES256/RS256, the default for new Supabase projects) are
checked locally against the project's public keys (JWKS). Tokens signed with the legacy shared
secret (HS256) are checked by asking Supabase Auth (`GET /auth/v1/user`), so the backend never
needs the secret.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any

import httpx
import jwt

log = logging.getLogger(__name__)

ASYMMETRIC = {"ES256", "RS256", "EdDSA"}
JWKS_TTL_S = 600  # Supabase's edge caches the JWKS for 10 minutes; don't keep it longer
JWKS_MIN_REFRESH_S = 30  # an unknown key id refetches the keys, at most this often
LEEWAY_S = 30


@dataclass(frozen=True)
class User:
    id: str
    email: str | None = None
    # The verified access token, to act as this user towards Supabase (the paid-read budget).
    token: str = field(default="", repr=False, compare=False)


class AuthError(Exception):
    """The request has no valid token (401), or auth can't be checked right now (503)."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


Fetch = Callable[[str, dict[str, str]], Awaitable[tuple[int, Any]]]


async def _http_get(url: str, headers: dict[str, str]) -> tuple[int, Any]:
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get(url, headers=headers)
    try:
        body = r.json()
    except json.JSONDecodeError:
        body = None
    return r.status_code, body


class SupabaseAuth:
    def __init__(self, url: str, publishable_key: str, fetch: Fetch | None = None) -> None:
        self.base = url.rstrip("/")
        self.issuer = f"{self.base}/auth/v1"
        self.key = publishable_key
        self.fetch = fetch or _http_get
        self._jwks: dict[str, jwt.PyJWK] = {}
        self._jwks_at: float | None = None  # monotonic time of the last fetch
        self._lock = asyncio.Lock()
        # HS256 tokens confirmed by Supabase Auth: sha256(token) -> (user, valid until).
        self._confirmed: dict[str, tuple[User, float]] = {}

    async def _keys(self, refresh: bool = False) -> dict[str, jwt.PyJWK]:
        # Not 0.0 for "never": monotonic time can be smaller than the TTL on a fresh machine.
        age = None if self._jwks_at is None else time.monotonic() - self._jwks_at
        stale = age is None or age > JWKS_TTL_S
        may_refresh = age is None or age > JWKS_MIN_REFRESH_S
        if not (stale or (refresh and may_refresh)):
            return self._jwks
        async with self._lock:
            try:
                status, body = await self.fetch(f"{self.issuer}/.well-known/jwks.json", {})
            except httpx.HTTPError as e:
                log.warning("could not fetch the Supabase JWKS: %s", e)
                if not self._jwks:
                    raise AuthError(503, "AUTH_UNAVAILABLE", "Sign-in can't be checked now.") from e
                return self._jwks
            keys: dict[str, jwt.PyJWK] = {}
            if status == 200 and isinstance(body, dict):
                for k in body.get("keys", []):
                    try:
                        keys[k["kid"]] = jwt.PyJWK(k)
                    except (KeyError, jwt.PyJWTError):
                        continue
            self._jwks, self._jwks_at = keys, time.monotonic()
            return keys

    async def verify(self, token: str) -> User:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as e:
            raise AuthError(401, "AUTH_INVALID", "Please sign in again.") from e
        alg = header.get("alg")
        if alg in ASYMMETRIC:
            claims = await self._verify_local(token, alg, header.get("kid"))
        elif alg == "HS256":
            return replace(await self._verify_remote(token), token=token)
        else:
            raise AuthError(401, "AUTH_INVALID", "Please sign in again.")
        return replace(self._user(claims), token=token)

    async def _verify_local(self, token: str, alg: str, kid: str | None) -> dict[str, Any]:
        keys = await self._keys()
        if kid not in keys:
            keys = await self._keys(refresh=True)
        key = keys.get(kid or "")
        if key is None or key.algorithm_name != alg:
            raise AuthError(401, "AUTH_INVALID", "Please sign in again.")
        try:
            claims: dict[str, Any] = jwt.decode(
                token,
                key,
                algorithms=[alg],
                audience="authenticated",
                issuer=self.issuer,
                leeway=LEEWAY_S,
                options={"require": ["exp", "sub", "iss", "aud"]},
            )
        except jwt.ExpiredSignatureError as e:
            raise AuthError(401, "AUTH_EXPIRED", "Your session expired. Please sign in.") from e
        except jwt.PyJWTError as e:
            raise AuthError(401, "AUTH_INVALID", "Please sign in again.") from e
        return claims

    @staticmethod
    def _user(claims: dict[str, Any]) -> User:
        if claims.get("role") != "authenticated" or claims.get("is_anonymous") is True:
            raise AuthError(401, "AUTH_INVALID", "Please sign in with an account.")
        email = claims.get("email")
        return User(id=str(claims["sub"]), email=email if isinstance(email, str) else None)

    async def _verify_remote(self, token: str) -> User:
        digest = hashlib.sha256(token.encode()).hexdigest()
        now = time.monotonic()
        hit = self._confirmed.get(digest)
        if hit and hit[1] > now:
            return hit[0]
        try:
            # Unverified claims only to bound the cache; Supabase Auth decides validity.
            claims = jwt.decode(token, options={"verify_signature": False})
        except jwt.PyJWTError as e:
            raise AuthError(401, "AUTH_INVALID", "Please sign in again.") from e
        try:
            status, body = await self.fetch(
                f"{self.issuer}/user",
                {"apikey": self.key, "Authorization": f"Bearer {token}"},
            )
        except httpx.HTTPError as e:
            raise AuthError(503, "AUTH_UNAVAILABLE", "Sign-in can't be checked now.") from e
        if status != 200 or not isinstance(body, dict) or not body.get("id"):
            raise AuthError(401, "AUTH_INVALID", "Please sign in again.")
        if body.get("is_anonymous") is True:
            raise AuthError(401, "AUTH_INVALID", "Please sign in with an account.")
        user = User(id=str(body["id"]), email=body.get("email"))
        exp = float(claims.get("exp", 0)) - time.time()
        if exp > 0:
            if len(self._confirmed) > 10_000:
                self._confirmed = {k: v for k, v in self._confirmed.items() if v[1] > now}
            self._confirmed[digest] = (user, now + min(exp, 60))
        return user
