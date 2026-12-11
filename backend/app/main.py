# SPDX-License-Identifier: GPL-3.0-or-later
"""FastAPI application factory."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.deps import Services, default_services
from app.api.routes import router
from app.settings import get_settings


def _log_to_stderr() -> None:
    """INFO logs of the app (job lines, reader fallbacks) next to uvicorn's own."""
    app_log = logging.getLogger("app")
    if not app_log.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(levelname)s %(name)s: %(message)s"))
        app_log.addHandler(handler)
        app_log.setLevel(logging.INFO)
        app_log.propagate = False


def create_app(services: Services | None = None) -> FastAPI:
    _log_to_stderr()
    settings = get_settings()
    svc = services or default_services(settings)

    @contextlib.asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        svc.jobs.sweep_files(max_age_s=0)  # leftovers from a previous run

        async def sweeper() -> None:
            while True:
                await asyncio.sleep(60)
                svc.jobs.sweep_files()
                svc.jobs.purge()

        task = asyncio.create_task(sweeper())
        yield
        task.cancel()

    app = FastAPI(title="PlayChessBooks API", version="0.1.0", lifespan=lifespan)
    app.state.services = svc
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    app.include_router(router, prefix="/api/v1")
    return app


app = create_app()
