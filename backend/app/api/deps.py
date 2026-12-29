# SPDX-License-Identifier: GPL-3.0-or-later
"""Long-lived services shared by the routes (overridable in tests)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from threading import Lock
from typing import Annotated

import httpx
from fastapi import Depends, Request

from app.auth import AuthError, SupabaseAuth, User
from app.coach.budget import (
    CoachBudget,
    MemoryCoachBudget,
    MemoryCoachCounts,
    SupabaseCoachBudget,
)
from app.coach.service import CoachModel, GeminiCoachModel
from app.jobs import JobStore, RateLimiter
from app.pipeline.board import BoardModelReader
from app.pipeline.run import Readers
from app.providers.budget import (
    MemoryBudget,
    MemoryRereadBudget,
    PaidBudget,
    RereadLedger,
    SupabaseBudget,
    SupabaseRereadBudget,
)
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
    # Error reports from the browser (POST /client-errors): per IP, and for everyone together,
    # so they can't flood the logs.
    # Reading fixed page text again (POST /reread): CPU only, no reader.
    reread_limiter: RateLimiter = field(default_factory=lambda: RateLimiter("600/hour"))
    error_report_limiter: RateLimiter = field(default_factory=lambda: RateLimiter("30/hour"))
    error_report_total: RateLimiter = field(default_factory=lambda: RateLimiter("600/hour"))
    gemini_per_ip: DailyCapPerKey = field(default_factory=lambda: DailyCapPerKey(100))
    # The one re-read of each lesson's page, when it is counted in memory.
    rereads: RereadLedger = field(default_factory=RereadLedger)
    # Checks access tokens; None when SUPABASE_URL isn't set (see require_user).
    auth: SupabaseAuth | None = None
    # The AI coach: its model (None = off), per-minute limit and in-memory daily counts.
    coach: Callable[[], CoachModel | None] = lambda: None
    coach_limiter: RateLimiter = field(default_factory=lambda: RateLimiter("6/minute"))
    coach_counts: MemoryCoachCounts = field(default_factory=lambda: MemoryCoachCounts(40))
    # Paddle and Supabase calls for /billing go through this (tests pass a mock transport).
    billing_transport: httpx.AsyncBaseTransport | None = None

    def coach_budget_for(self, client: str, user: User) -> CoachBudget:
        """Where coach explanations are counted: like paid reads (budget_for)."""
        s = self.settings
        if (
            self.auth is not None
            and user.token
            and s.paid_read_budget == "database"
            and s.supabase_url
            and s.supabase_publishable_key
        ):
            return SupabaseCoachBudget(s.supabase_url, s.supabase_publishable_key, user.token)
        return MemoryCoachBudget(self.coach_counts, client)

    def budget_for(self, client: str, user: User, reread_of: str | None = None) -> PaidBudget:
        """Where paid reads are counted: in the database for signed-in users (it survives
        restarts), in memory otherwise (local development) or with PAID_READ_BUDGET=memory.
        `reread_of`: the lesson whose page is read again, which works once per lesson."""
        s = self.settings
        if (
            self.auth is not None
            and user.token
            and s.paid_read_budget == "database"
            and s.supabase_url
            and s.supabase_publishable_key
        ):
            if reread_of is not None:
                return SupabaseRereadBudget(
                    s.supabase_url, s.supabase_publishable_key, user.token, reread_of
                )
            return SupabaseBudget(s.supabase_url, s.supabase_publishable_key, user.token)
        budget = MemoryBudget(self.gemini_per_ip, client)
        if reread_of is not None:
            return MemoryRereadBudget(budget, self.rereads, client, reread_of)
        return budget

    def readers_for(self, client: str, user: User, reread_of: str | None = None) -> Readers:
        """The readers, with paid ones (Gemini, LlamaParse) counted against the caller's
        daily budget."""
        r = self.readers()
        budget = self.budget_for(client, user, reread_of)

        def cap(reader: TextReader, new_page: bool = True) -> TextReader:
            if reader.name not in PAID_READERS:
                return reader
            return CappedReader(reader, budget, new_page)

        # The fallback reads (or cross-checks) a page the main reader has already counted,
        # unless the main reader is free (local OCR).
        main_paid = r.text.name in PAID_READERS
        fallback = cap(r.fallback, new_page=not main_paid) if r.fallback else None
        return replace(r, text=cap(r.text), fallback=fallback)


def default_services(settings: Settings) -> Services:
    board: BoardModelReader | None = None
    loading = Lock()  # the first board can come while the model is preloaded (app/main.py)

    def readers() -> Readers:
        nonlocal board
        with loading:
            board = board or BoardModelReader(settings.board_model_path)  # loaded on first use
        text, fallback = build_readers(settings)
        return Readers(board, text, fallback, settings.text_cross_check)

    coach_model: CoachModel | None = None

    def coach() -> CoachModel | None:
        nonlocal coach_model
        if not settings.coach_enabled or settings.gemini_api_key is None:
            return None
        coach_model = coach_model or GeminiCoachModel(
            settings.gemini_api_key.get_secret_value(),
            settings.coach_model,
            settings.coach_temperature,
            settings.coach_max_output_tokens,
            settings.gemini_thinking_level,
        )
        return coach_model

    return Services(
        settings=settings,
        jobs=JobStore(settings.tmp_dir, settings.job_timeout_s),
        limiter=RateLimiter(settings.rate_limit_per_ip),
        readers=readers,
        regions_limiter=RateLimiter(settings.regions_rate_limit_per_ip),
        board_limiter=RateLimiter(settings.board_rate_limit_per_ip),
        gemini_per_ip=DailyCapPerKey(settings.gemini_daily_cap_per_ip),
        auth=build_auth(settings),
        coach=coach,
        coach_limiter=RateLimiter(settings.coach_rate_limit),
        coach_counts=MemoryCoachCounts(settings.coach_daily_cap_per_user),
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
