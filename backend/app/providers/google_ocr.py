# SPDX-License-Identifier: GPL-3.0-or-later
"""Google Cloud OCR as the text reader (TEXT_READER=google): Document AI's Enterprise
Document OCR, which marks bold words, or Cloud Vision's document text detection, which is
cheaper but has no bold. Both return plain OCR (no prompt), which this module turns into the
same markdown the other readers write: paragraphs separated by blank lines, bold runs in
`**`. Neither reads figurines: the icons they drop are recognised from the page by
`text/figurines.py` and named by the rules of chess.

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
from app.text.figurines import Box, Char, Slots, compose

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


def docai_markdown(document: dict[str, Any], image: Image.Image | None = None) -> str:
    """Markdown from a Document AI `Document`: one paragraph per OCR paragraph, bold runs in
    `**`, and a placeholder for every piece icon the OCR dropped (`text/figurines.py`). The
    icons are cut from `image` (the page sent), or from the page image Document AI returns;
    without either, every dropped icon is X."""
    text = str(document.get("text") or "")
    pages = document.get("pages", [])
    if image is None and pages:
        image = _returned_image(pages[0])
    slots = Slots(image)
    out: list[str] = []
    for page in pages:
        size = _page_size(page, image)
        boxes: dict[int, Box] = {}
        for sym in page.get("symbols", []):
            segs = _segments(sym.get("layout", {}).get("textAnchor"))
            box = _px_box(sym.get("layout", {}).get("boundingPoly"), size)
            if segs and box:
                boxes[segs[0][0]] = box
        bold: dict[int, bool] = {}
        for tok in page.get("tokens", []):
            is_bold = _bold(tok)
            segs = _segments(tok.get("layout", {}).get("textAnchor"))
            box = _px_box(tok.get("layout", {}).get("boundingPoly"), size)
            for start, end in segs:
                for k in range(start, end):
                    bold[k] = is_bold
                if box and not page.get("symbols"):
                    # No character boxes (enableSymbol off): share the word's box out.
                    n = max(end - start, 1)
                    step = (box[2] - box[0]) / n
                    for k in range(start, end):
                        x = box[0] + step * (k - start)
                        boxes.setdefault(k, (x, box[1], x + step, box[3]))
        for para in page.get("paragraphs", []):
            for start, end in _segments(para.get("layout", {}).get("textAnchor")):
                chars = [Char(text[k], boxes.get(k), bold.get(k, False)) for k in range(start, end)]
                line = compose(chars, slots)
                if line:
                    out.append(line)
    return slots.finish("\n\n".join(out))


def _returned_image(page: dict[str, Any]) -> Image.Image | None:
    content = (page.get("image") or {}).get("content")
    if not content:
        return None
    import io

    try:
        return Image.open(io.BytesIO(base64.b64decode(content)))
    except Exception:  # an image we can't open: no crops, X as before
        return None


def _page_size(page: dict[str, Any], image: Image.Image | None) -> tuple[float, float]:
    if image is not None:
        return float(image.width), float(image.height)
    dim = page.get("dimension") or {}
    return float(dim.get("width") or 1), float(dim.get("height") or 1)


def _px_box(poly: dict[str, Any] | None, size: tuple[float, float]) -> Box | None:
    """A Document AI box in the image's pixels (from the normalized vertices if given)."""
    norm = (poly or {}).get("normalizedVertices") or []
    if norm:
        xs = [float(v.get("x", 0)) * size[0] for v in norm]
        ys = [float(v.get("y", 0)) * size[1] for v in norm]
    else:
        vs = (poly or {}).get("vertices") or []
        if not vs:
            return None
        xs = [float(v.get("x", 0)) for v in vs]
        ys = [float(v.get("y", 0)) for v in vs]
    return min(xs), min(ys), max(xs), max(ys)


_BREAK_SPACE = {"SPACE", "SURE_SPACE", "EOL_SURE_SPACE", "LINE_BREAK"}


def _box(item: dict[str, Any]) -> Box | None:
    vs = (item.get("boundingBox") or {}).get("vertices") or []
    if not vs:
        return None
    xs = [float(v.get("x", 0)) for v in vs]
    ys = [float(v.get("y", 0)) for v in vs]
    return min(xs), min(ys), max(xs), max(ys)


def vision_markdown(annotation: dict[str, Any], image: Image.Image | None = None) -> str:
    """Markdown from a Vision `fullTextAnnotation`: one paragraph per OCR paragraph, with a
    placeholder for every piece icon the OCR dropped, cut from `image` (the page sent; X
    without it). Vision reports no bold, so the main line is found from the move numbers
    (`main_line.py`)."""
    slots = Slots(image)
    out: list[str] = []
    for page in annotation.get("pages", []):
        for block in page.get("blocks", []):
            for para in block.get("paragraphs", []):
                chars: list[Char] = []
                for word in para.get("words", []):
                    for sym in word.get("symbols", []):
                        chars.append(Char(str(sym.get("text", "")), _box(sym)))
                        brk = ((sym.get("property") or {}).get("detectedBreak") or {}).get("type")
                        if brk == "HYPHEN":
                            chars.append(Char("-"))
                            chars.append(Char(" "))
                        elif brk in _BREAK_SPACE:
                            chars.append(Char(" "))
                line = compose(chars, slots)
                if line:
                    out.append(line)
    return slots.finish("\n\n".join(out))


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
                "processOptions": {
                    "ocrConfig": {
                        "enableSymbol": True,  # a box per character: icon gaps
                        "premiumFeatures": {"computeStyleInfo": True},
                    }
                },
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

    def markdown(self, data: dict[str, Any], image: Image.Image | None = None) -> str:
        if self.mode == "docai":
            return docai_markdown(data.get("document") or {}, image)
        answer = (data.get("responses") or [{}])[0]
        return vision_markdown(answer.get("fullTextAnnotation") or {}, image)

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if prompt != TRANSCRIBE_PAGE:
            return ""  # OCR takes no prompt; the W/B marker is read from the glyph's shape
        data = await self.read_raw(image)
        md = await asyncio.to_thread(self.markdown, data, image)
        if not md.strip():
            raise PipelineError("TEXT_UNREADABLE", "Google OCR returned no text.")
        return md
