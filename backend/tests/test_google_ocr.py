# SPDX-License-Identifier: GPL-3.0-or-later
"""Google Cloud OCR reader: markdown from Document AI and Vision answers, and the calls."""

import asyncio
import json
from typing import Any

import httpx
import pytest
from PIL import Image

from app.pipeline.errors import PipelineError
from app.providers.google_ocr import GoogleOcrReader, docai_markdown, vision_markdown
from app.providers.text_readers import DailyCap
from app.text.normalized import parse_markdown


def _token(text: str, start: int, bold: bool = False) -> dict[str, Any]:
    return {
        "layout": {
            "textAnchor": {"textSegments": [{"startIndex": start, "endIndex": start + len(text)}]}
        },
        "styleInfo": {"bold": bold, "fontWeight": 700 if bold else 400},
    }


def _docai_document() -> dict[str, Any]:
    # Two paragraphs: a bold main line broken over two lines, then plain commentary.
    words = [
        ("12 ", True),
        ("Nxf7!\n", True),
        ("Kxf7 ", True),
        ("The ", False),
        ("knight ", False),
        ("sac.\n", False),
    ]
    text, tokens, pos = "", [], 0
    for w, bold in words:
        tokens.append(_token(w, pos, bold))
        text += w
        pos += len(w)
    cut = text.index("The")
    para1 = {"layout": {"textAnchor": {"textSegments": [{"startIndex": 0, "endIndex": cut}]}}}
    para2 = {"layout": {"textAnchor": {"textSegments": [{"startIndex": cut, "endIndex": pos}]}}}
    return {"text": text, "pages": [{"tokens": tokens, "paragraphs": [para1, para2]}]}


def test_docai_markdown_bolds_runs_and_splits_paragraphs() -> None:
    doc = _docai_document()
    md = docai_markdown(doc)
    assert md == "**12 Nxf7! Kxf7**\n\nThe knight sac."
    assert parse_markdown(md)  # the markdown parser takes it


def test_docai_marks_a_dropped_figurine_from_its_gap() -> None:
    # "12 ♘d4 e5 13 ♖e1": the icons are gone, their gaps are left. Letters are 0.01 wide.
    words = [("12", 0.10), ("d4", 0.15), ("e5", 0.175), ("13", 0.20), ("Wxe1", 0.225)]
    text, tokens, pos = "", [], 0
    for w, x in words:
        tok = _token(w, pos)
        verts = [{"x": x, "y": 0.5}, {"x": x + 0.01 * len(w), "y": 0.5}]
        verts += [{"x": x + 0.01 * len(w), "y": 0.51}, {"x": x, "y": 0.51}]
        tok["layout"]["boundingPoly"] = {"normalizedVertices": verts}
        tokens.append(tok)
        text += w + " "
        pos += len(w) + 1
    para = {"layout": {"textAnchor": {"textSegments": [{"startIndex": 0, "endIndex": pos}]}}}
    doc = {"text": text, "pages": [{"tokens": tokens, "paragraphs": [para]}]}
    assert docai_markdown(doc) == "12 Xd4 e5 13 Xxe1"


def test_docai_markdown_without_tokens_keeps_the_text() -> None:
    doc = {
        "text": "1 e4 e5\n",
        "pages": [
            {"paragraphs": [{"layout": {"textAnchor": {"textSegments": [{"endIndex": 8}]}}}]}
        ],
    }
    assert docai_markdown(doc) == "1 e4 e5"


def _sym(t: str, brk: str | None = None) -> dict[str, Any]:
    s: dict[str, Any] = {"text": t}
    if brk:
        s["property"] = {"detectedBreak": {"type": brk}}
    return s


def test_vision_markdown_joins_symbols_with_breaks() -> None:
    ann = {
        "pages": [
            {
                "blocks": [
                    {
                        "paragraphs": [
                            {
                                "words": [
                                    {"symbols": [_sym("1"), _sym(".", "SPACE")]},
                                    {
                                        "symbols": [
                                            _sym("♘"),
                                            _sym("f"),
                                            _sym("3", "EOL_SURE_SPACE"),
                                        ]
                                    },
                                    {"symbols": [_sym("d"), _sym("5", "LINE_BREAK")]},
                                ]
                            },
                            {"words": [{"symbols": [_sym("Good", "LINE_BREAK")]}]},
                        ]
                    }
                ]
            }
        ]
    }
    assert vision_markdown(ann) == "1. ♘f3 d5\n\nGood"


def _line(*items: tuple[str, float]) -> dict[str, Any]:
    """One Vision paragraph on one line: (text, x) per symbol, each 10 px wide, 20 px high."""
    syms = [
        {
            "text": t,
            "boundingBox": {
                "vertices": [
                    {"x": x, "y": 0},
                    {"x": x + 10, "y": 0},
                    {"x": x + 10, "y": 20},
                    {"x": x, "y": 20},
                ]
            },
        }
        for t, x in items
    ]
    return {"pages": [{"blocks": [{"paragraphs": [{"words": [{"symbols": syms}]}]}]}]}


def test_vision_marks_a_dropped_figurine_from_its_gap() -> None:
    # Printed "2 ♔d4 ♔d8 3 e4": Vision glued it together and lost both kings, leaving a
    # gap of a letter or more where each icon was. "e4" after a normal space is a pawn move.
    ann = _line(
        ("2", 0), ("d", 25), ("4", 35), ("d", 60), ("8", 70), ("3", 84), ("e", 98), ("4", 108)
    )
    assert vision_markdown(ann) == "2 Xd4 Xd8 3 e4"


def test_vision_splits_glued_numbers_and_reads_stray_signs_as_pieces() -> None:
    ann = _line(
        ("c", 0),
        ("8", 10),
        ("9", 20),
        ("W", 34),
        ("d", 44),
        ("5", 54),
        ("&", 68),
        ("f", 78),
        ("3", 88),
    )
    assert vision_markdown(ann) == "c8 9 Xd5 Xf3"


def test_vision_marks_a_dropped_figurine_at_a_line_start() -> None:
    # "2" ends one line; "♔d4" opens the next, its icon lost: a gap from the margin.
    syms = []
    for t, x, y in (("2", 0, 0), ("d", 12, 30), ("4", 22, 30), ("e", 0, 60), ("5", 10, 60)):
        syms.append(
            {
                "text": t,
                "boundingBox": {
                    "vertices": [
                        {"x": x, "y": y},
                        {"x": x + 10, "y": y},
                        {"x": x + 10, "y": y + 20},
                        {"x": x, "y": y + 20},
                    ]
                },
            }
        )
    syms[0]["property"] = {"detectedBreak": {"type": "LINE_BREAK"}}
    syms[2]["property"] = {"detectedBreak": {"type": "LINE_BREAK"}}
    ann = {"pages": [{"blocks": [{"paragraphs": [{"words": [{"symbols": syms}]}]}]}]}
    assert vision_markdown(ann) == "2 Xd4 e5"


def test_vision_does_not_mark_words_after_a_wide_space() -> None:
    ann = _line(("o", 0), ("f", 10), ("a", 40), ("n", 50), ("d", 60))
    assert vision_markdown(ann) == "of and"


async def _tokens() -> tuple[str, str | None]:
    return "tok", "quota-proj"


def _api(
    answer: dict[str, Any], seen: list[httpx.Request], status: int = 200
) -> httpx.MockTransport:
    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status, json=answer)

    return httpx.MockTransport(handle)


IMG = Image.new("RGB", (40, 20), "white")


def test_docai_reader_calls_the_style_version_with_bold_on() -> None:
    seen: list[httpx.Request] = []
    reader = GoogleOcrReader(
        "docai",
        DailyCap(5),
        project="proj",
        location="eu",
        processor="abc",
        tokens=_tokens,
        transport=_api({"document": _docai_document()}, seen),
    )
    md = asyncio.run(reader.read_markdown(IMG))
    assert md.startswith("**12 Nxf7! Kxf7**")
    req = seen[0]
    assert req.url.host == "eu-documentai.googleapis.com"
    assert req.url.path.endswith(
        "/projects/proj/locations/eu/processors/abc/processorVersions/"
        "pretrained-ocr-v2.0-2023-06-02:process"
    )
    assert req.headers["authorization"] == "Bearer tok"
    assert req.headers["x-goog-user-project"] == "quota-proj"
    body = json.loads(req.content)
    assert body["processOptions"]["ocrConfig"]["premiumFeatures"]["computeStyleInfo"] is True
    assert body["processOptions"]["ocrConfig"]["enableSymbol"] is True
    assert body["rawDocument"]["mimeType"] == "image/png"


def test_vision_reader_uses_the_eu_endpoint() -> None:
    seen: list[httpx.Request] = []
    ann = {"pages": [{"blocks": [{"paragraphs": [{"words": [{"symbols": [_sym("e4")]}]}]}]}]}
    reader = GoogleOcrReader(
        "vision",
        DailyCap(5),
        tokens=_tokens,
        transport=_api({"responses": [{"fullTextAnnotation": ann}]}, seen),
    )
    assert asyncio.run(reader.read_markdown(IMG)) == "e4"
    assert seen[0].url.host == "eu-vision.googleapis.com"
    assert json.loads(seen[0].content)["requests"][0]["features"] == [
        {"type": "DOCUMENT_TEXT_DETECTION"}
    ]


def test_google_reader_failures() -> None:
    seen: list[httpx.Request] = []

    def vision(answer: dict[str, Any], status: int = 200, cap: int = 5) -> GoogleOcrReader:
        return GoogleOcrReader(
            "vision", DailyCap(cap), tokens=_tokens, transport=_api(answer, seen, status)
        )

    with pytest.raises(PipelineError) as e:
        asyncio.run(vision({"error": {"code": 403}}, status=403).read_markdown(IMG))
    assert e.value.code == "PROVIDER_ERROR"
    with pytest.raises(PipelineError) as e:
        asyncio.run(vision({"responses": [{"error": {"message": "bad image"}}]}).read_markdown(IMG))
    assert e.value.code == "PROVIDER_ERROR"
    with pytest.raises(PipelineError) as e:
        asyncio.run(vision({"responses": [{}]}).read_markdown(IMG))
    assert e.value.code == "TEXT_UNREADABLE"
    with pytest.raises(PipelineError) as e:
        asyncio.run(vision({}, cap=0).read_markdown(IMG))
    assert e.value.code == "RATE_LIMITED"
    with pytest.raises(PipelineError):
        GoogleOcrReader("docai", DailyCap(1), tokens=_tokens)  # no project or processor


def test_the_marker_prompt_is_not_sent() -> None:
    seen: list[httpx.Request] = []
    reader = GoogleOcrReader("vision", DailyCap(5), tokens=_tokens, transport=_api({}, seen))
    assert asyncio.run(reader.read_markdown(IMG, prompt="W or B?")) == ""
    assert seen == []


def test_build_readers_makes_the_google_reader(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.providers import text_readers
    from app.settings import Settings

    monkeypatch.setattr(text_readers, "_google_cap", None)
    settings = Settings(
        text_reader="google",
        google_ocr_mode="docai",
        google_ocr_project="p",
        google_ocr_processor="x",
        llm_fallback="none",
    )
    main, fallback = text_readers.build_readers(settings)
    assert isinstance(main, GoogleOcrReader) and main.mode == "docai"
    assert fallback is None
    assert "google_ocr" in text_readers.PAID_READERS
