# SPDX-License-Identifier: GPL-3.0-or-later
"""Piece icons the OCR dropped, recognised from the page (app/text/figurines.py).

The page images here are drawn shapes, not book pages."""

from __future__ import annotations

import asyncio

import pytest
from PIL import Image, ImageDraw

from app.notation.tree import LOOKALIKES_ON, parse_notation
from app.pipeline.run import ReaderSource, _count_moves
from app.styles import STYLES
from app.text import figurines as F
from app.text.figurines import Char, Slots, cluster, compose, resolve_icons, tidy
from app.text.normalized import NormalizedText, parse_markdown

G0, G1, G2 = (chr(F.GROUP_BASE + i) for i in range(3))


def draw_icon(d: ImageDraw.ImageDraw, kind: str, x: int, y: int, s: int = 20) -> None:
    if kind == "disc":
        d.ellipse((x, y, x + s, y + s), fill=0)
    elif kind == "tower":
        d.rectangle((x + 3, y, x + s - 3, y + s), fill=0)
        d.rectangle((x, y + s - 4, x + s, y + s), fill=0)
    else:  # "spike"
        d.polygon([(x + s // 2, y), (x, y + s), (x + s, y + s)], fill=0)


def letters(d: ImageDraw.ImageDraw, text: str, x: int, y: int, cw: int = 12) -> list[Char]:
    """Characters as an OCR would report them: one box per character, drawn as a bar."""
    out = []
    for i, c in enumerate(text):
        box = (x + i * cw, y, x + i * cw + cw - 2, y + 20)
        if not c.isspace():
            d.rectangle((box[0] + 2, box[1] + 4, box[2] - 2, box[3]), fill=0)
        out.append(Char(c, None if c.isspace() else box))
    return out


def test_crops_of_the_same_icon_group_together() -> None:
    img = Image.new("L", (400, 60), 255)
    d = ImageDraw.Draw(img)
    kinds = ["disc", "tower", "disc", "spike", "tower", "disc", "spike"]
    for i, kind in enumerate(kinds):
        draw_icon(d, kind, 10 + i * 50, 20, 18 + i % 3)  # sizes vary a little
    slots = Slots(img)
    marks = [slots.take((5 + i * 50, 10, 45 + i * 50, 50), 12, 20) for i in range(len(kinds))]
    assert all(marks)
    groups = cluster(slots.features)
    assert groups[0] == groups[2] == groups[5]
    assert groups[1] == groups[4]
    assert groups[3] == groups[6]
    assert len(set(groups)) == 3


def test_a_gap_with_an_icon_gets_a_placeholder_and_an_empty_gap_does_not() -> None:
    img = Image.new("L", (400, 60), 255)
    d = ImageDraw.Draw(img)
    chars = letters(d, "2", 10, 20)
    draw_icon(d, "disc", 32, 20)  # the icon in the gap before "d4"
    chars += letters(d, "d4", 60, 20)
    chars += letters(d, "e5", 110, 20)  # a wide gap, but nothing in it
    out = compose(chars, Slots(img))
    assert out == f"2 {chr(F.SLOT_BASE)}d4 e5"


def test_without_an_image_every_gap_is_x() -> None:
    chars = [Char("2", (0, 0, 10, 20)), Char("d", (40, 0, 50, 20)), Char("4", (50, 0, 60, 20))]
    assert compose(chars, Slots(None)) == "2 Xd4"


def test_glued_moves_are_split_at_the_gap() -> None:
    img = Image.new("L", (400, 60), 255)
    d = ImageDraw.Draw(img)
    chars = letters(d, "d4", 10, 20)
    draw_icon(d, "disc", 40, 20)
    chars += letters(d, "d8", 66, 20)  # no space between them in the OCR's text
    slots = Slots(img)
    assert slots.finish(compose(chars, slots)) == f"d4 {G0}d8"


def test_bold_words_are_wrapped() -> None:
    chars = [Char(c, (i * 12.0, 0, i * 12 + 10.0, 20), bold=i < 2) for i, c in enumerate("1 e4 e5")]
    blank = Image.new("L", (200, 40), 255)  # wide gaps, but no icons in them
    assert compose(chars, Slots(blank)) == "**1** e4 e5"


@pytest.mark.parametrize(
    "line, want",
    [
        ("1g4 Xe7", "1 g4 Xe7"),
        ("10f6 gxf6", "10 f6 gxf6"),
        ("Xc89 Xg7", "Xc8 9 Xg7"),
        ("11 Exf6 He6", "11 Xxf6 Xe6"),
        ("1 be2? Ac6", "1 Xe2? Xc6"),
        ("20 el Xe5 21 Xgl", "20 e1 Xe5 21 Xg1"),
        ("He said hello in 1922", "He said hello in 1922"),
    ],
)
def test_tidy(line: str, want: str) -> None:
    assert tidy(line) == want


def _resolve(md: str, fen: str) -> NormalizedText:
    style = STYLES["figurine-wb"]

    def score(doc: NormalizedText) -> tuple[int, int]:
        token = LOOKALIKES_ON.set(False)
        try:
            parsed = parse_notation(fen, doc, strict=False)
        finally:
            LOOKALIKES_ON.reset(token)
        return -len(parsed.notes), _count_moves(parsed.game)

    return resolve_icons(md, lambda m: style.normalize(parse_markdown(m)), score)


def test_groups_are_named_by_the_moves_they_make() -> None:
    # White: king e1, rook a1. Only the king reaches d2 and d3; only the rook reaches a7.
    fen = "4k3/8/8/8/8/8/8/R3K3 w - - 0 1"
    doc = _resolve(f"**1 {G0}d2 Kd7 2 {G1}a7+ Kc6 3 {G0}d3**", fen)
    assert "1 Kd2 Kd7 2 Ra7+ Kc6 3 Kd3" in doc.plain()


def test_a_group_no_move_can_tell_keeps_x() -> None:
    # Both the king and the rook reach d1, and Black's reply is legal after either.
    fen = "4k3/8/8/8/8/8/8/R3K3 w - - 0 1"
    doc = _resolve(f"**1 {G2}d1 Kf7**", fen)
    assert "1 Xd1" in doc.plain()


def test_lookalike_repair_can_be_switched_off() -> None:
    fen = "4k3/8/8/8/8/8/8/R3K3 w - - 0 1"
    doc = parse_markdown("**1 Rd2 Kd7**")  # a king move printed as a rook's
    assert not parse_notation(fen, doc, strict=False).notes
    token = LOOKALIKES_ON.set(False)
    try:
        assert parse_notation(fen, doc, strict=False).notes
    finally:
        LOOKALIKES_ON.reset(token)


def test_the_reader_source_keeps_the_groups_for_naming() -> None:
    class Reader:
        name = "google_ocr"

        async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
            return f"**1 {G0}d2 Kd7**"

    doc = asyncio.run(ReaderSource(Reader()).read([Image.new("L", (10, 10), 255)]))
    assert doc.icon_markdown == f"**1 {G0}d2 Kd7**"
    assert "1 Xd2" in doc.plain()
