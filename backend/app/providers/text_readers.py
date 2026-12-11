# SPDX-License-Identifier: GPL-3.0-or-later
"""Text readers (PRD §7.4): a local OCR vision model and Gemini, behind one interface."""

import asyncio
import base64
import io
import logging
import threading
import weakref
from datetime import UTC, datetime
from typing import Protocol

import httpx
from PIL import Image

from app.pipeline.errors import PipelineError
from app.providers.prompts import TRANSCRIBE_PAGE
from app.settings import Settings
from app.text.normalized import NormalizedText, parse_markdown

log = logging.getLogger(__name__)


class TextReader(Protocol):
    name: str

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str: ...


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


class CappedReader:
    """A text reader that one client may call at most `cap.limit` times a day."""

    def __init__(self, inner: TextReader, cap: DailyCapPerKey, key: str) -> None:
        self.inner = inner
        self.cap = cap
        self.key = key
        self.name = inner.name

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if not self.cap.take(self.key):
            raise PipelineError("RATE_LIMITED", "Your daily limit for AI reading has been reached.")
        return await self.inner.read_markdown(image, prompt)


class GeminiReader:
    """Gemini Flash-Lite via the google-genai SDK. Use a paid tier (PRD §13)."""

    name = "gemini"

    def __init__(self, api_key: str, model: str, cap: DailyCap) -> None:
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = model
        self.cap = cap

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        from google.genai import types

        if not self.cap.take():
            raise PipelineError("RATE_LIMITED", "The daily limit for AI reading has been reached.")
        try:
            parts: list[types.Part] = [
                types.Part.from_bytes(data=_png(image), mime_type="image/png"),
                types.Part.from_text(text=prompt),
            ]
            resp = await self.client.aio.models.generate_content(
                model=self.model,
                contents=types.Content(role="user", parts=parts),
                config=types.GenerateContentConfig(temperature=0),
            )
        except Exception as e:  # noqa: BLE001 - the SDK raises many error types
            raise PipelineError("PROVIDER_ERROR", "The Gemini text reader failed.") from e
        if not resp.text:
            raise PipelineError("TEXT_UNREADABLE", "Gemini returned no text.")
        return resp.text


_cap: DailyCap | None = None
_gemini: GeminiReader | None = None


def build_readers(settings: Settings) -> tuple[TextReader, TextReader | None]:
    """The main reader and the optional fallback, from configuration."""
    global _cap, _gemini
    _cap = _cap or DailyCap(settings.gemini_daily_cap)
    gemini: TextReader | None = None
    if settings.gemini_api_key:
        # One client for the process: it keeps its HTTP connections between pages.
        _gemini = _gemini or GeminiReader(
            settings.gemini_api_key.get_secret_value(), settings.gemini_model, _cap
        )
        gemini = _gemini
    local = LocalOcrReader(settings.ocr_url, settings.text_reader_model, settings.ocr_timeout_s)
    if settings.text_reader == "gemini":
        if not gemini:
            raise PipelineError("PROVIDER_ERROR", "TEXT_READER=gemini needs GEMINI_API_KEY.")
        return gemini, None
    fallback = gemini if settings.llm_fallback == "gemini" else None
    return local, fallback
