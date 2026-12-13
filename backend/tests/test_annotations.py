# SPDX-License-Identifier: GPL-3.0-or-later
"""Author's ideas on the board (M6): table-driven cases from annotations_cases.yaml."""

from pathlib import Path
from typing import Any

import chess
import pytest
import yaml

from app.annotate.resolver import CommentAnnotator, annotate_lesson
from app.lesson.pgn import pgn_to_lesson, text_to_blocks
from app.models.lesson import ArrowAnnotation, BoardAnnotation, MoveNode

CASES: list[dict[str, Any]] = yaml.safe_load(
    (Path(__file__).parent / "annotations_cases.yaml").read_text()
)
PRECISION_TARGET = 0.95


def describe(a: BoardAnnotation) -> str:
    if isinstance(a, ArrowAnnotation):
        return f"{a.from_}-{a.to} {a.style}"
    return f"{a.square} {a.style}"


def run_case(case: dict[str, Any]) -> list[str]:
    board = chess.Board(case.get("fen", chess.STARTING_FEN))
    for san in str(case["moves"]).split():
        before = board.copy()
        board.push_san(san)
    blocks = text_to_blocks(case["text"], board, "cur", fallback=(before, "prev"))
    fens = {"cur": board.fen(), "prev": before.fen()}
    annotator = CommentAnnotator(fens, not board.turn)
    return [describe(a) for a in annotator.annotate(board.fen(), blocks)]


@pytest.mark.parametrize("case", CASES, ids=[f"{c['case']}:{c['text'][:30]}" for c in CASES])
def test_case(case: dict[str, Any]) -> None:
    assert run_case(case) == case["expect"]


def test_precision_report() -> None:
    """Of all drawn annotations, at least 95% must be expected ones (PRD §11.5)."""
    drawn = correct = 0
    for case in CASES:
        got = run_case(case)
        drawn += len(got)
        correct += sum(1 for g in got if g in case["expect"])
    assert drawn > 0
    assert correct / drawn >= PRECISION_TARGET


def test_annotate_lesson_on_fixture() -> None:
    pgn = (Path(__file__).parent / "fixtures" / "bishop-vs-pawns.pgn").read_text()
    lesson = annotate_lesson(pgn_to_lesson(pgn))
    found: dict[str, list[str]] = {}

    def walk(n: MoveNode) -> None:
        if n.annotations:
            found[n.san + str(n.ply)] = [describe(a) for a in n.annotations]
        for c in n.children:
            walk(c)

    walk(lesson.root)
    assert found["Ke71"] == ["e7-f7 idea"]  # "Black wants ...Kf7 to blockade the pawns."
    assert found["Be49"] == ["g4-g5 prevented"]  # "stopping g5 was the only drawing move."
    assert found["Kf818"] == ["g7-g8 good"]  # "and the g-pawn queens."


def test_threat_named_a_turn_early_is_an_arrow() -> None:
    from app.annotate.resolver import add_threat_arrows, annotate_lesson
    from app.lesson.pgn import game_to_lesson
    from app.notation.tree import parse_notation
    from app.text.normalized import parse_markdown

    parsed = parse_notation(
        chess.STARTING_FEN,
        parse_markdown("**1 e4 e5 2 ♕h5 ♘c6 3 ♗c4** (otherwise 4 ♕xf7#) **3...g6**"),
        strict=False,
    )
    ids: dict[int, str] = {}
    lesson = annotate_lesson(game_to_lesson(parsed.game, node_ids=ids))
    add_threat_arrows(lesson, [(ids[id(t.node)], t.move) for t in parsed.threats])
    bc4 = lesson.root.children[0].children[0].children[0].children[0].children[0]
    assert bc4.san == "Bc4"
    arrows = [(a.from_, a.to, a.style) for a in bc4.annotations if a.kind == "arrow"]
    assert arrows == [("h5", "f7", "threat")]
