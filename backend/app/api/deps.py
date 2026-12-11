# SPDX-License-Identifier: GPL-3.0-or-later
"""Long-lived services shared by the routes (overridable in tests)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

from fastapi import Request

from app.jobs import JobStore, RateLimiter
from app.pipeline.board import ChessQReader
from app.pipeline.run import Readers
from app.providers.text_readers import CappedReader, DailyCapPerKey, TextReader, build_readers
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

    def readers_for(self, client: str) -> Readers:
        """The readers, with Gemini limited per client (GEMINI_DAILY_CAP_PER_IP)."""
        r = self.readers()

        def cap(reader: TextReader) -> TextReader:
            return (
                CappedReader(reader, self.gemini_per_ip, client)
                if reader.name == "gemini"
                else reader
            )

        return Readers(r.board, cap(r.text), cap(r.fallback) if r.fallback else None)


def default_services(settings: Settings) -> Services:
    board: ChessQReader | None = None

    def readers() -> Readers:
        nonlocal board
        board = board or ChessQReader(settings.chessq_model_path)  # loaded on first use
        text, fallback = build_readers(settings)
        return Readers(board, text, fallback)

    return Services(
        settings=settings,
        jobs=JobStore(settings.tmp_dir, settings.job_timeout_s),
        limiter=RateLimiter(settings.rate_limit_per_ip),
        readers=readers,
        regions_limiter=RateLimiter(settings.regions_rate_limit_per_ip),
        board_limiter=RateLimiter(settings.board_rate_limit_per_ip),
        gemini_per_ip=DailyCapPerKey(settings.gemini_daily_cap_per_ip),
    )


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services
