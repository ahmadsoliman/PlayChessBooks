# SPDX-License-Identifier: GPL-3.0-or-later
"""Text printed beside a diagram is read, and a picture with nothing to read is not sent to a
reader (pipeline/layout.py). All pages are drawn here, with our own text."""

import asyncio
import io

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont

from app.pipeline.errors import PipelineError
from app.pipeline.layout import split_page
from app.pipeline.run import LessonSource, Readers, analyze
from app.pipeline.synth import render_diagram
from app.styles import STYLES

FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 1"
SQUARE = 60
LINES = ["How does Black develop here?", "1...Nf6", "The knight attacks the pawn on e4."]


def _page(beside: str, below: bool = False, labels: bool = True) -> Image.Image:
    """A board, with a column of text on its `beside` side ("left", "right" or "")."""
    font, small = ImageFont.load_default(size=30), ImageFont.load_default(size=24)
    diagram = render_diagram(FEN, square=SQUARE)
    size = diagram.width
    page = Image.new("RGB", (size + 800 if beside else size + 160, size + 150), "white")
    d = ImageDraw.Draw(page)
    x, y = (700 if beside == "left" else 70), 70
    page.paste(diagram, (x, y))
    for k in range(8 if labels else 0):
        at = (k + 0.5) * SQUARE
        d.text((x + at, y + size + 32), "abcdefgh"[k], font=small, anchor="ms", fill="black")
        d.text((x - 14, y + at), str(8 - k), font=small, anchor="rm", fill="black")
    left = 40 if beside == "left" else x + size + 100
    if beside:
        # A heading higher than the board, as the column's own.
        d.text((left + 120, 25), "Diagram 1-1", font=font, fill="black")
        d.rectangle([left, 90, left + 500, 125], fill="black")
        d.text((left + 150, 90), "Smith - Jones", font=font, fill="white")
        for i, text in enumerate(LINES):
            d.text((left, 180 + 44 * i), text, font=font, fill="black")
    if below:
        d.text((40, y + size + 40), "1...Nf6 and Black is fine.", font=font, fill="black")
    return page


def _png(page: Image.Image) -> bytes:
    buf = io.BytesIO()
    page.save(buf, "PNG")
    return buf.getvalue()


@pytest.mark.parametrize("beside", ["left", "right"])
@pytest.mark.parametrize("labels", [True, False])
def test_the_text_beside_the_board_is_read_whole(beside: str, labels: bool) -> None:
    page = _page(beside, labels=labels)
    layout = split_page(page)
    assert layout.text is not None
    got = np.asarray(layout.text.convert("L")).astype(np.int16)
    want = np.asarray(page.convert("L")).astype(np.int16)
    assert got.shape == want.shape
    x0, _y0, x1, _y1 = layout.board_box
    column = np.s_[:, : x0 - 40] if beside == "left" else np.s_[:, x1 + 40 :]
    assert np.array_equal(got[column], want[column])  # every line, the heading too
    rest = got[:, x0 - 40 :] if beside == "left" else got[:, : x1 + 40]
    assert (rest < 128).sum() == 0  # no board, frame, letters or numbers


def test_a_label_and_side_marker_beside_the_board_are_not_text() -> None:
    page = _page("", below=True, labels=False)
    wide = Image.new("RGB", (page.width + 300, page.height), "white")
    wide.paste(page, (300, 0))
    d = ImageDraw.Draw(wide)
    d.text((280, 90), "25c", font=ImageFont.load_default(size=30), fill="black")
    d.text((280, 130), "B", font=ImageFont.load_default(size=30), fill="black")
    layout = split_page(wide)
    assert layout.text is not None
    assert layout.text.height == wide.height - layout.board_box[3]


class _Reader:
    name = "gemini"

    def __init__(self, text: str = "") -> None:
        self.text = text
        self.seen: list[tuple[int, int]] = []

    async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
        self.seen.append(image.size)
        if not self.text:
            raise PipelineError("TEXT_UNREADABLE", "No text.")
        return self.text


def test_a_lesson_from_text_beside_the_board() -> None:
    reader = _Reader("How does Black develop here?\n\n**1...Nf6**\n\nThe knight attacks the pawn.")
    page = _page("right")
    source = LessonSource(_png(page), start_fen=FEN)
    got = asyncio.run(analyze(source, Readers(board=None, text=reader), STYLES["figurine-wb"]))  # type: ignore[arg-type]
    assert reader.seen == [page.size]
    assert got.lesson.reading_notes == []
    assert "1... Nf6" in got.pgn


@pytest.mark.parametrize("labels", [True, False])
def test_a_board_alone_is_not_sent_to_a_reader(labels: bool) -> None:
    page = _page("", labels=labels)
    assert split_page(page).text is None
    reader = _Reader()
    source = LessonSource(_png(page), start_fen=FEN)
    got = asyncio.run(analyze(source, Readers(board=None, text=reader), STYLES["figurine-wb"]))  # type: ignore[arg-type]
    assert reader.seen == []
    (note,) = got.lesson.reading_notes
    assert note.message == "No text was found next to the diagram."


def test_a_line_right_under_the_board_is_still_read() -> None:
    layout = split_page(_page("", below=True, labels=False))
    assert layout.text is not None
