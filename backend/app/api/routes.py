# SPDX-License-Identifier: GPL-3.0-or-later
"""HTTP routes (PRD §16)."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from app.api.deps import Services, get_services
from app.models.lesson import Lesson
from app.pipeline.errors import PipelineError
from app.pipeline.run import Step, analyze
from app.styles import STYLES

router = APIRouter()


class Health(BaseModel):
    status: str
    version: str


class Camel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, serialize_by_alias=True
    )


class JobCreated(Camel):
    job_id: str


class JobError(Camel):
    code: str
    message: str
    detail: dict[str, Any] = {}


class JobView(Camel):
    status: Literal["queued", "running", "done", "error"]
    step: Step | None = None
    lesson: Lesson | None = None
    pgn: str | None = None
    error: JobError | None = None
    partial: dict[str, Any] | None = None


@router.get("/health")
def health() -> Health:
    return Health(status="ok", version="0.1.0")


@router.get("/styles")
def styles() -> list[str]:
    return list(STYLES)


def _client_ip(request: Request, trust_proxy: bool) -> str:
    if trust_proxy and (fwd := request.headers.get("x-forwarded-for")):
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status, content={"error": {"code": code, "message": message, "detail": {}}}
    )


@router.post("/extract", status_code=202, response_model=JobCreated)
async def extract(
    request: Request,
    services: Annotated[Services, Depends(get_services)],
    image: Annotated[UploadFile, File()],
    style: Annotated[str, Form()] = "figurine-wb",
) -> JobCreated | JSONResponse:
    settings = services.settings
    if style not in STYLES:
        return _error(400, "BAD_REQUEST", f"Unknown book style: {style}.")
    if not services.limiter.allow(_client_ip(request, settings.trust_proxy_headers)):
        return _error(429, "RATE_LIMITED", "Too many pages for now. Please try again later.")
    limit = settings.max_upload_mb * 1024 * 1024
    data = await image.read(limit + 1)
    if len(data) > limit:
        return _error(413, "BAD_IMAGE", f"The image is larger than {settings.max_upload_mb} MB.")
    if not data:
        return _error(400, "BAD_IMAGE", "The upload is empty.")
    try:
        readers = services.readers()
    except PipelineError as e:
        return _error(503, e.code, e.message)
    book_style = STYLES[style]

    async def runner(payload: bytes, progress: Any) -> Any:
        return await analyze(payload, readers, book_style, progress)

    job = services.jobs.submit(data, runner)
    return JobCreated(job_id=job.id)


@router.get("/jobs/{job_id}", response_model=JobView, response_model_exclude_none=True)
def get_job(job_id: str, services: Annotated[Services, Depends(get_services)]) -> JobView:
    job = services.jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Job not found or expired.")
    view = JobView(status=job.status, step=job.step, partial=job.partial)
    if job.analysis:
        view.lesson, view.pgn = job.analysis.lesson, job.analysis.pgn
    if job.error:
        view.error = JobError(**job.error)
    return view
