# SPDX-License-Identifier: GPL-3.0-or-later
"""Lessons that go on over several photos (fixtures-private/lessons, not in the public repo).

Each lesson is a folder: `part-N.png` (the photos, in order: the diagram first), `part-N.md`
(each photo's text typed by hand: bold as printed, figurines kept), `lesson.pgn` (the tree it
must give, checked by hand) and `answer.json` (the start FEN, and the threats the book names
a turn early). Book pages are copyrighted, so the tests skip where the folder is missing.
"""

import io
import json
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

import chess
import chess.pgn
import pytest

from app.notation.tree import ParseResult, parse_notation
from app.styles import STYLES
from app.text.normalized import parse_markdown
from app.text.parts import join_parts

LESSONS = Path(__file__).parents[2] / "fixtures-private" / "lessons"
NAMES = sorted(p.name for p in LESSONS.glob("*") if (p / "answer.json").exists())
STYLE = STYLES["figurine-wb"]

cases = pytest.mark.parametrize("name", NAMES)
needs_fixtures = pytest.mark.skipif(not NAMES, reason="fixtures-private/lessons missing")


def parts(name: str) -> list[str]:
    folder = LESSONS / name
    return [p.read_text() for p in sorted(folder.glob("part-*.md"))]


def golden(name: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO((LESSONS / name / "lesson.pgn").read_text()))
    assert game is not None
    return game


def answer(name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((LESSONS / name / "answer.json").read_text())
    return data


def read(name: str, texts: list[str]) -> ParseResult:
    doc = STYLE.normalize(parse_markdown(join_parts(texts)))
    return parse_notation(answer(name)["fen"], doc, strict=False)


def movetext(game: chess.pgn.Game) -> str:
    """The moves, NAGs and comments as PGN (a comment before a run's first move, such as
    "and now White had a win by 19 Bxd7+", only survives as text)."""
    return game.accept(chess.pgn.StringExporter(headers=False)).strip()


@needs_fixtures
@cases
def test_parts_joined_give_the_book_tree(name: str) -> None:  # pragma: no cover
    result = read(name, parts(name))
    expected = golden(name)
    assert not result.notes
    assert movetext(result.game) == movetext(expected)
    for key in ("White", "Black", "Event", "Date"):
        assert result.game.headers[key] == expected.headers[key]
    threats = []
    for t in result.threats:
        assert isinstance(t.node, chess.pgn.ChildNode)
        before = t.node.parent.board()
        number = f"{before.fullmove_number}{'.' if before.turn else '...'}"
        piece = t.node.board().piece_at(t.move.from_square)
        assert piece is not None
        threats.append(
            {
                "after": f"{number} {before.san(t.node.move)}",
                "move": piece.symbol().upper() + t.move.uci(),
            }
        )
    assert threats == answer(name).get("threats", [])


# What readers did to this lesson (Gemini/LlamaParse on the user's photos): a piece letter
# set apart from its square by a space or a line break, and "×" for takes.
def _space_after_piece(md: str) -> str:
    return re.sub(r"([♔♕♖♗♘])(?=x?[a-h][1-8])", r"\1 ", md)


def _break_after_piece(md: str) -> str:
    return re.sub(r"([♔♕♖♗♘])(?=x?[a-h][1-8])", r"\1\n", md)


def _times_for_takes(md: str) -> str:
    return re.sub(r"(?<=[♔♕♖♗♘a-h])x(?=[a-h][1-8])", "×", md)


def _bold_split_at_piece(md: str) -> str:
    # "**12 ♘xf7!**" -> "**12 ♘**\n**xf7!**": the reader closed the bold at the line end.
    return re.sub(r"(\*\*[^*\n]*?[♔♕♖♗♘])(x?[a-h][1-8])", r"\1**\n**\2", md, count=1)


QUIRKS: dict[str, Callable[[str], str]] = {
    "space": _space_after_piece,
    "line-break": _break_after_piece,
    "times": _times_for_takes,
    "bold-split": _bold_split_at_piece,
    "all": lambda md: _times_for_takes(_break_after_piece(md)),
}


@needs_fixtures
@cases
@pytest.mark.parametrize("quirk", sorted(QUIRKS))
def test_reader_quirks_give_the_same_tree(name: str, quirk: str) -> None:  # pragma: no cover
    result = read(name, [QUIRKS[quirk](p) for p in parts(name)])
    assert not result.notes
    assert movetext(result.game) == movetext(golden(name))
