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
import re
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
    inside a paragraph as spaces, and consecutive bold tokens wrapped in one `**` run. Like
    Vision, Document AI drops figurines but leaves their gap, so a move-like word after a gap
    of most of a letter's width gets an unknown piece, X (see `_vision_paragraph`)."""
    text = str(document.get("text") or "")
    out: list[str] = []
    for page in document.get("pages", []):
        tokens: list[_Token] = []
        for tok in page.get("tokens", []):
            segs = _segments(tok.get("layout", {}).get("textAnchor"))
            if segs:
                box = _norm_box(tok.get("layout", {}).get("boundingPoly"))
                tokens.append((segs[0][0], segs[-1][1], _bold(tok), box))
        tokens.sort(key=lambda t: (t[0], t[1]))
        for para in page.get("paragraphs", []):
            for start, end in _segments(para.get("layout", {}).get("textAnchor")):
                out.append(_paragraph(text, start, end, tokens))
    return "\n\n".join(p for p in out if p)


_Box = tuple[float, float, float, float]
_Token = tuple[int, int, bool, "_Box | None"]


def _norm_box(poly: dict[str, Any] | None) -> _Box | None:
    vs = (poly or {}).get("normalizedVertices") or (poly or {}).get("vertices") or []
    if not vs:
        return None
    xs = [float(v.get("x", 0)) for v in vs]
    ys = [float(v.get("y", 0)) for v in vs]
    return min(xs), min(ys), max(xs), max(ys)


def _paragraph(text: str, start: int, end: int, tokens: list[_Token]) -> str:
    raw: list[tuple[str, bool, _Box | None]] = []
    for t0, t1, bold, box in tokens:
        if t1 <= start or t0 >= end:
            continue
        word = text[max(t0, start) : min(t1, end)].strip()
        if word:
            raw.append((word, bold, box))
    if not raw:  # no tokens: the paragraph's text as it is
        return " ".join(text[start:end].split())
    # A letter's width and height: the median over the paragraph's words.
    cws = sorted((b[2] - b[0]) / len(w) for w, _, b in raw if b and b[2] > b[0])
    hs = sorted(b[3] - b[1] for _, _, b in raw if b)
    cw = cws[len(cws) // 2] if cws else 0.0
    ch = hs[len(hs) // 2] if hs else 0.0
    left = min((b[0] for _, _, b in raw if b), default=0.0)
    words: list[tuple[str, bool]] = []
    prev: _Box | None = None
    for i, (word, bold, box) in enumerate(raw):
        word = _ICON_AS_SIGN.sub("X", word)
        if cw and box is not None and _MOVE_LIKE.match(word):
            if prev is not None and abs(prev[1] - box[1]) < 0.6 * ch:
                gap = box[0] - prev[2]
                # a normal space is about a third of a letter; an icon plus spaces is more
                limit = 1.2 * cw
            else:  # the first word of a line: the gap from the margin
                gap = box[0] - left
                limit = 0.75 * cw
            if i > 0 and gap > limit:
                word = "X" + word
        words.append((word, bold))
        prev = box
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
    return _GLUED_NUMBER.sub(r"\1 \2", " ".join(parts))


def _wrap(words: list[str], bold: bool) -> str:
    s = " ".join(words)
    return f"**{s}**" if bold else s


_BREAK_SPACE = {"SPACE", "SURE_SPACE", "EOL_SURE_SPACE", "LINE_BREAK", "HYPHEN"}
# A word that starts like a piece move with its icon missing: "d4", "xd4", "d4+".
_MOVE_LIKE = re.compile(r"x?[a-h][1-8](?![a-z]{2})")


def _box(item: dict[str, Any]) -> tuple[float, float, float, float] | None:
    vs = (item.get("boundingBox") or {}).get("vertices") or []
    if not vs:
        return None
    xs = [float(v.get("x", 0)) for v in vs]
    ys = [float(v.get("y", 0)) for v in vs]
    return min(xs), min(ys), max(xs), max(ys)


def _vision_paragraph(para: dict[str, Any]) -> str:
    """One paragraph's text. Vision drops figurines ("2 ♔d4" comes back as "2 d4" or glued to
    its neighbours as "d4d8"), but it leaves the gap where the icon was. A gap of most of a
    letter's width before a word that looks like a move gets an unknown piece, X, which the
    notation parser resolves to the piece that can legally make the move."""
    syms: list[tuple[str, str | None, tuple[float, float, float, float] | None]] = []
    for word in para.get("words", []):
        for sym in word.get("symbols", []):
            brk = ((sym.get("property") or {}).get("detectedBreak") or {}).get("type")
            syms.append((str(sym.get("text", "")), brk, _box(sym)))
    boxes = [b for t, _, b in syms if b and t.isalnum()]
    widths = sorted(b[2] - b[0] for b in boxes)
    heights = sorted(b[3] - b[1] for b in boxes)
    cw = widths[len(widths) // 2] if widths else 0.0
    ch = heights[len(heights) // 2] if heights else 0.0
    text = "".join(t for t, _, _ in syms)
    left = min((b[0] for _, _, b in syms if b), default=0.0)
    out: list[str] = []
    pos = 0
    prev: tuple[str, str | None, tuple[float, float, float, float] | None] | None = None
    for text_i, brk_i, box_i in syms:
        sep = ""
        gap = None
        if prev is not None:
            p_text, p_brk, p_box = prev
            if p_brk == "HYPHEN":
                sep = "-"
            elif p_brk in _BREAK_SPACE:
                sep = " "
            same_line = p_box and box_i and abs(p_box[1] - box_i[1]) < 0.6 * ch
            if same_line and cw:
                gap = box_i[0] - p_box[2]  # type: ignore[index]
                if not sep and gap > 0.35 * cw:
                    sep = " "  # glued words
        if gap is None and box_i and cw and prev is not None:
            gap = box_i[0] - left  # the first symbol of a line: the gap from the margin
        if gap is not None and gap > 0.75 * cw and _MOVE_LIKE.match(text, pos):
            sep += "X"
        out.append(sep + text_i)
        pos += len(text_i)
        prev = (text_i, brk_i, box_i)
    line = " ".join("".join(out).split())
    # A figurine read as a stray sign or letter: "Wd5" for "♕d5", "&f3" for "♔f3".
    line = _ICON_AS_SIGN.sub("X", line)
    # A move number glued to the move before it: "Xc89 Xg7" for "♔c8 9 ♖g7".
    return _GLUED_NUMBER.sub(r"\1 \2", line)


_GLUED_NUMBER = re.compile(r"(?<![\w])(X?x?[a-h][1-8])(\d{1,3})(?=\s+X?x?[a-hO])")
_ICON_AS_SIGN = re.compile(r"(?<![\w])[W&%@$](?=x?[a-h][1-8](?![a-z]{2}))")


def vision_markdown(annotation: dict[str, Any]) -> str:
    """Markdown from a Vision `fullTextAnnotation`: one paragraph per OCR paragraph. Vision
    reports no bold, so the main line is found from the move numbers (`main_line.py`)."""
    out: list[str] = []
    for page in annotation.get("pages", []):
        for block in page.get("blocks", []):
            for para in block.get("paragraphs", []):
                line = _vision_paragraph(para)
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
