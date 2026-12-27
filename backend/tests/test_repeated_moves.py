# SPDX-License-Identifier: GPL-3.0-or-later
"""Commentary that names the game's next move, or another move for the same turn, before the
bold move is printed. The bold move is the game's; the rest are side lines.

The page (fixtures/pages/repeated-move.md) has the moves and the layout of a real lesson over
four parts of two book pages, without a diagram; the comments are ours."""

from pathlib import Path

import chess
import chess.pgn
import pytest

from app.models.lesson import Lesson, MoveNode
from app.notation.bold import score_bold, settle_main_line
from app.notation.main_line import infer_main_line
from app.notation.tree import ParseResult, parse_notation
from app.pipeline.run import build_lesson
from app.styles import STYLES
from app.text.normalized import parse_markdown
from app.text.parts import join_parts

STYLE = STYLES["figurine-wb"]
START = chess.STARTING_FEN
PAGE = (Path(__file__).parent / "fixtures/pages/repeated-move.md").read_text().split("\n", 1)[1]
GAME = (
    "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. Nf3 dxe5 5. Nxe5 e6 6. Qf3 Qf6 7. Qg3 h6 8. Nc3 Nb4 "
    "9. Bb5+ c6 10. Ba4 Nd7 11. O-O Nxe5 12. dxe5 Qg6 13. Qf3 Qf5 14. Qe2 Be7 15. a3 Nd5"
)


def settled(md: str, claims: list[str] | None = None) -> ParseResult:
    read = parse_markdown(md)
    read.main_line = claims or []
    doc = settle_main_line(read, STYLE.normalize, lambda d: score_bold(START, d))
    return parse_notation(START, doc, strict=False)


def main_line(result: ParseResult) -> str:
    return result.game.board().variation_san(list(result.game.mainline_moves()))


def moves(node: chess.pgn.GameNode) -> int:
    return sum(1 + moves(v) for v in node.variations)


def at(result: ParseResult, ply: int) -> chess.pgn.GameNode:
    """The position after `ply` moves of the game."""
    node: chess.pgn.GameNode = result.game
    for _ in range(ply):
        node = node.variations[0]
    return node


def sans(node: chess.pgn.GameNode) -> list[str]:
    return [v.san() for v in node.variations]


# --- the whole lesson ---------------------------------------------------------------------


def test_the_bold_moves_are_the_main_line() -> None:
    result = settled(PAGE)
    assert not result.notes
    assert main_line(result) == GAME
    # Every other move for the same turn is a side line, in the order of the page.
    assert sans(at(result, 10)) == ["Qf3", "Qh5", "Nd2"]
    assert sans(at(result, 14)) == ["Nc3", "Bg5"]
    assert sans(at(result, 20)) == ["O-O", "a3", "Bf4", "Ne4"]
    assert sans(at(result, 25)) == ["Qf5", "Bd7", "Nxc2"]
    assert sans(at(result, 28)) == ["a3", "f4"]
    assert moves(result.game) == 82


def test_the_text_stays_with_the_line_it_is_about() -> None:
    result = settled(PAGE)
    qf3, qh5, nd2 = at(result, 10).variations
    assert not qf3.comments and not qf3.starting_comments
    assert qh5.starting_comments == ["White has three ways to go on, and the first to look at is"]
    # The mention of the game's move stays in its sentence.
    assert "6.Qf3, though it shows its hand, is the sharpest." in " ".join(nd2.comments)
    f4 = at(result, 28).variations[1]
    assert f4.starting_comments == ["This time"]
    assert "This time" not in " ".join(at(result, 28).comments)


def test_the_main_move_is_marked_where_it_is_bold() -> None:
    lesson = build_lesson(START, STYLE.normalize(parse_markdown(PAGE)))
    assert lesson.reading is not None
    bold = {
        m.node_id: lesson.reading.paragraphs[m.span.paragraph][m.span.run].bold
        for m in lesson.reading.moves
    }
    assert [n.san for n in main_nodes(lesson) if not bold[n.id]] == []
    assert all(n.is_main_line for n in main_nodes(lesson))
    assert sum(bold.values()) == 30


def main_nodes(lesson: Lesson) -> list[MoveNode]:
    out = []
    node = lesson.root
    while node.children:
        node = node.children[0]
        out.append(node)
    return out


def test_read_in_parts() -> None:
    cuts = ["first to look at is 6 ♕h5. ", "White has a choice here. ", "Black helps the queen "]
    parts, rest = [], PAGE
    for cut in cuts:
        at_ = rest.index(cut) + len(cut)
        parts.append(rest[:at_])
        rest = rest[at_:]
    result = settled(join_parts([*parts, rest]))
    assert not result.notes
    assert str(result.game) == str(settled(PAGE).game)


# --- bold missing or misread --------------------------------------------------------------

BOLD_MISTAKES = {
    "the mention bold too": [("and 6 ♕f3,", "and **6 ♕f3**,")],
    "only the mention bold": [
        ("and 6 ♕f3,", "and **6 ♕f3**,"),
        ("**6 ♕f3 ♕f6**", "6 ♕f3 ♕f6"),
    ],
    "the game's move not bold": [("**6 ♕f3 ♕f6**", "6 ♕f3 **♕f6**")],
    "the row not bold": [("**6 ♕f3 ♕f6**", "6 ♕f3 ♕f6")],
    "no bold": [("**", "")],
}


@pytest.mark.parametrize("mistake", sorted(BOLD_MISTAKES))
def test_a_bold_mistake_does_not_lose_the_game(mistake: str) -> None:
    md = PAGE
    for old, new in BOLD_MISTAKES[mistake]:
        assert old in md
        md = md.replace(old, new)
    result = settled(md)
    assert not result.notes
    assert main_line(result) == GAME


def test_the_readers_moves_find_the_game_in_one_block_of_text() -> None:
    claims = []
    for n, text in enumerate(GAME.split()):
        if n % 3:
            claims.append(f"{n // 3 + 1}{'.' if n % 3 == 1 else '...'}{text}")
    flat = " ".join(PAGE.replace("**", "").split())
    assert main_line(settled(flat, claims)) == GAME


# --- one case per rule --------------------------------------------------------------------


def test_a_line_named_before_the_games_move_is_a_side_line() -> None:
    result = settled("**1 e4 e5**\n\n2 f4 was popular once.\n\n**2 ♘f3 ♘c6**")
    assert main_line(result) == "1. e4 e5 2. Nf3 Nc6"
    assert sans(at(result, 2)) == ["Nf3", "f4"]


def test_the_same_move_with_a_line_of_its_own() -> None:
    """The mention plays on: its replies are alternatives to the game's."""
    md = "**1 e4 e5**\n\nThe main move is 2 ♘f3 d6 3 d4, a solid choice.\n\n**2 ♘f3 ♘c6 3 ♗b5**"
    result = settled(md)
    assert not result.notes
    assert main_line(result) == "1. e4 e5 2. Nf3 Nc6 3. Bb5"
    assert sans(at(result, 2)) == ["Nf3"]
    assert sans(at(result, 3)) == ["Nc6", "d6"]
    lesson = build_lesson(START, STYLE.normalize(parse_markdown(md)))
    assert lesson.reading is not None
    spans = {m.node_id: m.span for m in lesson.reading.moves}
    assert spans[main_nodes(lesson)[2].id].paragraph == 2  # where it is bold


def test_a_mention_goes_on_after_words() -> None:
    md = (
        "**1 e4 e5**\n\nAfter 2 ♘f3 Black has a choice: 2...d6 is solid.\n\n**2 ♘f3 ♘c6**\n\n"
        "And the game goes on."
    )
    result = settled(md)
    assert not result.notes
    assert main_line(result) == "1. e4 e5 2. Nf3 Nc6"
    assert sans(at(result, 3)) == ["Nc6", "d6"]


def test_a_move_repeated_on_another_turn_or_line_stays_there() -> None:
    md = "**1 e4 e5**\n\nNot 1...c5 2 ♘f3 d6.\n\n**2 ♘f3 ♘c6**"
    result = settled(md)
    assert main_line(result) == "1. e4 e5 2. Nf3 Nc6"
    side = at(result, 1).variations[1]
    assert [n.san() for n in side.mainline()] == ["Nf3", "d6"]


def test_no_bold_a_sentence_about_a_move_that_was_not_played() -> None:
    doc = infer_main_line(parse_markdown("1 e4 e5\n\n2 f4 was popular once.\n\n2 ♘f3 ♘c6"))
    assert main_line(parse_notation(START, doc)) == "1. e4 e5 2. Nf3 Nc6"


def test_no_bold_the_games_move_may_have_its_comment_in_line() -> None:
    md = "1 e4 e5\n\n2 ♘f3 is natural.\n\nNot 2 f4 exf4.\n\n2...♘c6 defends."
    doc = infer_main_line(parse_markdown(md))
    assert main_line(parse_notation(START, doc)) == "1. e4 e5 2. Nf3 Nc6"
