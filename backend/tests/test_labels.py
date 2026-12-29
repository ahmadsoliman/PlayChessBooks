# SPDX-License-Identifier: GPL-3.0-or-later
"""The letters and numbers printed around a diagram are taken off before its text is read, and
the text close to them stays (pipeline/labels.py). All pages are drawn here."""

import cv2
import numpy as np
import pytest
from numpy.typing import NDArray
from PIL import Image, ImageDraw, ImageFont

from app.pipeline.labels import Mark, label_row, without_labels
from app.pipeline.layout import find_board, split_page
from app.pipeline.synth import render_diagram

FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 1"
SQUARE = 60
TEXT = [
    "9 e4! and White has the centre and a",
    "good game, but 9 a4 b4 10 h3 is weaker.",
    "8 7 6 5 pawns on both sides g f h d c b a",
]


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    return ImageFont.load_default(size=size)


def _page(sides: str, gap: int = 8, near: int = 6) -> tuple[Image.Image, NDArray[np.uint8]]:
    """A page with three lines of text, a diagram and three more. `sides`: where it has labels
    (l, r, t, b), `gap` px off the board; the text is `near` px off them. Returns the page and
    the same page without the labels."""
    diagram = render_diagram(FEN, square=SQUARE)
    page = Image.new("L", (diagram.width + 240, diagram.height + 480), "white")
    d = ImageDraw.Draw(page)
    x, line, small = 120, 40, _font(24)
    room = gap + 24
    y = 60 + 3 * line + (room if "t" in sides else 0) + near
    for i, text in enumerate(TEXT):
        d.text((60, 60 + i * line), text, font=_font(32), fill="black")
    page.paste(diagram.convert("L"), (x, y))
    bottom = y + diagram.height
    under = bottom + (room if "b" in sides else 0) + near
    for i, text in enumerate(TEXT):
        d.text((60, under + i * line), text, font=_font(32), fill="black")
    plain = np.array(page)
    for k in range(8):
        across, down = x + 3 + (k + 0.5) * SQUARE, y + 3 + (k + 0.5) * SQUARE
        letter, number = "abcdefgh"[k], str(8 - k)
        if "b" in sides:
            d.text((across, bottom + gap + 18), letter, font=small, anchor="ms", fill="black")
        if "t" in sides:
            d.text((across, y - gap - 5), letter, font=small, anchor="ms", fill="black")
        if "l" in sides:
            d.text((x - gap, down), number, font=small, anchor="rm", fill="black")
        if "r" in sides:
            d.text((x + diagram.width + gap, down), number, font=small, anchor="lm", fill="black")
    return page.convert("RGB"), plain


def _clean(page: Image.Image) -> NDArray[np.int16]:
    quad = find_board(np.asarray(page.convert("L")))
    return np.asarray(without_labels(page, quad).convert("L")).astype(np.int16)


@pytest.mark.parametrize("sides", ["b", "l", "bl", "br", "tb", "tblr"])
@pytest.mark.parametrize("gap", [3, 8, 18])
def test_labels_go_and_the_text_stays(sides: str, gap: int) -> None:
    page, plain = _page(sides, gap)
    wrong = np.abs(_clean(page) - plain) > 100
    assert wrong.sum() < 12  # a few grey pixels at the frame


def test_a_board_without_labels_leaves_the_page_as_it_is() -> None:
    page, _plain = _page("")
    assert without_labels(page, find_board(np.asarray(page.convert("L")))) is page


def test_the_text_of_a_lesson_has_no_labels_and_the_board_is_the_same() -> None:
    page, plain = _page("tblr")
    got = split_page(page)
    want = split_page(Image.fromarray(plain).convert("RGB"))
    assert got.text is not None and want.text is not None
    text, wanted = (np.asarray(i.convert("L")).astype(np.int16) for i in (got.text, want.text))
    assert text.shape == wanted.shape
    assert (np.abs(text - wanted) > 100).sum() < 12
    assert np.array_equal(np.asarray(got.board), np.asarray(want.board))


def test_a_tilted_photo_with_a_shadow() -> None:
    page, plain = _page("bl", gap=10)
    h, w = plain.shape
    corners = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    held = np.array([[40, 30], [w - 20, 60], [w - 50, h - 40], [20, h - 20]], np.float32)
    m = cv2.getPerspectiveTransform(corners, held)
    shadow = np.linspace(1, 0.6, w)[None, :]

    def photo(a: NDArray[np.uint8]) -> NDArray[np.uint8]:
        seen = cv2.warpPerspective(a, m, (w, h), borderValue=255)
        return (cv2.GaussianBlur(seen, (3, 3), 0) * shadow).astype(np.uint8)

    clean = _clean(Image.fromarray(photo(np.asarray(page.convert("L")))).convert("RGB"))
    away = np.abs(clean - photo(plain).astype(np.int16)) > 60 * shadow
    assert away.sum() < 40


def _marks(places: list[tuple[float, float]], width: float = 0.25) -> list[Mark]:
    return [
        Mark(i + 1, a - width / 2, a + width / 2, d - 0.15, d + 0.15)
        for i, (a, d) in enumerate(places)
    ]


LABELS = [(k + 0.5, 0.4) for k in range(8)]


def test_a_row_of_labels() -> None:
    row = label_row(_marks(LABELS), sideways=False)
    assert row is not None
    assert (row.count, len(row.ids), row.places) == (8, 8, ())


def test_a_label_that_touches_something_is_taken_off_where_it_must_be() -> None:
    row = label_row(_marks([p for p in LABELS if p[0] != 3.5]), sideways=False)
    assert row is not None and row.count == 7
    ((a0, a1, d0, d1),) = row.places
    assert a0 < 3.4 < 3.6 < a1 and d0 < 0.3 < 0.5 < d1


def test_text_is_no_row_of_labels() -> None:
    line = [(0.3 * k + 0.1, 0.4) for k in range(26)]
    assert label_row(_marks(line), sideways=False) is None
    # Lines of text, one to a square, that end right beside the board.
    ends = [(k + 0.5, 0.4 + 0.3 * n) for k in range(8) for n in range(3)]
    assert label_row(_marks(ends, width=0.3), sideways=True) is None
    # A few moves under the diagram.
    assert label_row(_marks(LABELS[:4]), sideways=False) is None
