# SPDX-License-Identifier: GPL-3.0-or-later
"""The introduction before the main line, the move played before the diagram, commas between
moves, and a main line whose bold was misread. The positions are real games; the text is ours."""

import asyncio
import json
from types import SimpleNamespace
from typing import Any

import chess
import pytest
from PIL import Image

from app.lesson.pgn import blocks_to_text
from app.models.lesson import Lesson
from app.notation.bold import claimed_main_line, score_bold, settle_main_line
from app.notation.last_move import claimed_san, played_before
from app.notation.tree import ParseResult, parse_notation
from app.pipeline.errors import PipelineError
from app.pipeline.run import ReaderSource, build_lesson
from app.providers.text_readers import DailyCap, GeminiReader, PageReadout
from app.styles import STYLES
from app.text.normalized import NormalizedText, parse_markdown

STYLE = STYLES["figurine-wb"]
FISCHER = "r3qr1k/pp3pbp/2pn4/7Q/3pP3/2NB3P/PPP3P1/R4RK1 w - - 0 1"  # Fischer-Benko 1963
OTERO = "r2qk3/pp1n1pp1/2pbp3/3p3n/2P3bP/1PNP4/PB2PPBP/R3QRK1 b - - 0 1"

FISCHER_TEXT = """Black hoped for 19.e5, planning 19...f5 with a defence. White had better:

**19.♖f6!!**

Now nothing helps.

**19...♔g8 20.e5 h6 21.♘e2! 1-0**
"""
OTERO_TEXT = """White, who had just played 12.♕e1, expected 12...♕xh4 and then 13.f4 holds.

**12...♗f3!!**

The queen gets in.

**13.♗c1 ♕xh4 14.h3 ♘f4 15.♗xf3 ♕xh3 0-1**
"""


def doc_of(md: str, main_line: list[str] | None = None) -> NormalizedText:
    doc = parse_markdown(md)
    doc.main_line = main_line or []
    return doc


def settled(fen: str, md: str, main_line: list[str] | None = None) -> ParseResult:
    doc = settle_main_line(doc_of(md, main_line), STYLE.normalize, lambda d: score_bold(fen, d))
    return parse_notation(fen, doc, strict=False)


def main_line(result: ParseResult) -> str:
    return result.game.board().variation_san(list(result.game.mainline_moves()))


FISCHER_MAIN = "19. Rf6 Kg8 20. e5 h6 21. Ne2"
FISCHER_CLAIMS = ["19.Rf6", "19...Kg8", "20.e5", "20...h6", "21.Ne2"]


def main_of(fen: str, md: str) -> str:
    return main_line(settled(fen, md))


# --- the introduction ---------------------------------------------------------------------


def lesson(fen: str, md: str) -> Lesson:
    return build_lesson(fen, STYLE.normalize(parse_markdown(md)))


def test_the_introduction_comes_before_the_first_move() -> None:
    got = lesson(FISCHER, FISCHER_TEXT)
    assert not got.reading_notes
    main, side = got.root.children
    assert (main.san, main.before_main) == ("Rf6", False)
    assert (side.san, side.before_main) == ("e5", True)
    assert blocks_to_text(side.pre_comment) == "Black hoped for"
    # The sentence that ends in a colon leads into the game.
    assert blocks_to_text(main.pre_comment) == "White had better:"


def test_a_side_line_after_the_first_move_is_not_in_the_introduction() -> None:
    md = "White wins.\n\n**19.♖f6!!**\n\nWeaker is 19.e5 f5.\n\n**19...♔g8**"
    side = lesson(FISCHER, md).root.children[1]
    assert (side.san, side.before_main) == ("e5", False)


def test_a_paragraph_after_the_side_line_leads_into_the_game() -> None:
    md = "Black hoped for 19.e5 f5.\n\nThe game was shorter.\n\n**19.♖f6!! ♔g8**"
    got = lesson(FISCHER, md)
    assert got.intro == []
    assert blocks_to_text(got.root.children[0].pre_comment) == "The game was shorter."


# --- the move played before the diagram -----------------------------------------------------


def test_the_move_before_the_diagram_is_the_last_move_played() -> None:
    got = lesson(OTERO, OTERO_TEXT)
    assert not got.reading_notes
    assert got.last_move is not None
    assert (got.last_move.number, got.last_move.side, got.last_move.san) == (12, "w", "Qe1")
    assert got.last_move.to == "e1"
    assert [c.san for c in got.root.children] == ["Bf3", "Qxh4"]
    text = blocks_to_text(got.root.children[1].pre_comment)
    assert text == "White, who had just played 12.Qe1, expected"


@pytest.mark.parametrize(
    ("text", "found"),
    [
        ("White has just played ♕e1.", True),
        ("White's last move was ♕e1.", True),
        ("Better than 12.♕d2.", False),  # no white queen on d2
        ("White's queen went to e1 and ♕e1 is passive.", False),  # not said to be the last
        ("After 11.♕e1 Black is fine.", False),  # an earlier move
    ],
)
def test_only_a_move_the_board_agrees_with_is_the_last_move(text: str, found: bool) -> None:
    result = parse_notation(OTERO, STYLE.normalize(parse_markdown(f"{text}\n\n**12...♗f3!!**")))
    assert (result.last_move is not None) == found


def test_the_reply_to_the_last_move_starts_a_line_from_the_diagram() -> None:
    md = "After 12.♕e1 ♕xh4 13.f4 White holds.\n\n**12...♗f3!!**"
    result = parse_notation(OTERO, STYLE.normalize(parse_markdown(md)))
    side = result.game.variations[1]
    assert side.board().fullmove_number == 13
    assert [side.san(), *(n.san() for n in side.mainline())] == ["Qxh4", "f4"]


def test_the_square_a_last_move_came_from() -> None:
    board = chess.Board("4k3/8/8/8/4P3/8/8/4K3 b - - 0 1")
    move = played_before(board, "e4")
    assert move is not None and move.from_square is None  # from e2 or e3
    castled = played_before(chess.Board("4k3/8/8/8/8/8/8/5RK1 b - - 0 1"), "O-O")
    assert castled is not None and castled.from_square == chess.E1
    assert played_before(board, "d4") is None
    assert played_before(chess.Board("4k3/8/8/8/8/8/8/R3K3 b - - 0 1"), "O-O") is None


def test_a_claimed_last_move_must_be_printed_and_on_the_board() -> None:
    doc = STYLE.normalize(parse_markdown("The queen move ♕e1 was careless.\n\n**12...♗f3!!**"))
    assert parse_notation(OTERO, doc).last_move is None
    doc.last_move = "Qe1"
    assert parse_notation(OTERO, doc).last_move is not None
    doc.last_move = "Rf1"  # on the board, but not on the page
    assert parse_notation(OTERO, doc).last_move is None
    assert claimed_san("12.♕e1!") == "Qe1"
    assert claimed_san("the queen") is None


# --- commas -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "moves",
    ["1.e4,d5 2. Nf3", "1.e4, d5 2.Nf3", "1.e4,d5,2.Nf3", "1.e4 d5, 2.Nf3", "1. e4 , d5 2 Nf3"],
)
@pytest.mark.parametrize("bold", [True, False])
def test_a_comma_between_moves_is_a_space(moves: str, bold: bool) -> None:
    result = settled(chess.STARTING_FEN, f"**{moves}**" if bold else moves)
    assert not result.notes
    assert main_line(result) == "1. e4 d5 2. Nf3"
    assert not any(n.comments for n in result.game.mainline())


def test_commas_in_a_side_line() -> None:
    result = settled(chess.STARTING_FEN, "**1.d4**\n\nAlso good is 1.e4,e5 2.Nf3,Nc6.")
    assert not result.notes
    side = result.game.variations[1]
    assert [n.san() for n in side.mainline()] == ["e5", "Nf3", "Nc6"]


@pytest.mark.parametrize(
    "text", ["After 1.e4, e5 is weak.", "After 1.e4, Nb5 comes later.", "Not 1.e4, but 1.c4."]
)
def test_a_comma_in_a_sentence_stays_one(text: str) -> None:
    result = settled(chess.STARTING_FEN, f"**1.d4**\n\n{text}")
    assert not result.notes
    e4 = next(v for v in result.game.variations if v.san() == "e4")
    assert not e4.variations


# --- bold that was misread ----------------------------------------------------------------


BOLD_MISTAKES = {
    "first move not bold": ("**19.♖f6!!**", "19.♖f6!!"),
    "a move of the introduction bold": ("19.e5,", "**19.e5**,"),
    "a reply in the introduction bold": ("19...f5 ", "**19...f5** "),
    "both moves of the introduction bold": ("19.e5, planning 19...f5", "**19.e5** **19...f5**"),
}


@pytest.mark.parametrize("claims", [[], FISCHER_CLAIMS], ids=["no claims", "claims"])
@pytest.mark.parametrize("mistake", sorted(BOLD_MISTAKES))
def test_a_bold_mistake_does_not_break_the_game(mistake: str, claims: list[str]) -> None:
    old, new = BOLD_MISTAKES[mistake]
    assert old in FISCHER_TEXT
    result = settled(FISCHER, FISCHER_TEXT.replace(old, new), claims)
    assert not result.notes
    assert main_line(result) == FISCHER_MAIN


def test_claims_find_the_game_when_bold_and_paragraphs_are_lost() -> None:
    flat = " ".join(FISCHER_TEXT.replace("**", "").split())
    assert main_of(FISCHER, flat) != FISCHER_MAIN
    result = settled(FISCHER, flat, FISCHER_CLAIMS)
    assert not result.notes
    assert main_line(result) == FISCHER_MAIN


def test_made_up_claims_change_nothing() -> None:
    clean = settled(FISCHER, FISCHER_TEXT)
    for claims in (["19.Qxh7", "19...Kxh7"], ["nonsense"], ["19.e5", "19...f5"]):
        result = settled(FISCHER, FISCHER_TEXT, claims)
        assert str(result.game) == str(clean.game)
    # A move that isn't printed is dropped; the page's text never changes.
    doc = doc_of(FISCHER_TEXT, [*FISCHER_CLAIMS, "21...Qxe5"])
    claimed = claimed_main_line(doc, doc.main_line)
    assert claimed is not None and claimed.plain() == doc.plain()
    assert claimed_main_line(doc, ["19.Qxh7"]) is None


# --- Gemini's JSON ------------------------------------------------------------------------


def gemini(answers: list[str], structured: bool = True) -> tuple[GeminiReader, list[Any]]:
    reader = GeminiReader("key", "gemini-test", DailyCap(10), structured=structured)
    calls: list[Any] = []

    async def generate_content(**kwargs: Any) -> Any:
        calls.append(kwargs["config"])
        return SimpleNamespace(text=answers[len(calls) - 1], usage_metadata=None)

    reader.client = SimpleNamespace(  # type: ignore[assignment]
        aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    )
    return reader, calls


IMG = Image.new("RGB", (5, 5))


def test_gemini_answers_with_the_text_and_its_claims() -> None:
    answer = json.dumps(
        {"markdown": OTERO_TEXT, "main_line": ["12...Bf3"], "last_move_played": "12.Qe1"}
    )
    reader, calls = gemini([answer])
    doc = asyncio.run(ReaderSource(reader).read([IMG]))
    assert doc.main_line == ["12...Bf3"] and doc.last_move == "Qe1"
    assert doc.plain() == parse_markdown(OTERO_TEXT).plain()
    assert calls[0].response_schema is PageReadout


def test_broken_json_falls_back_to_the_plain_transcription() -> None:
    reader, calls = gemini(['{"markdown": "19.', "**19.Rf6**"])
    assert asyncio.run(reader.read_page(IMG)) == PageReadout(markdown="**19.Rf6**")
    assert len(calls) == 2 and calls[1].response_schema is None


def test_structured_answers_can_be_turned_off() -> None:
    reader, calls = gemini(["**19.Rf6**"], structured=False)
    assert asyncio.run(reader.read_page(IMG)).markdown == "**19.Rf6**"
    assert calls[0].response_schema is None


def test_empty_json_is_unreadable() -> None:
    reader, _calls = gemini([json.dumps({"markdown": " "})])
    with pytest.raises(PipelineError):
        asyncio.run(reader.read_page(IMG))
