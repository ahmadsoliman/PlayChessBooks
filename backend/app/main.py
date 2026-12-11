# SPDX-License-Identifier: GPL-3.0-or-later
"""FastAPI application factory."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.deps import Services, default_services
from app.api.routes import router
from app.auth import AuthError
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
    if svc.auth is None and not settings.auth_required:
        logging.getLogger("app").warning(
            "AUTH_REQUIRED=false: the API is open to anyone. Use this only for local development."
        )

    @app.exception_handler(AuthError)
    async def auth_error(_request: Request, e: AuthError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if e.status == 401 else None
        return JSONResponse(
            status_code=e.status,
            content={"error": {"code": e.code, "message": e.message, "detail": {}}},
            headers=headers,
        )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
    )
    app.include_router(router, prefix="/api/v1")
    return app


app = create_app()
