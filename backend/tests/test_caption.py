# SPDX-License-Identifier: GPL-3.0-or-later
"""Captions that say whose move it is, and lessons from digital PDFs that have them.

The texts are ours; the positions and moves are from the games named in each test.
"""

import asyncio
import io
import re
from typing import cast

import chess.pgn
import pytest

from app.pipeline.board import BoardResult
from app.pipeline.errors import PipelineError
from app.pipeline.run import Analysis, LessonSource, Readers, analyze
from app.pipeline.synth import render_page
from app.providers.text_readers import TextReader
from app.styles import STYLES
from app.text.caption import caption_side, take_caption
from app.text.normalized import parse_markdown
from app.text.text_layer import LayerItem


@pytest.mark.parametrize(
    ("text", "side"),
    [
        ("Diagram 9 · Black to move", "b"),
        ("After 12...b6, White to move.", "w"),
        ("White, to play and win", "w"),
        ("Black to play and mate in two.", "b"),
        ("It is hard for White to move his rook.", None),
        ("Black to move would lose at once, as we saw", None),
        ("Game 12", None),
        ("x" * 300 + " White to move", None),
    ],
)
def test_the_side_a_caption_names(text: str, side: str | None) -> None:
    assert caption_side(text) == side


def test_the_caption_is_taken_off_the_text() -> None:
    doc = parse_markdown("After 12...b6, White to move.\n\nA quiet plan.\n\n**13.a4**")
    side, caption = take_caption(doc)
    assert side == "w"
    assert [(r.text, r.bold) for r in caption] == [("After 12...b6, White to move.", False)]
    assert doc.plain() == "A quiet plan.\n\n13.a4"


def test_a_text_that_has_started_is_no_caption() -> None:
    for md in ("**1.e4 e5** and it is White to move.", "A quiet plan.\n\n**13.a4**", ""):
        doc = parse_markdown(md)
        before = doc.plain()
        assert take_caption(doc) == (None, [])
        assert doc.plain() == before


IMMORTAL = "rnb1k1nr/p2p1ppp/3B4/1pbN1N1P/4P1P1/3P1Q2/PqP5/R4KR1"  # Anderssen-Kieseritzky 1851
MARSHALL = "r1b2rk1/p2nqppp/1pp1p3/8/2BP4/2Q1PN2/PP3PPP/2R2RK1"  # Marshall-Capablanca 1918


class _Board:
    def __init__(self, placement: str) -> None:
        self.placement = placement

    def read(self, _crop: object) -> BoardResult:
        return BoardResult(self.placement)


class _NoText:
    name = "none"

    async def read_markdown(self, *_a: object, **_k: object) -> str:
        raise PipelineError("TEXT_UNREADABLE", "not used")


def _layer(*lines: str) -> list[LayerItem]:
    """Lines as pdf.js gives them for a digital book: **bold** in runs, and every figurine a
    run of its own from a font that has no bold."""
    items: list[LayerItem] = []
    for row, line in enumerate(("a b c d e f g h", *lines)):
        x, bold = 0.0, False
        for piece in line.split("**"):
            for run in re.findall("[♔-♟]|[^♔-♟]+", piece):
                figurine = "♔" <= run <= "♟"
                x1 = x + 5 * len(run)
                font = "FreeSerif" if figurine else "Serif-Bold" if bold else "Serif-Regular"
                y = 12.0 * row
                items.append(
                    LayerItem(
                        text=run,
                        x0=x,
                        y0=y,
                        x1=x1,
                        y1=y + 10,
                        size=10,
                        bold=bold and not figurine,
                        font=font,
                    )
                )
                x = x1
            bold = not bold
    return items


def _read(placement: str, *lines: str, start: str | None = None) -> Analysis:
    page = render_page(f"{placement} w - - 0 1", marker=None, label=None)
    data = io.BytesIO()
    page.save(data, "PNG")
    readers = Readers(_Board(placement), cast(TextReader, _NoText()))
    source = LessonSource(data.getvalue(), start_fen=start, text_layer=_layer(*lines))
    return asyncio.run(analyze(source, readers, STYLES["figurine-wb"]))


def _main_line(a: Analysis) -> list[str]:
    game = chess.pgn.read_game(io.StringIO(a.pgn))
    assert game is not None
    return [n.san() for n in game.mainline()]


def test_a_lesson_with_a_caption_and_plain_figurines() -> None:
    a = _read(
        IMMORTAL,
        "Diagram 1 · Black to move",
        "Black takes a second rook.",
        "**18…♕xa1+ 19. ♔e2 ♗xg1 20. e5**",
        "The black queen is now far from her king.",
    )
    assert a.lesson.start_fen.split()[1] == "b"
    assert _main_line(a) == ["Qxa1+", "Ke2", "Bxg1", "e5"]
    assert not a.lesson.reading_notes


def test_moves_in_a_caption_were_played_before_the_diagram() -> None:
    a = _read(MARSHALL, "After 12…b6, White to move.", "The bishop goes to b7 next.")
    assert a.lesson.start_fen.split()[1] == "w"
    assert _main_line(a) == []
    assert [n.kind for n in a.lesson.reading_notes] == ["noMainLine"]


def test_a_side_the_user_and_the_caption_agree_on_is_kept() -> None:
    a = _read(
        MARSHALL,
        "White to move",
        "Black threatens 1…♗b7 to finish his development.",
        start=f"{MARSHALL} w - - 0 1",
    )
    assert a.lesson.start_fen.split()[1] == "w"
