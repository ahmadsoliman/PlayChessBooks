# SPDX-License-Identifier: GPL-3.0-or-later
from PIL import Image, ImageDraw, ImageFont

from app.pipeline.layout import split_page
from app.pipeline.marker import read_marker_glyph, read_square_beside
from app.pipeline.synth import render_page

SAMPLE = "8/3k4/8/3b1P1K/7P/6P1/8/8"


def _crop(*lines: str, size: int = 40) -> Image.Image:
    img = Image.new("RGB", (160, 60 + 50 * len(lines)), "white")
    d = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=size)
    for i, line in enumerate(lines):
        d.text((120, 20 + 50 * i), line, font=font, anchor="ra", fill="black")
    return img


def test_reads_w_and_b_under_the_diagram_number() -> None:
    assert read_marker_glyph(_crop("25c", "B")) == "b"
    assert read_marker_glyph(_crop("39d", "W")) == "w"


def test_marker_from_a_rendered_page() -> None:
    for marker, side in (("W", "w"), ("B", "b")):
        layout = split_page(render_page(SAMPLE, marker=marker))
        assert layout.side_marker is not None
        assert read_marker_glyph(layout.side_marker) == side


def test_unclear_markers_are_left_to_the_text_reader() -> None:
    assert read_marker_glyph(Image.new("RGB", (80, 120), "white")) is None
    assert read_marker_glyph(_crop("25c")) is None
    assert read_marker_glyph(_crop("White to move", size=16)) is None


def test_the_numbers_beside_the_ranks_are_no_marker() -> None:
    """An "8" has two holes, like a B: every such diagram used to be Black's move."""
    assert read_marker_glyph(_crop("8", "7", "6")) is None
    assert read_marker_glyph(_crop("8", "7", "6", "5")) is None
    assert read_marker_glyph(_crop("25c", "B")) == "b"


def test_squares_beside_the_diagram() -> None:
    """Some books print a square: filled when Black is to move, an outline when White is."""
    board = (200, 20, 600, 420)
    for fill, side in (("black", "b"), ("white", "w")):
        for x in (150, 620):
            img = Image.new("RGB", (800, 600), "white")
            d = ImageDraw.Draw(img)
            d.rectangle(board, outline="black", width=2)
            d.rectangle((x, 380, x + 30, 410), fill=fill, outline="black", width=3)
            assert read_square_beside(img, board) == side
    for letter in ("O", "D", "Q", "0", "B", "W", "H"):
        img = Image.new("RGB", (800, 600), "white")
        font = ImageFont.load_default(size=40)
        ImageDraw.Draw(img).text((150, 380), letter, font=font, fill="black")
        assert read_square_beside(img, board) is None
