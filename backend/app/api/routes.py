# SPDX-License-Identifier: GPL-3.0-or-later
"""HTTP routes (PRD §16)."""

from __future__ import annotations

import asyncio
import hmac
import logging
import re
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from pydantic.alias_generators import to_camel

from app.api.deps import LOCAL_USER, Services, get_services, require_user
from app.auth import User
from app.billing import Billing, BillingError
from app.coach.budget import NO_ACCESS, SIGNED_OUT, CoachBudgetError
from app.coach.facts import FactsError, check_request
from app.coach.models import CoachReply, CoachRequest, CoachStatus
from app.coach.service import CoachProviderError, answer
from app.jobs import RateLimiter
from app.metrics import METRICS
from app.models.lesson import Lesson, TextRun
from app.pipeline.board import fen_problems
from app.pipeline.errors import PipelineError
from app.pipeline.image import load_image
from app.pipeline.regions import Box, TextItem
from app.pipeline.run import LessonSource, Step, add_turn_check, analyze, build_lesson, read_board
from app.styles import STYLES
from app.text.normalized import NormalizedText, Run, normalize_text
from app.text.text_layer import LayerItem

router = APIRouter()
log = logging.getLogger(__name__)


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


class BoardView(Camel):
    fen: str
    low_confidence: list[str]
    flipped: bool
    side_known: bool
    board_box: tuple[float, float, float, float] | None = None  # fractions: x0, y0, x1, y1


# A dense page has about 2000 words, and a long lesson has up to 20 parts.
LAYER_ITEMS = TypeAdapter(list[LayerItem])
MAX_ITEMS = 20_000
MAX_ACTIVE_JOBS = 1  # queued or running reads per account
# A lesson has at most 20 parts, the first one included (frontend lib/parts.ts MAX_PARTS).
MAX_CONTINUATIONS = 19
# A coach request: 12 positions, 8 pieces of book text and a lesson's text at most.
MAX_COACH_BYTES = 96 * 1024


class PageText(Camel):
    """A text run on the page, in 0..1 page coordinates (PRD §24.8)."""

    text: str = Field(max_length=2000)
    x0: float
    y0: float
    x1: float
    y1: float
    size: float
    bold: bool = False


PAGE_TEXT = TypeAdapter(list[PageText])


Fractions = tuple[float, float, float, float]  # x0, y0, x1, y1


class RegionView(Camel):
    id: str
    boxes: list[Fractions]
    board_box: Fractions | None  # null for a game that starts at its title
    kind: Literal["lesson", "position"]
    score: float
    continues: bool
    # A title over several columns, which the boxes start under.
    title: Fractions | None = None


class TextRunView(Camel):
    """Text in reading order over the page, and whether it goes on to the next one."""

    parts: list[Fractions]
    continues: bool


class RegionsView(Camel):
    regions: list[RegionView]
    columns: list[tuple[float, float]]
    # The end of a lesson from the previous page: the head of the first column (`lead`),
    # then of the next ones while each fills its column (`leadParts`, which starts with
    # `lead`). `leadContinues`: it fills the last column too and goes on overleaf.
    lead: Fractions | None = None
    lead_parts: list[Fractions] = []
    lead_continues: bool = False
    # The lead of a game that started at its title: it goes on past the diagrams that belong to
    # the game. Only when that makes a difference on this page.
    game_lead: TextRunView | None = None
    # Text that belongs to no lesson.
    rest: list[TextRunView] = []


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


@router.get("/metrics", include_in_schema=False)
def metrics(request: Request, services: Annotated[Services, Depends(get_services)]) -> Response:
    token = services.settings.metrics_token
    if token is None:
        raise HTTPException(404, "Not Found")
    sent = request.headers.get("authorization", "")
    if not hmac.compare_digest(sent.encode(), f"Bearer {token.get_secret_value()}".encode()):
        raise HTTPException(401, "Unauthorized")
    return PlainTextResponse(METRICS.render(), media_type="text/plain; version=0.0.4")


class ClientError(BaseModel):
    """An error in the browser (frontend lib/errorReport.ts). Text only: no page content, no
    query strings, no user ids."""

    kind: Literal["error", "unhandledrejection", "react", "reload"] = "error"
    message: str = Field(max_length=1000)
    stack: str = Field(default="", max_length=4000)
    path: str = Field(default="", max_length=300)
    release: str = Field(default="", max_length=64)


MAX_REPORT_BYTES = 8192
_QUERY = re.compile(r"[?#].*$")
_EXTENSION = re.compile(r"chrome-extension:|moz-extension:|safari-(web-)?extension:")
# Crypto wallet extensions set window.ethereum or web3 in every page; the app uses neither.
_WALLET = re.compile(r"\b(ethereum|web3)\b", re.IGNORECASE)
_PLACE = re.compile(r"https?://[^\s()@]+")
_LINE_ONE = re.compile(r":1:\d+$")
_SCRIPT_FILE = re.compile(r"\.(m?js|tsx?)(\?[^:]*)?:\d+:\d+$")
# An extension that wraps navigator.serviceWorker.register and refuses with a bare "Rejected".
_SW_WRAPPER = re.compile(r"ServiceWorkerContainer\.\S+ \(<anonymous>")
# Browser messages that say nothing about the app: sw.js can't be fetched in a private window or
# under strict privacy settings, Microsoft's link scanners, and ResizeObserver's warnings.
_NOISE = re.compile(
    r"^(Script error\.?$"
    r"|ResizeObserver loop (limit exceeded|completed with undelivered notifications)"
    r"|Failed to register a ServiceWorker\b.*An unknown error occurred when fetching the script"
    r"|Object Not Found Matching Id:\d+)"
)

# Search engines' crawlers open pages in a real browser, which gives up on files as it likes. By
# name, not by "bot": some readers' phones have it in theirs (CUBOT).
_CRAWLER = re.compile(
    r"Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google|AdsBot-Google"
    r"|Mediapartners-Google|bingbot|BingPreview|adidxbot|DuckDuckBot|Applebot|Baiduspider"
    r"|Yandex\w*Bot|PetalBot|SeznamBot|Sogou \w+ spider|Yeti/"
    r"|GPTBot|OAI-SearchBot|ClaudeBot|Claude-SearchBot|PerplexityBot",
    re.IGNORECASE,
)


def _foreign(report: ClientError) -> bool:
    """Errors from browser extensions, bots and browsers, which the app can't fix.
    lib/errorReport.ts drops them first; this catches reports from an older release still open
    in a browser."""
    if _EXTENSION.search(report.stack):
        return True
    if _NOISE.search(report.message):
        return True
    if report.message == "Rejected" and _SW_WRAPPER.search(report.stack):
        return True
    if _WALLET.search(report.message) or _WALLET.search(report.stack):
        return True
    # Every place in the stack is the page itself at line 1 (code an extension injected, as
    # in Safari's "global code@https://playchessbooks.site/about:1:16"): no inline scripts.
    places = _PLACE.findall(report.stack)
    return bool(places) and all(_LINE_ONE.search(p) and not _SCRIPT_FILE.search(p) for p in places)


@router.post("/client-errors", status_code=204, include_in_schema=False)
async def client_errors(
    request: Request, services: Annotated[Services, Depends(get_services)]
) -> Response:
    """Log an error report from the browser as one line that starts with CLIENT_ERROR, which
    a log-based alert counts (deploy/monitoring.sh). Open to signed-out visitors (the landing
    page can fail too), so it is limited per IP and in total, and answers 204 either way."""
    ip = _client_ip(request, services.settings.trust_proxy_headers)
    if not services.error_report_limiter.allow(ip) or not services.error_report_total.allow("all"):
        return Response(status_code=204)
    body = await request.body()
    if len(body) > MAX_REPORT_BYTES:
        return Response(status_code=204)
    try:
        report = ClientError.model_validate_json(body)
    except ValidationError:
        return Response(status_code=204)
    if _foreign(report):
        return Response(status_code=204)
    agent = request.headers.get("user-agent", "")
    if _CRAWLER.search(agent):
        # A crawler, not a reader: kept in the log, but not as an error, so no alert counts it.
        log.info(
            "CLIENT_CRAWLER kind=%s path=%s release=%s message=%r agent=%r",
            report.kind,
            _QUERY.sub("", report.path),
            report.release,
            report.message,
            agent[:300],
        )
        return Response(status_code=204)
    if report.kind == "reload":
        # Not an error: a page reloaded itself after its code failed to load (frontend
        # lib/chunkReload.ts), then worked. Logged apart so the CLIENT_ERROR alert skips it.
        log.info(
            "CLIENT_RELOAD path=%s release=%s message=%r",
            _QUERY.sub("", report.path),
            report.release,
            report.message,
        )
        return Response(status_code=204)
    one_line = (report.stack or report.message).replace("\n", " | ")[:2000]
    log.error(
        "CLIENT_ERROR kind=%s path=%s release=%s message=%r stack=%r",
        report.kind,
        _QUERY.sub("", report.path),
        report.release,
        report.message,
        one_line,
    )
    return Response(status_code=204)


@router.get("/styles")
def styles() -> list[str]:
    return list(STYLES)


CurrentUser = Annotated[User, Depends(require_user)]


def _client_key(request: Request, user: User, trust_proxy: bool) -> str:
    """Rate limits and the Gemini cap count per account (per IP when accounts are off)."""
    if user is LOCAL_USER:
        return _client_ip(request, trust_proxy)
    return f"user:{user.id}"


def _client_ip(request: Request, trust_proxy: bool) -> str:
    if trust_proxy and (fwd := request.headers.get("x-forwarded-for")):
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status, content={"error": {"code": code, "message": message, "detail": {}}}
    )


async def _read_upload(
    request: Request,
    services: Services,
    image: UploadFile,
    style: str,
    user: User,
    limiter: RateLimiter | None = None,
) -> bytes | JSONResponse:
    """Shared checks for uploads: style, rate limit, size."""
    settings = services.settings
    if style not in STYLES:
        return _error(400, "BAD_REQUEST", f"Unknown book style: {style}.")
    limiter = limiter or services.limiter
    if not limiter.allow(_client_key(request, user, settings.trust_proxy_headers)):
        return _error(429, "RATE_LIMITED", "Too many pages for now. Please try again later.")
    limit = settings.max_upload_mb * 1024 * 1024
    data = await image.read(limit + 1)
    if len(data) > limit:
        return _error(413, "BAD_IMAGE", f"The image is larger than {settings.max_upload_mb} MB.")
    if not data:
        return _error(400, "BAD_IMAGE", "The upload is empty.")
    return data


@router.post("/board", response_model=BoardView)
async def board(
    request: Request,
    services: Annotated[Services, Depends(get_services)],
    user: CurrentUser,
    image: Annotated[UploadFile, File()],
    style: Annotated[str, Form()] = "figurine-wb",
) -> BoardView | JSONResponse:
    """Read only the board, for the position review (PRD §22.3). The image stays in memory."""
    data = await _read_upload(request, services, image, style, user, services.board_limiter)
    if isinstance(data, JSONResponse):
        return data
    try:
        readers = services.readers_for(
            _client_key(request, user, services.settings.trust_proxy_headers), user
        )
        result = await asyncio.wait_for(
            read_board(data, readers, STYLES[style]), services.settings.job_timeout_s
        )
    except PipelineError as e:
        METRICS.count("pcb_board_reads_total", result=e.code)
        status = 503 if e.code == "MODEL_MISSING" else 422
        return JSONResponse(
            status_code=status,
            content={"error": {"code": e.code, "message": e.message, "detail": e.detail}},
        )
    except TimeoutError:
        METRICS.count("pcb_board_reads_total", result="TIMEOUT")
        return _error(504, "TIMEOUT", "Reading the board took too long.")
    METRICS.count("pcb_board_reads_total", result="ok" if result.side_known else "ok_side_guessed")
    return BoardView(
        fen=result.fen,
        low_confidence=result.low_confidence,
        flipped=result.flipped,
        side_known=result.side_known,
        board_box=result.board_box,
    )


@router.post("/extract", status_code=202, response_model=JobCreated)
async def extract(
    request: Request,
    services: Annotated[Services, Depends(get_services)],
    user: CurrentUser,
    image: Annotated[UploadFile, File()],
    style: Annotated[str, Form()] = "figurine-wb",
    start_fen: Annotated[str | None, Form(alias="startFen")] = None,
    text_layer: Annotated[str | None, Form(alias="textLayer")] = None,
    continuations: Annotated[list[UploadFile] | None, File()] = None,
    reread_of: Annotated[str | None, Form(alias="rereadOf", min_length=1, max_length=100)] = None,
) -> JobCreated | JSONResponse:
    """Read a page into a lesson. With `rereadOf` (a saved lesson's id) its page is read a
    second time, which works once per lesson: the budget keeps count (providers/budget.py)."""
    # One read at a time per account: the server reads only a couple of pages at once, so
    # one account mustn't keep everyone else waiting. Checked before the rate limit token.
    if user is not LOCAL_USER and services.jobs.active(user.id) >= MAX_ACTIVE_JOBS:
        return _error(
            429, "BUSY", "A page from your account is still being read. Please wait for it."
        )
    data = await _read_upload(request, services, image, style, user)
    if isinstance(data, JSONResponse):
        return data
    # Where the text goes on: the next column or page, or more photos (text only).
    if len(continuations or []) > MAX_CONTINUATIONS:
        return _error(
            400, "BAD_REQUEST", f"A lesson can go on over at most {MAX_CONTINUATIONS} more parts."
        )
    more: list[bytes] = []
    for part in continuations or []:
        limit = services.settings.max_upload_mb * 1024 * 1024
        part_data = await part.read(limit + 1)
        if len(part_data) > limit:
            return _error(
                413, "BAD_IMAGE", f"An image is larger than {services.settings.max_upload_mb} MB."
            )
        if not part_data:
            return _error(400, "BAD_IMAGE", "An upload is empty.")
        more.append(part_data)
    try:
        items = LAYER_ITEMS.validate_json(text_layer) if text_layer else None
    except ValidationError:
        return _error(400, "BAD_REQUEST", "The text layer could not be read.")
    if items and len(items) > MAX_ITEMS:
        return _error(400, "BAD_REQUEST", "The text layer has too much text.")
    if start_fen:
        problems = fen_problems(start_fen)
        if problems:
            return _error(400, "BOARD_INVALID", " ".join(problems))
    if reread_of and not start_fen:
        return _error(400, "BAD_REQUEST", "Reading a page again needs its position.")
    try:
        readers = services.readers_for(
            _client_key(request, user, services.settings.trust_proxy_headers), user, reread_of
        )
    except PipelineError as e:
        return _error(503, e.code, e.message)
    book_style = STYLES[style]

    async def runner(payload: bytes, progress: Any) -> Any:
        source = LessonSource(
            payload,
            start_fen=start_fen,
            # The PDF's own text gave the first reading: the page itself is read this time.
            text_layer=None if reread_of else items,
            continuations=more,
            again=bool(reread_of),
        )
        return await analyze(source, readers, book_style, progress)

    job = services.jobs.submit(data, runner, owner=user.id)
    return JobCreated(job_id=job.id)


# Page text sent back to be read again: that of a lesson with 20 parts, with room for the user's
# fixes.
MAX_REREAD_CHARS = 100_000
MAX_REREAD_PARAGRAPHS = 1000


class RereadRequest(Camel):
    start_fen: str
    paragraphs: list[list[TextRun]] = Field(max_length=MAX_REREAD_PARAGRAPHS)


class RereadView(Camel):
    lesson: Lesson


@router.post("/reread", response_model=RereadView)
async def reread(
    request: Request,
    services: Annotated[Services, Depends(get_services)],
    user: CurrentUser,
    body: RereadRequest,
) -> RereadView | JSONResponse:
    """Build the lesson again from page text the user fixed in the move review: no image and
    no reader, only the notation parser, so every move is checked again."""
    if sum(len(r.text) for p in body.paragraphs for r in p) > MAX_REREAD_CHARS:
        return _error(413, "BAD_REQUEST", "The text is too long.")
    problems = fen_problems(body.start_fen)
    if problems:
        return _error(400, "BOARD_INVALID", " ".join(problems))
    client = _client_key(request, user, services.settings.trust_proxy_headers)
    if not services.reread_limiter.allow(client):
        return _error(429, "RATE_LIMITED", "Too many changes at once. Try again in a minute.")
    # The user may type figurines or "0-0": cleaned up as a reader's text would be.
    runs = [[Run(normalize_text(r.text), r.bold) for r in p if r.text] for p in body.paragraphs]
    doc = STYLES["figurine-wb"].normalize(NormalizedText(paragraphs=[p for p in runs if p]))
    try:
        lesson = await asyncio.to_thread(build_lesson, body.start_fen, doc)
        # The side to move is the user's here: a better fit is only suggested.
        await asyncio.to_thread(add_turn_check, lesson, doc)
    except PipelineError as e:
        return _error(422, e.code, e.message)
    return RereadView(lesson=lesson)


@router.get("/jobs/{job_id}", response_model=JobView, response_model_exclude_none=True)
async def get_job(
    job_id: str,
    services: Annotated[Services, Depends(get_services)],
    user: CurrentUser,
    step: str | None = None,
) -> JobView:
    """The job's state. The answer waits until there is news (at most HOLD_S seconds): on Cloud
    Run the open request is what keeps the job running. `step` is the step the client already
    shows. A client that sends none (the app from before Dec 29, 2026) works too."""
    job = services.jobs.get(job_id)
    # Another account's job looks the same as a missing one.
    if job is None or job.owner != user.id:
        raise HTTPException(404, "Job not found or expired.")
    await services.jobs.wait_for_change(job, step)
    view = JobView(status=job.status, step=job.step, partial=job.partial)
    if job.analysis:
        view.lesson, view.pgn = job.analysis.lesson, job.analysis.pgn
    if job.error:
        view.error = JobError(**job.error)
    return view


@router.post("/regions", response_model=RegionsView)
async def regions(
    request: Request,
    services: Annotated[Services, Depends(get_services)],
    user: CurrentUser,
    image: Annotated[UploadFile, File()],
    style: Annotated[str, Form()] = "figurine-wb",
    text: Annotated[str | None, Form()] = None,
) -> RegionsView | JSONResponse:
    """Find the lessons on one book page (PRD §24.3). The page image stays in memory."""
    data = await _read_upload(request, services, image, style, user, services.regions_limiter)
    if isinstance(data, JSONResponse):
        return data
    try:
        page_text = PAGE_TEXT.validate_json(text) if text else []
    except ValidationError:
        return _error(400, "BAD_REQUEST", "The page text could not be read.")
    if len(page_text) > MAX_ITEMS:
        return _error(400, "BAD_REQUEST", "The page has too much text.")
    try:
        img = await asyncio.to_thread(load_image, data)
    except PipelineError as e:
        return _error(422, e.code, e.message)
    w, h = img.size

    def px(t: PageText) -> TextItem:
        box = (int(t.x0 * w), int(t.y0 * h), int(t.x1 * w), int(t.y1 * h))
        return TextItem(t.text, box, t.size * h, t.bold)

    found = await asyncio.to_thread(
        STYLES[style].detect_regions, img, [px(t) for t in page_text] or None
    )

    def frac(b: Box) -> Fractions:
        return (round(b[0] / w, 4), round(b[1] / h, 4), round(b[2] / w, 4), round(b[3] / h, 4))

    return RegionsView(
        regions=[
            RegionView(
                id=r.id,
                boxes=[frac(b) for b in r.boxes],
                board_box=frac(r.board_box) if r.board_box else None,
                kind=r.kind,
                score=r.score,
                continues=r.continues,
                title=frac(r.title) if r.title else None,
            )
            for r in found.regions
        ],
        columns=[(round(a / w, 4), round(b / w, 4)) for a, b in found.columns],
        lead=frac(found.lead) if found.lead else None,
        lead_parts=[frac(b) for b in found.lead_parts],
        lead_continues=found.lead_continues,
        game_lead=TextRunView(parts=[frac(b) for b in game.parts], continues=game.continues)
        if (game := found.game_lead)
        else None,
        rest=[TextRunView(parts=[frac(b) for b in p], continues=c) for p, c in found.rest],
    )


COACH_LIMIT_MESSAGE = "You've used today's coach explanations. They reset at midnight UTC."
COACH_NO_ACCESS_MESSAGE = "Start your free week or subscribe to use the coach."


@router.get("/coach", response_model=CoachStatus)
def coach_status(
    services: Annotated[Services, Depends(get_services)], user: CurrentUser
) -> CoachStatus:
    """Whether the AI coach is on (docs/ai-coach.md)."""
    return CoachStatus(enabled=services.coach() is not None)


@router.post("/coach", response_model=CoachReply)
async def coach(
    request: Request,
    services: Annotated[Services, Depends(get_services)],
    user: CurrentUser,
) -> CoachReply | JSONResponse:
    """Explain a move or position the app picked (no free text from the user), from the
    facts the app computed; every move in the answer is checked (docs/ai-coach.md)."""
    model = services.coach()
    if model is None:
        return _error(503, "COACH_OFF", "The coach isn't available on this server.")
    body = await request.body()
    if len(body) > MAX_COACH_BYTES:
        return _error(413, "BAD_REQUEST", "The request is too long.")
    try:
        req = CoachRequest.model_validate_json(body)
        facts = check_request(req)
    except (ValidationError, FactsError) as e:
        message = str(e) if isinstance(e, FactsError) else "The request could not be read."
        return _error(400, "BAD_REQUEST", message)
    client = _client_key(request, user, services.settings.trust_proxy_headers)
    if not services.coach_limiter.allow(client):
        return _error(429, "COACH_BUSY", "One at a time, please. Try again in a minute.")
    try:
        remaining = await services.coach_budget_for(client, user).take()
    except CoachBudgetError as e:
        return _error(503, "PROVIDER_ERROR", str(e))
    if remaining == NO_ACCESS:
        return _error(403, "NO_ACCESS", COACH_NO_ACCESS_MESSAGE)
    if remaining == SIGNED_OUT:
        return _error(401, "AUTH_REQUIRED", "Sign in to use the coach.")
    if remaining is not None and remaining < 0:
        return _error(429, "COACH_LIMIT", COACH_LIMIT_MESSAGE)
    try:
        reply = await answer(req, facts, model)
    except CoachProviderError as e:
        return _error(503, "PROVIDER_ERROR", str(e))
    reply.remaining = remaining
    return reply


class BillingCancelled(BaseModel):
    """When access ends after the cancel (the end of the paid period or the free week)."""

    ends_at: str | None


class BillingKept(BaseModel):
    """When the next payment is taken, after a cancel is taken back."""

    renews_at: str | None


class BillingPortal(BaseModel):
    url: str


def _billing(services: Services) -> Billing:
    return Billing(services.settings, services.billing_transport)


@router.post("/billing/cancel", response_model=BillingCancelled)
async def billing_cancel(
    services: Annotated[Services, Depends(get_services)], user: CurrentUser
) -> BillingCancelled | JSONResponse:
    """Cancels the account's subscription at the end of the paid period (docs/billing.md).
    The webhook then updates the account's row."""
    try:
        ends = await _billing(services).cancel(user.token)
    except BillingError as e:
        return _error(e.status, e.code, e.message)
    return BillingCancelled(ends_at=ends)


@router.post("/billing/keep", response_model=BillingKept)
async def billing_keep(
    services: Annotated[Services, Depends(get_services)], user: CurrentUser
) -> BillingKept | JSONResponse:
    """Takes back a cancel before the period (or the free week) ends (docs/billing.md)."""
    try:
        renews = await _billing(services).keep(user.token)
    except BillingError as e:
        return _error(e.status, e.code, e.message)
    return BillingKept(renews_at=renews)


@router.post("/billing/repeat-trial/cancel", response_model=BillingCancelled)
async def billing_cancel_repeat_trial(
    services: Annotated[Services, Depends(get_services)], user: CurrentUser
) -> BillingCancelled | JSONResponse:
    """Ends the account's second free week at once, before anything is charged."""
    try:
        await _billing(services).cancel_repeat_trials(user.token)
    except BillingError as e:
        return _error(e.status, e.code, e.message)
    return BillingCancelled(ends_at=None)


@router.post("/billing/portal", response_model=BillingPortal)
async def billing_portal(
    services: Annotated[Services, Depends(get_services)], user: CurrentUser
) -> BillingPortal | JSONResponse:
    """A signed-in link to Paddle's customer portal for the account's subscription."""
    try:
        url = await _billing(services).portal_url(user.token)
    except BillingError as e:
        return _error(e.status, e.code, e.message)
    return BillingPortal(url=url)
