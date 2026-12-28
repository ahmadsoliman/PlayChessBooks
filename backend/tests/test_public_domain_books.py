# SPDX-License-Identifier: GPL-3.0-or-later
"""Real pages from out-of-copyright books (tests/fixtures/public-domain, see its README).

What the app can't read yet is listed here as an expected failure. The failures are strict: a
fix that makes one of them work fails the test until its name is taken off the list, so the
lists stay true. The ranked fixes are in docs/benchmarks/public-domain-books.md.
"""

import io
import json
from pathlib import Path

import chess
import chess.pgn
import pytest
from PIL import Image

from app.models.lesson import Lesson
from app.notation.bold import score_bold, settle_main_line
from app.notation.merge import UNREADABLE, Score
from app.pipeline.board import BoardModelReader, fen_problems, full_fen
from app.pipeline.errors import PipelineError
from app.pipeline.image import to_gray
from app.pipeline.layout import find_boards, split_page
from app.pipeline.run import build_lesson
from app.settings import get_settings
from app.styles import STYLES
from app.text.normalized import NormalizedText, parse_markdown

BOOKS = Path(__file__).parent / "fixtures" / "public-domain"
DIAGRAMS: dict[str, str] = json.loads((BOOKS / "diagrams" / "answers.json").read_text())
LESSONS = sorted([*(BOOKS / "pages").glob("*.pgn"), *(BOOKS / "games").glob("*.pgn")])
MODEL = Path(get_settings().board_model_path)

# The diagram is there but the board finder misses it at this size.
BOARD_NOT_FOUND = {
    "salvioli-1885-pdf101.jpg",
    "salvioli-1885-pdf165.jpg",
}
# Found, but the board model gets at least one square wrong.
MISREAD = {
    "capablanca-1921-pdf084.jpg",  # a black queen on a dark square read as white
    "capablanca-1921-pdf168.jpg",  # the same
    "dufresne-zukertort-1873-pdf118.jpg",  # black-and-white scan: white pieces read as black
    "dufresne-zukertort-1873-pdf275.jpg",
    "dufresne-zukertort-1873-pdf342.jpg",
    "philidor-1803-pdf113.jpg",  # pieces printed as letters
    "philidor-1803-pdf134.jpg",
    "philidor-1803-pdf183.jpg",
    "salvioli-1885-pdf094-crop.jpg",  # old piece shapes
    "salvioli-1885-pdf108.jpg",
    "salvioli-1885-pdf137.jpg",
    "sphinx-1866-pdf068.jpg",  # bishops drawn as jesters
    "sphinx-1866-pdf325.jpg",
    "staunton-1848-pdf404.jpg",  # a white pawn read as black
    "vazquez-1874-pdf154.jpg",  # White's pieces printed upside down
}
# These books print their moves in a notation the parser doesn't know yet: German, Italian,
# Spanish and French. English descriptive notation ("P-K4") is read (notation/descriptive.py).
ENGLISH = ("capablanca-1921", "lasker-1910", "staunton-1848")
MOVES_NOT_READ = {p.stem for p in LESSONS if not p.stem.startswith(ENGLISH)}


def known_gaps(names: list[str], gaps: set[str], reason: str) -> list[object]:
    return [
        pytest.param(n, marks=pytest.mark.xfail(strict=True, reason=reason)) if n in gaps else n
        for n in names
    ]


def game(path: Path) -> chess.pgn.Game:
    found = chess.pgn.read_game(io.StringIO(path.read_text(encoding="utf-8")))
    assert found is not None and not found.errors
    return found


def main_line(lesson: Lesson) -> list[str]:
    """The lesson's main line in UCI."""
    board = chess.Board(lesson.start_fen)
    moves = []
    node = lesson.root
    while node.children:
        node = node.children[0]
        assert node.san is not None
        moves.append(board.push_san(node.san).uci())
    return moves


def read_text(fen: str, markdown: str) -> Lesson:
    """The page's text turned into a lesson, as `analyze` does after the text reader."""

    def score(doc: NormalizedText) -> Score:
        try:
            return score_bold(fen, doc)
        except PipelineError:
            return UNREADABLE

    style = STYLES["figurine-wb"]
    return build_lesson(fen, settle_main_line(parse_markdown(markdown), style.normalize, score))


def lesson_path(name: str) -> Path:
    return next(p for p in LESSONS if p.stem == name)


@pytest.mark.parametrize("name", sorted(DIAGRAMS))
def test_answer_is_a_legal_position(name: str) -> None:
    assert any(not fen_problems(full_fen(DIAGRAMS[name], side)) for side in "wb")


@pytest.mark.parametrize(
    "name", known_gaps(sorted(DIAGRAMS), BOARD_NOT_FOUND, "the board finder misses it")
)
def test_board_is_found(name: str) -> None:
    assert find_boards(to_gray(Image.open(BOOKS / "diagrams" / name).convert("RGB")))


@pytest.mark.skipif(not MODEL.exists(), reason="board model not downloaded")
@pytest.mark.parametrize(
    "name",
    known_gaps(sorted(set(DIAGRAMS) - BOARD_NOT_FOUND), MISREAD, "the board model misreads it"),
)
def test_board_is_read(name: str) -> None:
    board = split_page(Image.open(BOOKS / "diagrams" / name).convert("RGB")).board
    assert BoardModelReader(MODEL).read(board).placement == DIAGRAMS[name]


@pytest.mark.parametrize("name", [p.stem for p in LESSONS])
def test_moves_are_read_when_written_in_modern_notation(name: str) -> None:
    """The control: the same games in today's notation, so a gap below is the notation's."""
    want = game(lesson_path(name))
    modern = want.board().variation_san(list(want.mainline_moves()))
    lesson = read_text(want.board().fen(), f"**{modern}**")
    assert main_line(lesson) == [m.uci() for m in want.mainline_moves()]
    assert not lesson.reading_notes


@pytest.mark.parametrize(
    "name", known_gaps([p.stem for p in LESSONS], MOVES_NOT_READ, "old or foreign notation")
)
def test_moves_are_read_as_printed(name: str) -> None:
    path = lesson_path(name)
    want = game(path)
    lesson = read_text(want.board().fen(), path.with_suffix(".md").read_text(encoding="utf-8"))
    assert main_line(lesson) == [m.uci() for m in want.mainline_moves()]
