# SPDX-License-Identifier: GPL-3.0-or-later
"""Text readers (PRD §7.4): a local OCR vision model, Gemini, LlamaParse and Google Cloud OCR
(google_ocr.py), behind one interface."""

import asyncio
import base64
import io
import json
import logging
import threading
import time
import weakref
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Protocol

import httpx
from PIL import Image
from pydantic import BaseModel, ValidationError

from app.pipeline.errors import PipelineError
from app.providers.budget import PaidBudget
from app.providers.prompts import READ_PAGE, TRANSCRIBE_PAGE
from app.settings import Settings
from app.text.normalized import NormalizedText, parse_markdown

if TYPE_CHECKING:
    from google.genai import types

log = logging.getLogger(__name__)


class TextReader(Protocol):
    name: str

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str: ...


class PageReadout(BaseModel):
    """A page as an AI reader answers it: the text, and what it understood of it. This is
    Gemini's response schema, so the order matters: the text first, then the claims about
    it. The claims are checked before use (see `NormalizedText.main_line`)."""

    markdown: str
    main_line: list[str] = []
    last_move_played: str | None = None


async def read_page(reader: TextReader, image: Image.Image) -> PageReadout:
    """The page with the reader's claims about it, from a reader that makes any."""
    read = getattr(reader, "read_page", None)
    if read is None:
        return PageReadout(markdown=await reader.read_markdown(image))
    readout: PageReadout = await read(image)
    return readout


async def read_text(reader: TextReader, image: Image.Image) -> NormalizedText:
    return parse_markdown(await reader.read_markdown(image))


def _png(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.convert("RGB").save(buf, "PNG")
    return buf.getvalue()


# One local OCR request at a time per event loop. The server reads one image at a time
# anyway, so a second request only waits there, and its timeout runs out while it waits.
# Waiting here instead starts the timeout when the server can begin on it.
_ocr_locks: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = (
    weakref.WeakKeyDictionary()
)


def _ocr_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _ocr_locks.get(loop)
    if lock is None:
        lock = _ocr_locks[loop] = asyncio.Lock()
    return lock


class LocalOcrReader:
    """Any OpenAI-compatible vision endpoint, e.g. llama.cpp's llama-server with an OCR model."""

    name = "local_ocr"

    def __init__(
        self,
        base_url: str,
        model: str,
        timeout_s: float = 50.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout_s = timeout_s
        self.transport = transport

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        b64 = base64.b64encode(_png(image)).decode()
        body = {
            "model": self.model,
            "temperature": 0,
            # A page is well under 1,500 tokens. The cap stops a reader that loops on a
            # line from running for minutes and slowing every other request.
            "max_tokens": 2048,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                        {"type": "text", "text": prompt},
                    ],
                }
            ],
        }
        try:
            async with (
                _ocr_lock(),
                httpx.AsyncClient(timeout=self.timeout_s, transport=self.transport) as client,
            ):
                r = await client.post(f"{self.base_url}/v1/chat/completions", json=body)
                r.raise_for_status()
                return str(r.json()["choices"][0]["message"]["content"])
        except httpx.ConnectError as e:
            log.error(
                "Local text reader unreachable at %s (start it with `docker compose up ocr` "
                "or set OCR_URL)",
                self.base_url,
            )
            raise PipelineError("PROVIDER_ERROR", "The local text reader is not reachable.") from e
        except (httpx.HTTPError, KeyError, IndexError) as e:
            log.warning("Local text reader at %s failed: %r", self.base_url, e)
            raise PipelineError("PROVIDER_ERROR", "The local text reader failed.") from e


class DailyCap:
    """A global daily limit on paid API calls (task M4-08). In-memory: one per process."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.day = ""
        self.count = 0
        self.lock = threading.Lock()

    def take(self) -> bool:
        with self.lock:
            today = datetime.now(UTC).date().isoformat()
            if today != self.day:
                self.day, self.count = today, 0
            if self.count >= self.limit:
                return False
            self.count += 1
            return True


class DailyCapPerKey:
    """A daily limit per client (IP address), so one heavy user can't use up the instance's
    whole Gemini budget (DailyCap). In memory; counts start again each UTC day."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.day = ""
        self.counts: dict[str, int] = {}
        self.lock = threading.Lock()

    def take(self, key: str) -> bool:
        with self.lock:
            today = datetime.now(UTC).date().isoformat()
            if today != self.day:
                self.day, self.counts = today, {}
            if self.counts.get(key, 0) >= self.limit:
                return False
            self.counts[key] = self.counts.get(key, 0) + 1
            return True


def limit_reached(reader: str, scope: str, message: str) -> PipelineError:
    """Log a reached daily limit in a fixed form (a log-based alert matches
    "DAILY_LIMIT_REACHED", deploy/monitoring.sh) and make the error the user sees."""
    log.warning("DAILY_LIMIT_REACHED reader=%s scope=%s", reader, scope)
    return PipelineError("RATE_LIMITED", message)


class CappedReader:
    """A paid text reader that counts each call against the caller's budget.

    `new_page` is False for a second reader that checks or redoes a page another paid reader
    has already counted: it uses up the daily and app-wide limits, not the account's pages for
    the month."""

    at_once = 4  # pages of one lesson that it may read at the same time (ReaderSource)

    def __init__(self, inner: TextReader, budget: PaidBudget, new_page: bool = True) -> None:
        self.inner = inner
        self.budget = budget
        self.new_page = new_page
        self.name = inner.name

    async def _take(self) -> None:
        if not await self.budget.take(self.name, new_page=self.new_page):
            raise limit_reached(
                self.name, "budget", "You've reached your limit for reading pages for now."
            )

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        await self._take()
        return await self.inner.read_markdown(image, prompt)

    async def read_page(self, image: Image.Image) -> PageReadout:
        await self._take()
        return await read_page(self.inner, image)


class GeminiReader:
    """Gemini Flash-Lite via the google-genai SDK. Use a paid tier (PRD §13)."""

    name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str,
        cap: DailyCap,
        thinking_level: str | None = "minimal",
        structured: bool = True,
    ) -> None:
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = model
        self.cap = cap
        # Copying text needs little reasoning, and thinking tokens are billed as output.
        self.thinking_level = thinking_level
        self.structured = structured  # ask for JSON with the main line (READ_PAGE)

    def _thinking(self) -> "types.ThinkingConfig | None":
        from google.genai import types

        if not self.thinking_level:
            return None
        if self.model.startswith("gemini-2"):
            # 2.x models take a token budget instead of a level; 0 turns thinking off.
            return (
                types.ThinkingConfig(thinking_budget=0)
                if self.thinking_level == "minimal"
                else None
            )
        return types.ThinkingConfig(thinking_level=types.ThinkingLevel(self.thinking_level.upper()))

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        return await self._ask(image, prompt)

    async def read_page(self, image: Image.Image) -> PageReadout:
        if not self.structured:
            return PageReadout(markdown=await self._ask(image, TRANSCRIBE_PAGE))
        answer = await self._ask(image, READ_PAGE, PageReadout)
        try:
            readout = PageReadout.model_validate_json(answer)
        except ValidationError:
            # Cut off or not JSON. The plain transcription is what matters: ask for that.
            log.warning("Gemini's page JSON could not be parsed (%d characters)", len(answer))
            return PageReadout(markdown=await self._ask(image, TRANSCRIBE_PAGE))
        if not readout.markdown.strip():
            raise PipelineError("TEXT_UNREADABLE", "Gemini returned no text.")
        return readout

    async def _ask(
        self, image: Image.Image, prompt: str, schema: type[BaseModel] | None = None
    ) -> str:
        from google.genai import types

        if not self.cap.take():
            raise limit_reached(
                self.name, "process", "The daily limit for AI reading has been reached."
            )
        try:
            parts: list[types.Part] = [
                types.Part.from_bytes(data=_png(image), mime_type="image/png"),
                types.Part.from_text(text=prompt),
            ]
            resp = await self.client.aio.models.generate_content(
                model=self.model,
                contents=types.Content(role="user", parts=parts),
                config=types.GenerateContentConfig(
                    temperature=0,
                    thinking_config=self._thinking(),
                    response_mime_type="application/json" if schema else None,
                    response_schema=schema,
                ),
            )
        except Exception as e:  # noqa: BLE001 - the SDK raises many error types
            log.warning("Gemini failed: %r", e)
            raise PipelineError("PROVIDER_ERROR", "The Gemini text reader failed.") from e
        usage = getattr(resp, "usage_metadata", None)
        if usage is not None:
            log.info(
                "Gemini tokens: %s in, %s out, %s thinking",
                usage.prompt_token_count,
                usage.candidates_token_count,
                usage.thoughts_token_count,
            )
        if not resp.text:
            raise PipelineError("TEXT_UNREADABLE", "Gemini returned no text.")
        return resp.text


class LlamaParseReader:
    """LlamaParse (LlamaIndex Cloud), API v2: upload the image with our prompt as the agentic
    tier's custom prompt, poll the job, then fetch its markdown.

    Docs: https://developers.llamaindex.ai/llamaparse/parse/guides/api-reference/
    """

    name = "llamaparse"

    def __init__(
        self,
        api_key: str,
        cap: DailyCap,
        base_url: str = "https://api.cloud.llamaindex.ai",
        tier: str = "agentic",
        version: str = "latest",
        timeout_s: float = 120.0,
        poll_s: float = 1.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.api_key = api_key
        self.cap = cap
        self.base_url = base_url.rstrip("/")
        self.tier = tier
        self.version = version
        self.timeout_s = timeout_s
        self.poll_s = poll_s
        self.transport = transport

    def _configuration(self, prompt: str) -> str:
        return json.dumps(
            {
                "tier": self.tier,
                "version": self.version,
                # Our transcription rules (bold moves, figurines as letters) for the agent.
                "agentic_options": {"custom_prompt": prompt},
            }
        )

    async def _wait(self, client: httpx.AsyncClient, job_id: str, deadline: float) -> None:
        """Poll the job until it is done, backing off from poll_s to 5 s between polls."""
        failed = "The LlamaParse text reader failed."
        delay = self.poll_s
        while True:
            r = await client.get(f"/api/v2/parse/{job_id}")
            r.raise_for_status()
            job = r.json().get("job", {})
            status = job.get("status")
            if status == "COMPLETED":
                return
            if status in ("FAILED", "CANCELLED"):
                log.warning("LlamaParse job %s %s: %s", job_id, status, job.get("error_message"))
                raise PipelineError("PROVIDER_ERROR", failed)
            if time.monotonic() + delay > deadline:
                log.warning("LlamaParse job %s still %s at the timeout", job_id, status)
                raise PipelineError("PROVIDER_ERROR", "The LlamaParse text reader timed out.")
            await asyncio.sleep(delay)
            delay = min(delay * 1.5, 5.0)

    @staticmethod
    async def _delete(client: httpx.AsyncClient, job_id: str) -> None:
        """Delete the job and its results from LlamaCloud once read: book pages are
        copyrighted and the user's, so nothing is kept there. Best effort: a job that is
        still running can't be deleted (it then expires on LlamaParse's side)."""
        try:
            r = await client.delete(f"/api/v2/parse/{job_id}")
            if r.status_code >= 400:
                log.warning("could not delete LlamaParse job %s: %s", job_id, r.status_code)
        except httpx.HTTPError as e:
            log.warning("could not delete LlamaParse job %s: %r", job_id, e)

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if not self.cap.take():
            raise limit_reached(
                self.name, "process", "The daily limit for AI reading has been reached."
            )
        headers = {"Authorization": f"Bearer {self.api_key}", "Accept": "application/json"}
        deadline = time.monotonic() + self.timeout_s
        try:
            async with httpx.AsyncClient(
                base_url=self.base_url, headers=headers, timeout=30, transport=self.transport
            ) as client:
                r = await client.post(
                    "/api/v2/parse/upload",
                    files={"file": ("page.png", _png(image), "image/png")},
                    data={"configuration": self._configuration(prompt)},
                )
                r.raise_for_status()
                job_id = str(r.json()["id"])
                try:
                    await self._wait(client, job_id, deadline)
                    r = await client.get(f"/api/v2/parse/{job_id}", params={"expand": "markdown"})
                    r.raise_for_status()
                    md = _llamaparse_markdown(r.json())
                finally:
                    await self._delete(client, job_id)
        except httpx.HTTPStatusError as e:
            # 401/403: a wrong or revoked key; 402: out of credits; 429: too many requests.
            log.warning("LlamaParse answered %s: %s", e.response.status_code, e.response.text[:300])
            raise PipelineError("PROVIDER_ERROR", "The LlamaParse text reader failed.") from e
        except (httpx.HTTPError, KeyError, ValueError) as e:
            log.warning("LlamaParse failed: %r", e)
            raise PipelineError("PROVIDER_ERROR", "The LlamaParse text reader failed.") from e
        if not md.strip():
            raise PipelineError("TEXT_UNREADABLE", "LlamaParse returned no text.")
        return md


def _llamaparse_markdown(body: dict[str, object]) -> str:
    """The markdown of a finished job: `markdown.pages[].markdown`, or one string."""
    md = body.get("markdown")
    if isinstance(md, str):
        return md
    if isinstance(md, dict):
        pages = md.get("pages") or []
        parts = [
            str(p.get("markdown") or "")
            for p in pages
            if isinstance(p, dict) and p.get("success", True) is not False
        ]
        return "\n\n".join(x for x in parts if x)
    full = body.get("markdown_full")
    return full if isinstance(full, str) else ""


_cap: DailyCap | None = None
_gemini: GeminiReader | None = None
_llama_cap: DailyCap | None = None
_google_cap: DailyCap | None = None

# Readers that cost money per call: limited per client (GEMINI_DAILY_CAP_PER_IP).
PAID_READERS = frozenset({"gemini", "llamaparse", "google_ocr"})


def _llamaparse(settings: Settings) -> TextReader:
    global _llama_cap
    if not settings.llama_cloud_api_key:
        raise PipelineError("PROVIDER_ERROR", "LlamaParse needs LLAMA_CLOUD_API_KEY.")
    _llama_cap = _llama_cap or DailyCap(settings.llamaparse_daily_cap)
    return LlamaParseReader(
        settings.llama_cloud_api_key.get_secret_value(),
        _llama_cap,
        base_url=settings.llamaparse_base_url,
        tier=settings.llamaparse_tier,
        version=settings.llamaparse_version,
        timeout_s=settings.llamaparse_timeout_s,
    )


def build_readers(settings: Settings) -> tuple[TextReader, TextReader | None]:
    """The main reader and the optional fallback, from configuration."""
    global _cap, _gemini, _google_cap
    _cap = _cap or DailyCap(settings.gemini_daily_cap)
    gemini: TextReader | None = None
    if settings.gemini_api_key:
        # One client for the process: it keeps its HTTP connections between pages.
        _gemini = _gemini or GeminiReader(
            settings.gemini_api_key.get_secret_value(),
            settings.gemini_model,
            _cap,
            None if settings.gemini_thinking_level == "none" else settings.gemini_thinking_level,
            structured=settings.gemini_structured,
        )
        gemini = _gemini
    if settings.text_reader == "llamaparse":
        llama = _llamaparse(settings)
        return llama, gemini if settings.llm_fallback == "gemini" else None
    if settings.text_reader == "google":
        from app.providers.google_ocr import GoogleOcrReader

        _google_cap = _google_cap or DailyCap(settings.google_ocr_daily_cap)
        google = GoogleOcrReader(
            settings.google_ocr_mode,
            _google_cap,
            project=settings.google_ocr_project,
            location=settings.google_ocr_location,
            processor=settings.google_ocr_processor,
            timeout_s=settings.google_ocr_timeout_s,
        )
        return google, gemini if settings.llm_fallback == "gemini" else None
    local = LocalOcrReader(settings.ocr_url, settings.text_reader_model, settings.ocr_timeout_s)
    if settings.text_reader == "gemini":
        if not gemini:
            raise PipelineError("PROVIDER_ERROR", "TEXT_READER=gemini needs GEMINI_API_KEY.")
        # LLM_FALLBACK=llamaparse: LlamaParse reads a page only when Gemini fails on it (set
        # TEXT_CROSS_CHECK=false, or it reads every page too).
        return gemini, _llamaparse(settings) if settings.llm_fallback == "llamaparse" else None
    fallback = gemini if settings.llm_fallback == "gemini" else None
    return local, fallback
