# SPDX-License-Identifier: GPL-3.0-or-later
"""Lessons from digital books in modern notation, read with the PDF's own text
(fixtures-private/digital-pages, not in the public repo; the tests skip without it).

Each folder holds page pictures at the book viewer's detection size, each page's text as
pdf.js gives it (lib/pdf.ts, pageText) and an answers.json, checked by hand: per diagram the
position, the side to move its caption names, and the moves of the main line.
"""

import asyncio
import io
import json
from pathlib import Path
from typing import Any, cast

import chess.pgn
import pytest
from PIL import Image

from app.pipeline.board import BoardModelReader
from app.pipeline.errors import PipelineError
from app.pipeline.regions import TextItem, detect_regions
from app.pipeline.run import LessonSource, Readers, analyze, read_board
from app.providers.text_readers import TextReader
from app.styles import STYLES
from app.text.text_layer import LayerItem

ROOT = Path(__file__).parents[2]
MODEL = ROOT / "backend" / "models" / "chessimg2pos-board.onnx"
PAGES = [
    (folder.parent / name, answers)
    for folder in sorted((ROOT / "fixtures-private" / "digital-pages").glob("*/answers.json"))
    for name, answers in json.loads(folder.read_text())["pages"].items()
]
pytestmark = [
    pytest.mark.skipif(not PAGES, reason="fixtures-private/digital-pages missing"),
    pytest.mark.skipif(not MODEL.exists(), reason="board model not downloaded"),
]


class _NoReader:
    name = "none"

    async def read_markdown(self, *_a: object, **_k: object) -> str:
        raise PipelineError("TEXT_UNREADABLE", "the PDF's own text is enough")


def _lessons(page: Path) -> list[tuple[bytes, list[LayerItem]]]:
    """Each lesson of the page as the book viewer sends it: its picture and its text."""
    img = Image.open(page.with_suffix(".jpg")).convert("RGB")
    layer = json.loads(page.with_suffix(".json").read_text())
    w, h = img.size
    runs: list[dict[str, Any]] = layer["runs"]
    found = detect_regions(
        img,
        [
            TextItem(
                r["text"],
                (int(r["x0"] * w), int(r["y0"] * h), int(r["x1"] * w), int(r["y1"] * h)),
                r["size"] * h,
                r["bold"],
            )
            for r in runs
        ],
    )
    out = []
    # A lesson border without a diagram (a page of text, since PR 146) has no answer here.
    for region in (r for r in found.regions if r.board_box is not None):
        assert region.board_box is not None
        items = []
        for part, (x0, y0, x1, y1) in enumerate(region.boxes):
            for r in runs:
                cx, cy = (r["x0"] + r["x1"]) / 2 * w, (r["y0"] + r["y1"]) / 2 * h
                if not (x0 <= cx < x1 and y0 <= cy < y1):
                    continue
                if part == 0 and cy < region.board_box[3]:
                    continue
                items.append(
                    LayerItem(
                        text=r["text"],
                        x0=r["x0"] * layer["width"],
                        y0=r["y0"] * layer["height"],
                        x1=r["x1"] * layer["width"],
                        y1=r["y1"] * layer["height"],
                        size=r["size"] * layer["height"],
                        bold=r["bold"],
                        font=r["font"],
                        part=part,
                    )
                )
        data = io.BytesIO()
        img.crop(region.boxes[0]).save(data, "PNG")
        out.append((data.getvalue(), items))
    return out


@pytest.mark.parametrize(("page", "answers"), PAGES, ids=lambda v: getattr(v, "name", ""))
def test_lessons_of_a_page(page: Path, answers: list[dict[str, Any]]) -> None:
    readers = Readers(BoardModelReader(MODEL), cast(TextReader, _NoReader()))
    style = STYLES["figurine-wb"]
    lessons = _lessons(page)
    assert len(lessons) == len(answers)
    for (image, layer), want in zip(lessons, answers, strict=True):
        board = asyncio.run(read_board(image, readers, style))
        assert board.fen.split()[0] == want["placement"]
        assert not board.side_known  # no marker on these pages: only the caption says it
        if want["mainLine"] is None or not layer:
            continue
        got = asyncio.run(analyze(LessonSource(image, text_layer=layer), readers, style))
        assert got.lesson.start_fen.split()[1] == want["side"]
        game = chess.pgn.read_game(io.StringIO(got.pgn))
        assert game is not None
        assert [n.san() for n in game.mainline()] == want["mainLine"]
