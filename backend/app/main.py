# SPDX-License-Identifier: GPL-3.0-or-later
"""FastAPI application factory."""

import asyncio
import contextlib
import logging
import threading
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.deps import Services, default_services
from app.api.routes import router
from app.auth import AuthError
from app.logbuffer import LogBuffer
from app.settings import get_settings

_FORMAT = logging.Formatter("%(levelname)s %(name)s: %(message)s")


def _log_to_stderr() -> None:
    """INFO logs of the app (job lines, reader fallbacks) next to uvicorn's own."""
    app_log = logging.getLogger("app")
    if not app_log.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(_FORMAT)
        app_log.addHandler(handler)
        app_log.setLevel(logging.INFO)
        app_log.propagate = False


def _add_log_drain(app: FastAPI) -> None:
    """POST /internal/logs answers with the log lines since the last call (settings.log_drain)."""
    buffer = LogBuffer()
    buffer.setFormatter(_FORMAT)
    for name in ("app", "uvicorn.error"):
        logging.getLogger(name).addHandler(buffer)

    @app.post("/internal/logs", include_in_schema=False)
    async def logs() -> list[dict[str, str]]:
        return buffer.drain()


def _preload(services: Services) -> None:
    """Loads the board model and the text reader, so the first page doesn't wait for them."""
    try:
        services.readers()
    except Exception:
        # The first page tries again, and its reader gets the message.
        logging.getLogger("app").exception("PRELOAD_FAILED")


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
        if settings.preload_board_model:
            threading.Thread(target=_preload, args=(svc,), name="preload", daemon=True).start()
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
    if settings.log_drain:
        _add_log_drain(app)
    return app


app = create_app()
