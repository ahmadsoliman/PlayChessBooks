# SPDX-License-Identifier: GPL-3.0-or-later
"""Long-lived services shared by the routes (overridable in tests)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from fastapi import Request

from app.jobs import JobStore, RateLimiter
from app.pipeline.board import ChessQReader
from app.pipeline.run import Readers
from app.providers.text_readers import build_readers
from app.settings import Settings


@dataclass
class Services:
    settings: Settings
    jobs: JobStore
    limiter: RateLimiter
    readers: Callable[[], Readers]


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
    )


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services
