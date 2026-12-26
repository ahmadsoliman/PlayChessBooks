# SPDX-License-Identifier: GPL-3.0-or-later
"""Whose move it is, from the book's own moves (pipeline/turn.py)."""

import chess
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.pipeline.turn import check_turn, other_side_fen
from app.text.normalized import parse_markdown

# Fischer-Benko 1963, White to move: 19.Rf6!!
FISCHER = "r3qr1k/pp3pbp/2pn4/7Q/3pP3/2NB3P/PPP3P1/R4RK1 {} - - 0 1"
FISCHER_MD = (
    "He expected 19.e5 f5.\n\n**19.Rf6!!**\n\nHe tried:\n\n**19...Kg8 20.e5 h6 21.Ne2! 1-0**"
)
# Gomez Sanchez-Otero 2017, Black to move: 12...Bf3!! The g2 bishop can go to f3 as well.
OTERO = "r2qk3/pp1n1pp1/2pbp3/3p3n/2P3bP/1PNP4/PB2PPBP/R3QRK1 {} q - 0 1"
OTERO_MD = "**12...Bf3!!**\n\nA difficult step.\n\n**13.Bc1 Qxh4 14.h3 Nf4 15.Bxf3 Qxh3 0-1**"


@pytest.mark.parametrize(
    ("fen", "md", "right"), [(FISCHER, FISCHER_MD, "w"), (OTERO, OTERO_MD, "b")]
)
def test_the_books_moves_decide_the_side(fen: str, md: str, right: str) -> None:
    doc = parse_markdown(md)
    wrong = "b" if right == "w" else "w"
    assert check_turn(fen.format(right), doc).verdict == "keep"
    turn = check_turn(fen.format(wrong), doc)
    assert turn.verdict == "switch"
    assert turn.other_fen == fen.format(right)


def test_one_move_both_sides_can_play_follows_its_dots() -> None:
    dots = parse_markdown("**12...Bf3!!**")
    assert check_turn(OTERO.format("w"), dots).verdict == "switch"
    assert check_turn(OTERO.format("b"), dots).verdict == "keep"
    # Without dots, a reader may have lost them: the user is asked.
    no_dots = parse_markdown("**12 Bf3!!**")
    assert check_turn(OTERO.format("w"), no_dots).verdict == "keep"
    assert check_turn(OTERO.format("b"), no_dots).verdict == "suggest"


def test_a_misread_move_does_not_change_the_side() -> None:
    # A later move is misread: Black still can't play more of the game than White.
    doc = parse_markdown("**19.Rf6!! Kg8 20.Ra5 h6 21.Ne2**")
    assert check_turn(FISCHER.format("w"), doc).verdict == "keep"
    # The first move is misread as one only Black can play, but its number says White.
    doc = parse_markdown("**19.Nxe4 Kg8**")
    fen = "r3qr1k/pp3pbp/2pn4/7Q/3pP3/3B3P/PPP3P1/R4RK1 w - - 0 1"
    assert check_turn(fen, doc).verdict == "suggest"


def test_no_side_that_leaves_a_king_in_check() -> None:
    check = "4k3/8/8/8/8/8/4R3/4K3 b - - 0 1"
    assert other_side_fen(check) is None
    assert check_turn(check, parse_markdown("**1 Kd2**")).verdict == "keep"


def test_en_passant_goes_with_the_side() -> None:
    fen = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"
    assert other_side_fen(fen) == "4k3/8/8/3pP3/8/8/8/4K3 b - - 0 1"


def test_reread_keeps_the_users_side_and_suggests_the_other() -> None:
    client = TestClient(app)
    paragraphs = [[{"text": "12...Bf3 13.Bc1 Qxh4 14.h3 Nf4", "bold": True}]]

    def read(side: str) -> dict[str, object]:
        body = {"startFen": OTERO.format(side), "paragraphs": paragraphs}
        r = client.post("/api/v1/reread", json=body)
        assert r.status_code == 200, r.text
        lesson: dict[str, object] = r.json()["lesson"]
        return lesson

    wrong = read("w")
    assert chess.Board(str(wrong["startFen"])).turn == chess.WHITE
    assert wrong["readingNotes"]
    assert wrong["reading"]["turn"] == {  # type: ignore[index]
        "firstMove": "12...Bf3",
        "switched": False,
        "suggested": "b",
    }
    right = read("b")
    assert right["readingNotes"] == []
    assert right["reading"]["turn"]["suggested"] is None  # type: ignore[index]
