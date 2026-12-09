# SPDX-License-Identifier: GPL-3.0-or-later
import io
from pathlib import Path

import chess.pgn
import pytest

from app.lesson.pgn import PgnError, lesson_to_pgn, pgn_to_lesson
from app.models.lesson import Lesson, MoveNode, MoveRefSegment, SquareRefSegment

FIXTURE = Path(__file__).parent / "fixtures" / "bishop-vs-pawns.pgn"


def norm(comments: list[str]) -> str:
    return " ".join(" ".join(comments).split())


def walk(node: MoveNode) -> list[MoveNode]:
    out = [node]
    for c in node.children:
        out.extend(walk(c))
    return out


@pytest.fixture
def lesson() -> Lesson:
    return pgn_to_lesson(FIXTURE.read_text(), lesson_id="t", created_at="2026-12-09T00:00:00+00:00")


def test_basic_shape(lesson: Lesson) -> None:
    assert lesson.start_fen == "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"
    assert lesson.title == "Nakamura – Hillarp Persson"
    assert lesson.headers["Result"] == "1-0"
    assert "FEN" not in lesson.headers
    nodes = walk(lesson.root)
    assert len(nodes) == 73  # root + 72 moves
    assert len({n.id for n in nodes}) == 73
    assert len(lesson.intro) == 2


def test_main_line_and_variations(lesson: Lesson) -> None:
    ke7 = lesson.root.children[0]
    assert ke7.san == "Ke7" and ke7.ply == 1 and ke7.is_main_line
    kg5, kg6 = ke7.children
    assert kg5.san == "Kg5" and kg5.nags == [2] and kg5.is_main_line
    assert kg6.san == "Kg6" and kg6.nags == [1] and not kg6.is_main_line
    assert kg6.pre_comment[0].segments[0].text == "The winning idea was"
    kf8, bf7, bf3 = kg6.children
    assert [kf8.san, bf7.san, bf3.san] == ["Kf8", "Bf7+", "Bf3"]


def test_threat_reference_resolves_for_side_that_just_moved(lesson: Lesson) -> None:
    ke7 = lesson.root.children[0]
    # "Black wants ...Kf7": White is to move, but the "..." means it is Black's idea.
    refs = [s for s in ke7.comment[0].segments if isinstance(s, MoveRefSegment)]
    assert len(refs) == 1
    assert refs[0].san == "Kf7" and refs[0].side == "b" and refs[0].from_node_id == ke7.id


def test_prevented_move_reference(lesson: Lesson) -> None:
    node = lesson.root
    for san in ["Ke7", "Kg5", "Kf7", "g4", "Bf3", "h5", "Kg7", "Kh4"]:
        node = next(c for c in node.children if c.san == san)
    be4 = next(c for c in node.children if c.san == "Be4")
    refs = [s for s in be4.comment[0].segments if isinstance(s, MoveRefSegment)]
    assert refs and refs[0].san == "g5" and refs[0].side == "w" and refs[0].legal


def test_square_reference() -> None:
    pgn = '[FEN "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"]\n[SetUp "1"]\n\n1... Ke7 {Aiming at a1.} *'
    lesson = pgn_to_lesson(pgn)
    segs = lesson.root.children[0].comment[0].segments
    assert any(isinstance(s, SquareRefSegment) and s.square == "a1" for s in segs)


def test_round_trip(lesson: Lesson) -> None:
    out = lesson_to_pgn(lesson)
    a = chess.pgn.read_game(io.StringIO(FIXTURE.read_text()))
    b = chess.pgn.read_game(io.StringIO(out))
    assert a is not None and b is not None

    def flat(n: chess.pgn.GameNode) -> list[tuple[str, tuple[int, ...], str, str]]:
        out = []
        for v in n.variations:
            out.append(
                (v.move.uci(), tuple(sorted(v.nags)), norm(v.comments), norm(v.starting_comments))
            )
            out.extend(flat(v))
        return out

    assert flat(a) == flat(b)
    assert norm(a.comments) == norm(b.comments)
    assert b.headers["FEN"] == lesson.start_fen


def test_json_round_trip(lesson: Lesson) -> None:
    data = lesson.model_dump(mode="json")
    assert "startFen" in data and "fenAfter" in data["root"]
    assert Lesson.model_validate(data) == lesson


def test_invalid_pgn() -> None:
    with pytest.raises(PgnError):
        pgn_to_lesson('[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n[SetUp "1"]\n\n1. Kb5 *')
