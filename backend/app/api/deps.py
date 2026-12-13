# SPDX-License-Identifier: GPL-3.0-or-later
"""Long-lived services shared by the routes (overridable in tests)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Annotated

from fastapi import Depends, Request

from app.auth import AuthError, SupabaseAuth, User
from app.jobs import JobStore, RateLimiter
from app.pipeline.board import ChessQReader
from app.pipeline.run import Readers
from app.providers.text_readers import (
    PAID_READERS,
    CappedReader,
    DailyCapPerKey,
    TextReader,
    build_readers,
)
from app.settings import Settings


@dataclass
class Services:
    settings: Settings
    jobs: JobStore
    limiter: RateLimiter
    readers: Callable[[], Readers]
    # Finding lessons on a book page is cheap and done page by page, so it has its own bucket.
    regions_limiter: RateLimiter = field(default_factory=lambda: RateLimiter("600/hour"))
    # Reading the board for the review step: separate from the lesson budget.
    board_limiter: RateLimiter = field(default_factory=lambda: RateLimiter("60/hour"))
    gemini_per_ip: DailyCapPerKey = field(default_factory=lambda: DailyCapPerKey(100))
    # Checks access tokens; None when SUPABASE_URL isn't set (see require_user).
    auth: SupabaseAuth | None = None

    def readers_for(self, client: str) -> Readers:
        """The readers, with paid ones (Gemini, LlamaParse) limited per client
        (GEMINI_DAILY_CAP_PER_IP)."""
        r = self.readers()

        def cap(reader: TextReader) -> TextReader:
            return (
                CappedReader(reader, self.gemini_per_ip, client)
                if reader.name in PAID_READERS
                else reader
            )

        return Readers(r.board, cap(r.text), cap(r.fallback) if r.fallback else None, r.cross_check)


def default_services(settings: Settings) -> Services:
    board: ChessQReader | None = None

    def readers() -> Readers:
        nonlocal board
        board = board or ChessQReader(settings.chessq_model_path)  # loaded on first use
        text, fallback = build_readers(settings)
        return Readers(board, text, fallback, settings.text_cross_check)

    return Services(
        settings=settings,
        jobs=JobStore(settings.tmp_dir, settings.job_timeout_s),
        limiter=RateLimiter(settings.rate_limit_per_ip),
        readers=readers,
        regions_limiter=RateLimiter(settings.regions_rate_limit_per_ip),
        board_limiter=RateLimiter(settings.board_rate_limit_per_ip),
        gemini_per_ip=DailyCapPerKey(settings.gemini_daily_cap_per_ip),
        auth=build_auth(settings),
    )


def build_auth(settings: Settings) -> SupabaseAuth | None:
    if not settings.supabase_url:
        return None
    if not settings.supabase_publishable_key:
        raise RuntimeError("SUPABASE_URL is set but SUPABASE_PUBLISHABLE_KEY is not.")
    return SupabaseAuth(settings.supabase_url, settings.supabase_publishable_key)


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services


LOCAL_USER = User(id="local")


async def require_user(
    request: Request, services: Annotated[Services, Depends(get_services)]
) -> User:
    """The signed-in user, from `Authorization: Bearer <access token>`; 401 without one."""
    if services.auth is None:
        if services.settings.auth_required:
            raise AuthError(503, "AUTH_NOT_CONFIGURED", "Accounts are not set up on this server.")
        return LOCAL_USER
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise AuthError(401, "AUTH_REQUIRED", "Please sign in to use this.")
    return await services.auth.verify(token.strip())
