# SPDX-License-Identifier: GPL-3.0-or-later
"""Text reading on real book pages (fixtures-private/pages, not in the public repo).

Each page has `name.png` (the full page), `name.md` (the text below the diagram, typed by
hand: bold as printed, figurines kept) and `name.pgn` (the move tree it must give, checked by
hand). `answers.json` maps each page to its starting FEN. Book pages are copyrighted, so the
tests skip where the folder is missing (CI).

The last test reads the page with a real text reader. It runs only when one is set up:
`READ_PAGES=local_ocr` (llama.cpp at OCR_URL, `docker compose up -d ocr`) or
`READ_PAGES=gemini` (GEMINI_API_KEY) or `READ_PAGES=llamaparse` (LLAMA_CLOUD_API_KEY).
"""

import asyncio
import io
import json
import os
import re
from pathlib import Path

import chess
import chess.pgn
import pytest
from PIL import Image

from app.notation.bold import score_bold, settle_main_line
from app.notation.tree import parse_notation
from app.pipeline.board import BoardModelReader
from app.pipeline.layout import split_page
from app.pipeline.run import LessonSource, Readers, analyze, first_bold_move
from app.providers.text_readers import TextReader
from app.settings import get_settings
from app.styles import STYLES
from app.text.normalized import parse_markdown
from tests.test_notation import tree

PAGES = Path(__file__).parents[2] / "fixtures-private" / "pages"
ANSWERS: dict[str, str] = (
    json.loads((PAGES / "answers.json").read_text()) if (PAGES / "answers.json").exists() else {}
)
MODEL = Path(get_settings().board_model_path)
READER = os.environ.get("READ_PAGES", "")
STYLE = STYLES["figurine-wb"]

needs_fixtures = pytest.mark.skipif(not ANSWERS, reason="fixtures-private/pages missing")
cases = pytest.mark.parametrize("name", sorted(Path(n).stem for n in ANSWERS))


def golden(name: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO((PAGES / f"{name}.pgn").read_text()))
    assert game is not None
    return game


def start_fen(name: str) -> str:
    return ANSWERS[f"{name}.png"]


@needs_fixtures
@cases
def test_transcription_gives_the_expected_tree(name: str) -> None:  # pragma: no cover
    """The parser turns a perfect reading of the page into the hand-checked tree."""
    doc = STYLE.normalize(parse_markdown((PAGES / f"{name}.md").read_text()))
    result = parse_notation(start_fen(name), doc)
    expected = golden(name)
    # As PGN and back: it keeps the text before the first move as the game's comment.
    got = chess.pgn.read_game(io.StringIO(str(result.game)))
    assert got is not None
    assert tree(got) == tree(expected)
    assert got.comments == expected.comments
    for key in ("White", "Black", "Event", "Date", "Result"):
        assert result.game.headers[key] == expected.headers[key]


# The bold a reader missed or added on one move of a page.
BOLD_MISTAKES = [
    ("fischer-benko", "**19.♖f6!!**", "19.♖f6!!"),
    ("fischer-benko", "19.e5,", "**19.e5**,"),
    ("fischer-benko", "19...f5,", "**19...f5**,"),
    ("gomez-otero", "**12...♗f3!!**", "12...♗f3!!"),
    ("gomez-otero", "12.♕e1", "**12.♕e1**"),
    ("gomez-otero", "12...♕xh4,", "**12...♕xh4**,"),
]


@needs_fixtures
@pytest.mark.parametrize(("name", "printed", "misread"), BOLD_MISTAKES)
def test_a_bold_mistake_gives_the_same_tree(
    name: str, printed: str, misread: str
) -> None:  # pragma: no cover
    md = (PAGES / f"{name}.md").read_text()
    assert printed in md
    fen = start_fen(name)
    doc = settle_main_line(
        parse_markdown(md.replace(printed, misread)), STYLE.normalize, lambda d: score_bold(fen, d)
    )
    got = chess.pgn.read_game(io.StringIO(str(parse_notation(fen, doc).game)))
    assert got is not None and tree(got) == tree(golden(name))


@needs_fixtures
def test_the_move_played_before_the_diagram() -> None:  # pragma: no cover
    doc = STYLE.normalize(parse_markdown((PAGES / "gomez-otero.md").read_text()))
    result = parse_notation(start_fen("gomez-otero"), doc)
    assert result.last_move is not None and result.last_move.san == "Qe1"
    assert "Qe1" not in [v.san() for v in result.game.variations]


@needs_fixtures
@cases
def test_side_to_move_from_the_first_move(name: str) -> None:  # pragma: no cover
    """Without the W/B marker, the first bold move must still give the side to move."""
    doc = STYLE.normalize(parse_markdown((PAGES / f"{name}.md").read_text()))
    placement, side = start_fen(name).split()[:2]
    first_move, first_san = first_bold_move(doc)
    assert STYLE.side_to_move(placement, None, first_move, first_san) == side


# Saved raw readings, one folder per reader: ocr-out/ (local OCR model), llamaparse-out/.
# Gemini's readings (gemini-out/) bold too much to stand alone; they are tested combined.
READINGS = (
    sorted(
        f"{p.parent.name}/{p.stem}"
        for out in ("ocr-out", "llamaparse-out")
        for p in (PAGES / out).glob("*.md")
    )
    if ANSWERS
    else []
)


# A misread piece that is still a legal move ("2 K d1" for 2 Bd1), or one in a sentence
# after the game ("now 9 Rxf4 wins" for Kxf4): no parser can tell.
LEGAL_MISREADS = {"llamaparse-out/ravn-vaitonis", "llamaparse-out/stefansson-radulski-app"}


@pytest.mark.skipif(not READINGS, reason="no saved reader output")
@pytest.mark.parametrize("reading", READINGS)
def test_saved_reading_gives_the_main_line(reading: str) -> None:  # pragma: no cover
    """What a reader really read (saved with `bench_text --save`), with its quirks. Local OCR:
    bold as headings or lost, kings read as bishops, every piece as a LaTeX letter, NAGs set
    apart. LlamaParse: only the square of a move bold, bold moves inside brackets, a king
    read as a rook, a made-up piece on a pawn move, a made-up diagram caption.
    The whole tree must still match the book; only a lone piece in a sentence ("the ending
    of Q vs R") can't be told from such a reading."""
    name = reading.split("/")[1]
    doc = settle_main_line(
        parse_markdown((PAGES / f"{reading}.md").read_text()),
        STYLE.normalize,
        lambda d: score_bold(start_fen(name), d),
    )
    got = parse_notation(start_fen(name), doc).game
    expected = golden(name)
    assert [m.uci() for m in got.mainline_moves()] == [m.uci() for m in expected.mainline_moves()]
    if reading in LEGAL_MISREADS:
        return  # the whole tree needs the second reader (test_llamaparse_and_gemini_combined)
    lone_piece = re.compile(r"(?<!\w)[KQRBN](?!\w)")
    assert lone_piece.sub("?", repr(tree(got))) == lone_piece.sub("?", repr(tree(expected)))


GEMINI = (
    sorted(p.stem for p in (PAGES / "gemini-out").glob("*.md"))
    if (PAGES / "llamaparse-out").exists()
    else []
)


@pytest.mark.skipif(not GEMINI, reason="no saved Gemini reading")
@pytest.mark.parametrize("name", GEMINI)
def test_llamaparse_and_gemini_combined(name: str) -> None:  # pragma: no cover
    """LlamaParse's reading cross-checked with Gemini's (what the server does with
    TEXT_CROSS_CHECK): the book's whole tree."""
    from app.notation.merge import merge_readings

    fen = start_fen(name)
    llama = STYLE.normalize(parse_markdown((PAGES / "llamaparse-out" / f"{name}.md").read_text()))
    gemini = STYLE.normalize(parse_markdown((PAGES / "gemini-out" / f"{name}.md").read_text()))
    got = parse_notation(fen, merge_readings(fen, llama, gemini, trust_other_moves=True)).game
    assert tree(got) == tree(golden(name))


@needs_fixtures
@pytest.mark.skipif(not MODEL.exists(), reason="board model not downloaded")
@cases
def test_model_reads_the_page_diagram(name: str) -> None:  # pragma: no cover
    layout = split_page(Image.open(PAGES / f"{name}.png"))
    assert layout.text is not None
    got = BoardModelReader(MODEL).read(layout.board).placement
    assert got == start_fen(name).split()[0]


def _text_reader() -> TextReader:  # pragma: no cover
    from scripts.bench_text import make_reader

    return make_reader(READER)


@needs_fixtures
@pytest.mark.skipif(not MODEL.exists(), reason="board model not downloaded")
@pytest.mark.skipif(not READER, reason="set READ_PAGES (local_ocr, gemini, llamaparse)")
@cases
def test_whole_page_is_read(name: str) -> None:  # pragma: no cover - needs a text reader
    """The full pipeline on the photo: the main line must match the book exactly."""
    readers = Readers(board=BoardModelReader(MODEL), text=_text_reader())
    data = (PAGES / f"{name}.png").read_bytes()
    result = asyncio.run(analyze(LessonSource(data), readers, STYLE))
    got = chess.pgn.read_game(io.StringIO(result.pgn))
    assert got is not None
    expected = golden(name)
    assert got.headers["FEN"] == expected.headers["FEN"]
    assert [m.uci() for m in got.mainline_moves()] == [m.uci() for m in expected.mainline_moves()]


@needs_fixtures
@cases
def test_side_marker_read_from_its_shape(name: str) -> None:
    from app.pipeline.marker import read_marker_glyph, read_square_beside

    img = Image.open(PAGES / f"{name}.png").convert("RGB")
    layout = split_page(img)
    square = read_square_beside(img, layout.board_box)
    if square is not None:
        assert square == ANSWERS[f"{name}.png"].split()[1]
        return
    assert layout.side_marker is not None
    assert read_marker_glyph(layout.side_marker) == ANSWERS[f"{name}.png"].split()[1]
