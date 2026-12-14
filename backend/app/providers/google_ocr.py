# SPDX-License-Identifier: GPL-3.0-or-later
"""Google Cloud OCR as the text reader (TEXT_READER=google): Document AI's Enterprise
Document OCR, which marks bold words, or Cloud Vision's document text detection, which is
cheaper but has no bold. Both return plain OCR (no prompt), which this module turns into the
same markdown the other readers write: paragraphs separated by blank lines, bold runs in
`**`. Figurines come back as whatever glyph the OCR saw; the notation parser repairs them.

Prices (2026-12-14): Document AI OCR $1.50 + font-style add-on $6 per 1,000 pages;
Vision $1.50 per 1,000 images; both with 1,000 free a month.

Auth: Google's Application Default Credentials (the Cloud Run service account; on a laptop,
`gcloud auth application-default login`). Nothing is stored: online processing keeps no
copy of the page.
"""

from __future__ import annotations

import asyncio
import base64
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from PIL import Image

from app.pipeline.errors import PipelineError
from app.providers.prompts import TRANSCRIBE_PAGE

log = logging.getLogger(__name__)

SCOPE = "https://www.googleapis.com/auth/cloud-platform"
# The only Enterprise OCR version documented with font-style detection (bold).
STYLE_VERSION = "pretrained-ocr-v2.0-2023-06-02"

# (access token, quota project or None)
TokenSource = Callable[[], Awaitable[tuple[str, str | None]]]


class AdcTokens:
    """Access tokens from Application Default Credentials, refreshed a few minutes early."""

    def __init__(self) -> None:
        self._creds: Any = None
        self._lock = asyncio.Lock()

    async def __call__(self) -> tuple[str, str | None]:
        async with self._lock:
            if self._creds is None:
                import google.auth

                self._creds, _ = await asyncio.to_thread(google.auth.default, scopes=[SCOPE])
            creds = self._creds
            expiry = getattr(creds, "expiry", None)
            stale = not creds.token or (
                expiry is not None and expiry.timestamp() - time.time() < 300
            )
            if stale:
                import google.auth.transport.requests

                await asyncio.to_thread(creds.refresh, google.auth.transport.requests.Request())
            return str(creds.token), getattr(creds, "quota_project_id", None)


def _png_b64(image: Image.Image) -> str:
    import io

    buf = io.BytesIO()
    image.convert("RGB").save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


def _segments(anchor: dict[str, Any] | None) -> list[tuple[int, int]]:
    if not anchor:
        return []
    return [
        (int(s.get("startIndex", 0)), int(s.get("endIndex", 0)))
        for s in anchor.get("textSegments", [])
    ]


def _bold(token: dict[str, Any]) -> bool:
    style = token.get("styleInfo") or {}
    return bool(style.get("bold")) or int(style.get("fontWeight") or 0) >= 600


def docai_markdown(document: dict[str, Any]) -> str:
    """Markdown from a Document AI `Document`: one paragraph per OCR paragraph, line breaks
    inside a paragraph as spaces, and consecutive bold tokens wrapped in one `**` run."""
    text = str(document.get("text") or "")
    out: list[str] = []
    for page in document.get("pages", []):
        tokens = []
        for tok in page.get("tokens", []):
            segs = _segments(tok.get("layout", {}).get("textAnchor"))
            if segs:
                tokens.append((segs[0][0], segs[-1][1], _bold(tok)))
        tokens.sort()
        for para in page.get("paragraphs", []):
            for start, end in _segments(para.get("layout", {}).get("textAnchor")):
                out.append(_paragraph(text, start, end, tokens))
    return "\n\n".join(p for p in out if p)


def _paragraph(text: str, start: int, end: int, tokens: list[tuple[int, int, bool]]) -> str:
    words: list[tuple[str, bool]] = []
    for t0, t1, bold in tokens:
        if t1 <= start or t0 >= end:
            continue
        word = text[max(t0, start) : min(t1, end)].strip()
        if word:
            words.append((word, bold))
    if not words:  # no tokens: the paragraph's text as it is
        return " ".join(text[start:end].split())
    parts: list[str] = []
    run: list[str] = []
    run_bold = words[0][1]
    for word, bold in words:
        if bold != run_bold and run:
            parts.append(_wrap(run, run_bold))
            run = []
        run_bold = bold
        run.append(word)
    parts.append(_wrap(run, run_bold))
    return " ".join(parts)


def _wrap(words: list[str], bold: bool) -> str:
    s = " ".join(words)
    return f"**{s}**" if bold else s


_BREAK_SPACE = {"SPACE", "SURE_SPACE", "EOL_SURE_SPACE", "LINE_BREAK", "HYPHEN"}


def vision_markdown(annotation: dict[str, Any]) -> str:
    """Markdown from a Vision `fullTextAnnotation`: one paragraph per OCR paragraph. Vision
    reports no bold, so the main line is found from the move numbers (`main_line.py`)."""
    out: list[str] = []
    for page in annotation.get("pages", []):
        for block in page.get("blocks", []):
            for para in block.get("paragraphs", []):
                chars: list[str] = []
                for word in para.get("words", []):
                    for sym in word.get("symbols", []):
                        chars.append(str(sym.get("text", "")))
                        brk = (sym.get("property") or {}).get("detectedBreak") or {}
                        kind = brk.get("type")
                        if kind == "HYPHEN":
                            chars.append("-")
                        elif kind in _BREAK_SPACE:
                            chars.append(" ")
                line = " ".join("".join(chars).split())
                if line:
                    out.append(line)
    return "\n\n".join(out)


class GoogleOcrReader:
    """Document AI (`mode="docai"`) or Cloud Vision (`mode="vision"`) behind TextReader."""

    name = "google_ocr"

    def __init__(
        self,
        mode: str,
        cap: Any,
        project: str = "",
        location: str = "eu",
        processor: str = "",
        timeout_s: float = 60.0,
        tokens: TokenSource | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        if mode not in ("docai", "vision"):
            raise ValueError(f"unknown Google OCR mode {mode!r}")
        if mode == "docai" and not (project and processor):
            raise PipelineError(
                "PROVIDER_ERROR",
                "GOOGLE_OCR_MODE=docai needs GOOGLE_OCR_PROJECT and GOOGLE_OCR_PROCESSOR.",
            )
        self.mode = mode
        self.cap = cap
        self.project = project
        self.location = location
        self.processor = processor
        self.timeout_s = timeout_s
        self.tokens = tokens or AdcTokens()
        self.transport = transport

    def _request(self, b64: str) -> tuple[str, dict[str, Any]]:
        if self.mode == "docai":
            url = (
                f"https://{self.location}-documentai.googleapis.com/v1/projects/{self.project}"
                f"/locations/{self.location}/processors/{self.processor}"
                f"/processorVersions/{STYLE_VERSION}:process"
            )
            body = {
                "rawDocument": {"content": b64, "mimeType": "image/png"},
                "skipHumanReview": True,
                "processOptions": {"ocrConfig": {"premiumFeatures": {"computeStyleInfo": True}}},
            }
            return url, body
        host = "eu-vision.googleapis.com" if self.location == "eu" else "vision.googleapis.com"
        body = {
            "requests": [
                {
                    "image": {"content": b64},
                    "features": [{"type": "DOCUMENT_TEXT_DETECTION"}],
                }
            ]
        }
        return f"https://{host}/v1/images:annotate", body

    async def read_raw(self, image: Image.Image) -> dict[str, Any]:
        """The provider's JSON answer (the bench saves it, to tune the markdown offline)."""
        if not self.cap.take():
            from app.providers.text_readers import limit_reached

            raise limit_reached(
                self.name, "process", "The daily limit for AI reading has been reached."
            )
        url, body = self._request(await asyncio.to_thread(_png_b64, image))
        failed = "The Google text reader failed."
        try:
            token, quota_project = await self.tokens()
            headers = {"Authorization": f"Bearer {token}"}
            if quota_project:
                headers["x-goog-user-project"] = quota_project
            async with httpx.AsyncClient(
                timeout=self.timeout_s, transport=self.transport
            ) as client:
                r = await client.post(url, json=body, headers=headers)
                r.raise_for_status()
                data: dict[str, Any] = r.json()
        except httpx.HTTPStatusError as e:
            # 403: API not enabled or no permission; 429: quota.
            log.warning("Google OCR answered %s: %s", e.response.status_code, e.response.text[:300])
            raise PipelineError("PROVIDER_ERROR", failed) from e
        except Exception as e:  # network errors, credentials missing
            log.warning("Google OCR failed: %r", e)
            raise PipelineError("PROVIDER_ERROR", failed) from e
        if self.mode == "vision":
            answer = (data.get("responses") or [{}])[0]
            if "error" in answer:
                log.warning("Google Vision error: %s", answer["error"])
                raise PipelineError("PROVIDER_ERROR", failed)
        return data

    def markdown(self, data: dict[str, Any]) -> str:
        if self.mode == "docai":
            return docai_markdown(data.get("document") or {})
        answer = (data.get("responses") or [{}])[0]
        return vision_markdown(answer.get("fullTextAnnotation") or {})

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if prompt != TRANSCRIBE_PAGE:
            return ""  # OCR takes no prompt; the W/B marker is read from the glyph's shape
        md = self.markdown(await self.read_raw(image))
        if not md.strip():
            raise PipelineError("TEXT_UNREADABLE", "Google OCR returned no text.")
        return md
