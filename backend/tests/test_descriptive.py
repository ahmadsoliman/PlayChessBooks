# SPDX-License-Identifier: GPL-3.0-or-later
"""English descriptive notation (notation/descriptive.py). Whole pages from old books are in
test_public_domain_books.py."""

import chess
import chess.pgn
import pytest

from app.notation import descriptive
from app.notation.tokens import tokenize
from app.notation.tree import parse_notation, resolve_lookalikes
from app.text.normalized import parse_markdown


@pytest.mark.parametrize(
    ("printed", "short"),
    [
        ("P—K 4", "P-K4"),
        ("P - Q Kt 4", "P-QN4"),
        ("Kt—Q 4", "N-Q4"),
        ("Q R—Q 1", "QR-Q1"),
        ("QR—Q", "QR-Q1"),  # the first rank, left out
        ("P×Kt", "PxN"),
        ("Q P x B", "QPxB"),
        ("P X P", "PxP"),
        ("R×Ktch", "RxN+"),
        ("Q x P ch", "QxP+"),
        ("B—B5doublech", "B-B5+"),
        ("B—Q7checkmate", "B-Q7#"),
        ("R - R 8 mate", "R-R8#"),
        ("P×P e.p.", "PxP"),
        ("P—K 8 (Q)", "P-K8=Q"),
        ("P - Kt 8 = Q ch", "P-N8=Q+"),
        ("R (Q 2) - K 2", "R(Q2)-K2"),
        ("Kt (B 3) x Q", "N(B3)xQ"),
        ("Q x P (Q 2)", "QxP(Q2)"),
        ("O - O - O", "O-O-O"),
        ("Castles", "Castles"),
        ("Castles Q R", "O-O-O"),
        # Staunton, 1848
        ("B. to K's 5th", "B-K5"),
        ("R. to Q. Kt.'s 2nd", "R-QN2"),
        ("R. to K. B's 6th (ch.)", "R-KB6+"),
        ("R. to Q's sq.", "R-Q1"),
        ("Q. takes P.", "QxP"),
    ],
)
def test_short_form(printed: str, short: str) -> None:
    found = descriptive.find(printed, 0)
    assert found is not None and found.group(0) == printed
    assert descriptive.canonical(found.group(0)) == short
    assert descriptive.is_descriptive(short) or short.startswith("O-O")


@pytest.mark.parametrize("san", ["e4", "Nf3", "Qxd7+", "exd5", "Bb5", "Kg1", "a8=Q", "Rxe7"])
def test_algebraic_moves_are_not_descriptive(san: str) -> None:
    assert not descriptive.is_descriptive(san)


def sans(fen: str, move: str) -> list[str]:
    board = chess.Board(fen)
    return [board.san(m) for m in descriptive.moves(board, move)]


START = chess.STARTING_FEN
AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"


def test_ranks_are_counted_from_the_mover() -> None:
    assert sans(START, "P-K4") == ["e4"]
    assert sans(AFTER_E4, "P-K4") == ["e5"]
    assert sans(AFTER_E4, "N-KB3") == ["Nf6"]
    assert sans(START, "N-QB3") == ["Nc3"]


def test_every_reading_of_an_ambiguous_move() -> None:
    assert sorted(sans(START, "N-B3")) == ["Nc3", "Nf3"]
    # Two pawns can take: both are readings, and the moves after decide (below).
    fen = "rnbqkbnr/ppp2ppp/8/3pp3/2P1P3/8/PP1P1PPP/RNBQKBNR w KQkq - 0 3"
    assert sorted(sans(fen, "PxP")) == ["cxd5", "exd5"]
    assert sans(fen, "KPxP") == ["exd5"]
    assert sans(fen, "BPxP") == ["cxd5"]


def test_a_rook_named_by_where_it_started() -> None:
    fen = "r3k2r/8/8/8/8/8/8/R4RK1 w kq - 0 1"
    assert sorted(sans(fen, "R-Q1")) == ["Rad1", "Rfd1"]
    assert sans(fen, "QR-Q1") == ["Rad1"]
    assert sans(fen, "KR-Q1") == ["Rfd1"]
    # Where a rook started counts over where it stands: here the queen's rook is on f3.
    board = chess.Board("4k3/8/8/8/8/8/4K3/R6R w - - 0 1")
    for move in ("Ra3", "Kd8", "Rhc1", "Ke8", "Rf3", "Kd8"):
        board.push_san(move)
    assert [board.san(m) for m in descriptive.moves(board, "QR-KB1")] == ["Rff1"]
    assert [board.san(m) for m in descriptive.moves(board, "KR-KB1")] == ["Rcf1"]


def test_en_passant_promotion_and_castling() -> None:
    assert sans("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2", "PxP") == ["exd6"]
    assert sans("8/P7/7k/8/8/8/8/4K3 w - - 0 1", "P-R8=N") == ["a8=N"]
    assert sans("8/P7/7k/8/8/8/8/4K3 w - - 0 1", "P-R8")[0] == "a8=Q"
    castles = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"
    assert sans(castles, "Castles") == ["O-O", "O-O-O"]
    assert sans(castles, "O-O-O") == ["O-O-O"]


def test_check_picks_the_reading_that_gives_it() -> None:
    fen = "4k3/8/8/8/1N2N3/8/8/4K3 w - - 0 1"
    assert sorted(sans(fen, "N-B6")) == ["Nc6", "Nf6+"]
    assert sans(fen, "N-B6+") == ["Nf6+"]


def test_the_moves_after_settle_an_ambiguous_move() -> None:
    # "Kt-B3" is Nc3 or Nf3; only the knight on f3 can go on to K5 (e5).
    board = chess.Board()
    moves = resolve_lookalikes(board, ["P-Q4", "P-Q4", "N-B3", "N-KB3", "N-K5"])
    assert [m.uci() for m in moves] == ["d2d4", "d7d5", "g1f3", "g8f6", "f3e5"]


def test_pages_in_todays_notation_stay_algebraic() -> None:
    for text in (
        "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6",
        "**12.Qe1** Qxh4 13.f4, and the bishop on B4 is lost",
        "White plays 1 Kg6 Kh8 2 h6 and wins.",
        "The Q R comes to the d-file.",
    ):
        assert descriptive.notation_of(parse_markdown(text)) == "algebraic"


def test_pages_in_old_notation_are_found() -> None:
    for text in (
        "1 P - K 3, K - K 4; 2 K - Q 3, K - Q 4.",
        "1. B. to K's 5th. 1. R. to Q. Kt.'s 2nd.",
        "That move is Kt—Q 4! The game continues as follows: 1. Kt—Q 4! P×Kt",
    ):
        assert descriptive.notation_of(parse_markdown(text)) == "descriptive"


def test_black_numbered_like_white_in_a_column() -> None:
    doc = parse_markdown("1. B. to K's 5th. 1. R. to Q. Kt.'s 2nd.\n2. R. to K. R's 6th.")
    numbers = [(t.number, t.black) for t in tokenize(doc) if t.kind == "NUMBER"]
    assert numbers == [(1, False), (1, True), (2, False)]


def test_a_row_of_dots_is_blacks_move() -> None:
    doc = parse_markdown("**19. ...... Q×Kt 20. R×Ktch Kt×R**")
    tokens = tokenize(doc)
    assert [(t.number, t.black) for t in tokens if t.kind == "NUMBER"] == [(19, True), (20, False)]
    assert [t.move for t in tokens if t.kind == "SAN"] == ["QxN", "RxN+", "NxR"]


def test_text_keeps_the_moves_as_printed() -> None:
    doc = parse_markdown(
        "The obvious move, B—B 4, might be good enough.\n\n**1. Kt—Q 4! P×Kt 2. R×B**"
    )
    fen = "r4rk1/p3q1pp/1pb5/2pn1p2/8/3BPN2/PP2QPPP/2RR2K1 w - - 0 1"
    result = parse_notation(fen, doc, strict=False)
    main = result.game.variations[0]
    assert main.san() == "Nd4" and main.nags == {chess.pgn.NAG_GOOD_MOVE}
    assert "B—B 4" in " ".join(result.game.comments)
    assert main.variations[0].san() == "cxd4"
    assert main.variations[0].variations[0].san() == "Rxc6"


def test_a_line_in_brackets_is_a_variation() -> None:
    doc = parse_markdown("**1 P—K 4 P—K 4** (1 ... P—Q B 4 is the Sicilian) **2 Kt—K B 3**")
    result = parse_notation(START, doc)
    first = result.game.variations[0]
    assert first.san() == "e4"
    assert [v.san() for v in first.variations] == ["e5", "c5"]
    assert first.variations[0].variations[0].san() == "Nf3"
