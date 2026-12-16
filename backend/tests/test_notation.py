# SPDX-License-Identifier: GPL-3.0-or-later
"""Notation parser (M5): golden fixture plus one small case per rule."""

import io
from pathlib import Path

import chess.pgn
import pytest

from app.notation.main_line import infer_main_line
from app.notation.tokens import tokenize
from app.notation.tree import ParseResult, parse_notation, resolve_lookalikes
from app.pipeline.errors import PipelineError
from app.text.normalized import normalize_text, parse_markdown

FIXTURES = Path(__file__).parent / "fixtures"
PRIVATE = Path(__file__).parents[2] / "fixtures-private"
SAMPLE_FEN = "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"
START = chess.STARTING_FEN


def tree(node: chess.pgn.GameNode) -> list[object]:
    """Moves, NAGs and comments of a tree, for comparison."""
    out: list[object] = []
    for child in node.variations:
        out.append(
            (
                child.san(),
                sorted(child.nags),
                [" ".join(c.split()) for c in child.starting_comments],
                [" ".join(c.split()) for c in child.comments],
                tree(child),
            )
        )
    return out


def parse(md: str, fen: str = START) -> chess.pgn.Game:
    return parse_notation(fen, parse_markdown(md)).game


def pgn(text: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO(text))
    assert game is not None
    return game


def test_golden_public_fixture() -> None:
    result = parse_notation(
        SAMPLE_FEN, parse_markdown((FIXTURES / "bishop-vs-pawns.md").read_text())
    )
    expected = pgn((FIXTURES / "bishop-vs-pawns.pgn").read_text())
    assert tree(result.game) == tree(expected)

    def flat(cs: list[str]) -> list[str]:
        return [" ".join(c.split()) for c in cs]

    assert flat(result.game.comments) == flat(expected.comments)
    for key in ("White", "Black", "Event", "Date", "Result"):
        assert result.game.headers[key] == expected.headers[key]
    assert result.diagram_label == "25c"


@pytest.mark.skipif(not (PRIVATE / "sample-25c.md").exists(), reason="private fixture")
def test_golden_private_sample() -> None:  # pragma: no cover - needs fixtures-private/
    got = parse(PRIVATE.joinpath("sample-25c.md").read_text(), SAMPLE_FEN)
    expected = pgn(PRIVATE.joinpath("sample-25c.pgn").read_text())
    assert tree(got) == tree(expected)


def test_tokenizer_tags() -> None:
    toks = tokenize(parse_markdown("**12...Nf6!?** Threatening ...Ng4 (13 a3 ±) 1-0"))
    kinds = [t.kind for t in toks if t.text.strip()]
    assert kinds == ["NUMBER", "SAN", "NAG", "TEXT", "REF", "SAN", "OPEN", "NUMBER", "SAN",
                     "NAG", "CLOSE", "RESULT"]  # fmt: skip
    assert toks[0].number == 12 and toks[0].black
    assert toks[2].nag == 5


def test_words_are_not_moves() -> None:
    toks = tokenize(parse_markdown("Black must not delay a move; Be careful in 5 minutes."))
    assert [t.kind for t in toks] == ["TEXT"]


def test_white_first_and_main_line_numbers() -> None:
    g = parse("**1 e4 e5 2 Nf3 Nc6**")
    assert [m.uci() for m in g.mainline_moves()] == ["e2e4", "e7e5", "g1f3", "b8c6"]


def test_main_line_can_start_late_in_the_game() -> None:
    g = parse("**23 e4 e5 24 Nf3**")
    assert g.board().fullmove_number == 23
    assert "23. e4" in str(g)


def test_variation_anchors_to_same_number_and_colour() -> None:
    g = parse("**1 e4 e5 2 Nf3**\n\n2 Bc4 is also good.")
    second = g.next().next()  # type: ignore[union-attr]
    assert [v.san() for v in second.variations] == ["Nf3", "Bc4"]  # type: ignore[union-attr]
    assert second.variations[1].comments == ["is also good."]  # type: ignore[union-attr]


def test_variation_on_earlier_main_move() -> None:
    g = parse("**1 e4 e5 2 Nf3 Nc6**\n\nInstead 1...c5 is the Sicilian.")
    first = g.next()
    assert [v.san() for v in first.variations] == ["e5", "c5"]  # type: ignore[union-attr]
    assert first.variations[1].starting_comments == ["Instead"]  # type: ignore[union-attr]


def test_sentence_before_run_goes_to_main_move() -> None:
    g = parse("**1 e4 e5**\n\nSolid. Also 1...c5")
    e5 = g.next().next()  # type: ignore[union-attr]
    assert e5.comments == ["Solid."]  # type: ignore[union-attr]
    assert g.next().variations[1].starting_comments == ["Also"]  # type: ignore[union-attr]


def test_and_between_runs_makes_siblings() -> None:
    g = parse("**1 e4 e5 2 Nf3**\n\n2 Bc4 Nf6 and 2 Nc3 Nf6 also play.")
    after_e5 = g.next().next()  # type: ignore[union-attr]
    sans = [v.san() for v in after_e5.variations]  # type: ignore[union-attr]
    assert sans == ["Nf3", "Bc4", "Nc3"]
    assert after_e5.variations[1].next().comments == ["and"]  # type: ignore[union-attr]


def test_nested_parentheses_anchor_inside_enclosing_run() -> None:
    g = parse("**1 e4 e5**\n\n1...c5 2 Nf3 (2 c3 d5) 2...d6")
    c5 = g.next().variations[1]  # type: ignore[union-attr]
    assert [v.san() for v in c5.variations] == ["Nf3", "c3"]
    assert c5.variations[0].next().san() == "d6"  # type: ignore[union-attr]


def test_unnumbered_moves_in_sentences_stay_text() -> None:
    g = parse("**1 e4**\n\nThreatening d4 and ...e5 later.")
    assert g.next().comments == ["Threatening d4 and ...e5 later."]  # type: ignore[union-attr]
    assert len(g.next().variations) == 0  # type: ignore[union-attr]


def test_nags_and_evaluation_symbols() -> None:
    g = parse("**1 e4! e5?! 2 Qh5?? Nc6 ±**")
    nodes = list(g.mainline())
    assert [sorted(n.nags) for n in nodes] == [[1], [6], [4], [16]]


def test_result_header() -> None:
    assert parse("**1 e4 e5 0-1**").headers["Result"] == "0-1"


def test_intro_paragraphs_become_root_comment() -> None:
    g = parse("A short introduction.\n\n**1 e4**")
    assert g.comments == ["A short introduction."]


def test_illegal_move_reports_detail() -> None:
    with pytest.raises(PipelineError) as e:
        parse("**1 e4 e5 2 Ke3**")
    assert e.value.code == "ILLEGAL_MOVE"
    assert e.value.detail["move"] == "2.Ke3"
    assert e.value.detail["line"] == "1. e4 e5"


def test_unanchored_variation() -> None:
    with pytest.raises(PipelineError) as e:
        parse("**1 e4 e5**\n\n7 Qxf7 wins.")
    assert e.value.code == "VARIATION_UNANCHORED"


def test_no_bold_moves() -> None:
    with pytest.raises(PipelineError) as e:
        parse("Some text without moves.")
    assert e.value.code == "TEXT_UNREADABLE"


def test_illegal_move_inside_variation() -> None:
    with pytest.raises(PipelineError) as e:
        parse("**1 e4 e5**\n\n1...c5 2 Nf3 Ke7??")
    assert e.value.code == "ILLEGAL_MOVE"
    assert e.value.detail["line"] == "1. e4 c5 2. Nf3"


def test_castling_promotion_and_captures() -> None:
    fen = "r3k2r/1P6/8/8/8/8/8/R3K2R w KQkq - 0 1"
    g = parse("**1 O-O-O O-O 2 bxa8=Q**", fen)
    assert [n.san() for n in g.mainline()] == ["O-O-O", "O-O", "bxa8=Q"]


def test_bracket_without_moves_stays_in_the_sentence() -> None:
    g = parse(
        "**1 e4 e5**\n\nInstead 1...c5 leads to the Sicilian (see Chapter 3), which is sharp."
    )
    c5 = g.next().variations[1]  # type: ignore[union-attr]
    assert c5.comments == ["leads to the Sicilian (see Chapter 3), which is sharp."]


def test_comment_does_not_start_with_joining_punctuation() -> None:
    g = parse("**1 e4 e5**\n\nAlso 1...c5; for example, 2 Nf3 d6.")
    c5 = g.next().variations[1]  # type: ignore[union-attr]
    assert c5.comments == ["for example,"]


def test_headings_are_bold() -> None:
    """OCR models write the bold lines of a page as markdown headings."""
    g = parse("# Nobody – Somebody\n\n## 1 e4 e5\n\nA classical start.\n\n## 2 Nf3")
    assert [m.uci() for m in g.mainline_moves()] == ["e2e4", "e7e5", "g1f3"]


def test_king_misread_as_bishop_is_repaired() -> None:
    """No bishop can reach e2, but the king can: "Be2" was a misread "Ke2"."""
    g = parse("**1 Be2**", "4k3/8/8/8/8/8/8/4K3 w - - 0 1")
    assert [m.uci() for m in g.mainline_moves()] == ["e1e2"]
    # A bishop that can reach the square keeps the move as printed.
    assert [m.uci() for m in parse("**1 e4 e5 2 Be2**").mainline_moves()][-1] == "f1e2"


def test_misread_piece_is_not_guessed_when_two_readings_fit() -> None:
    # "Ke3" is illegal; both Be3 and Qe3 would be legal, so neither is chosen.
    with pytest.raises(PipelineError) as e:
        parse("**1 Ke3**", "4k3/8/7Q/8/8/8/8/2B1K3 w - - 0 1")
    assert e.value.code == "ILLEGAL_MOVE"


def test_main_line_is_found_when_the_reader_lost_the_bold() -> None:
    md = (
        "A king ending.\n\n1 Kd2 Ke7\n\n1...Kf8 is too passive.\n\n"
        "2 Kd3 Ke6 2...Kd6 was also fine.\n\n3 Ke4"
    )
    game = parse_notation("4k3/8/8/8/8/8/8/4K3 w - - 0 1", infer_main_line(parse_markdown(md))).game
    assert [game.board().variation_san(list(game.mainline_moves()))] == [
        "1. Kd2 Ke7 2. Kd3 Ke6 3. Ke4"
    ]
    after_kd2 = game.variations[0]
    assert [v.san() for v in after_kd2.variations] == ["Ke7", "Kf8"]
    after_kd3 = after_kd2.variations[0].variations[0]
    assert [v.san() for v in after_kd3.variations] == ["Ke6", "Kd6"]


def test_bold_text_is_left_as_it_is() -> None:
    doc = parse_markdown("**1 Kd2** Ke7\n\n2 Kd3")
    assert infer_main_line(doc) is doc


def test_king_read_as_bishop_is_found_from_the_moves_after() -> None:
    # 1 Bb3 is legal as a bishop move too, but then 2 Bb2 is legal for neither piece:
    # only Kb3 followed by Kb2 reads the whole line.
    game = parse("**1 Bb3 Kg8 2 Bb2**", "7k/8/8/8/2K5/8/2B5/8 w - - 0 1")
    assert [m.uci() for m in game.mainline_moves()] == ["c4b3", "h8g8", "b3b2"]


def test_resolve_lookalikes_keeps_the_printed_letter_when_both_fit() -> None:
    board = chess.Board("7k/8/8/8/2K5/8/2B5/8 w - - 0 1")
    assert resolve_lookalikes(board, ["Bb3"]) == [chess.Move.from_uci("c2b3")]


def test_latex_piece_is_found_by_legality() -> None:
    # Every piece written as a fraktur K: Rh1+ is the only reading that gives check.
    game = parse(r"**1 $\mathfrak{K}h1+$ $\mathfrak{K}g7$**", "7k/8/8/8/8/8/6K1/1R6 w - - 0 1")
    assert [m.uci() for m in game.mainline_moves()] == ["b1h1", "h8g7"]


def test_latex_promotion_is_found_by_legality() -> None:
    game = parse(r"**1 d8 $\mathfrak{K}$**", "8/3P4/8/8/8/8/k7/4K3 w - - 0 1")
    assert [m.uci() for m in game.mainline_moves()] == ["d7d8q"]


@pytest.mark.parametrize(
    "ocr",
    [
        r"$\mathbf{\text{K}}$ g6",
        r"$\mathbf{\text{K}}g6$",
        r"$\text{K}$g6",
        r"$\mathrm K$ g6",
        r"$ \mathbf{ \text{ K } } $  g6",
        r"\(\mathbf{K}\) g6",
        r"$♔$g6",
    ],
)
def test_latex_wrapped_piece_letter_is_the_piece(ocr: str) -> None:
    assert normalize_text(f"1 {ocr} and") == "1 Kg6 and"


def test_latex_wrapped_promotion_and_pawn() -> None:
    assert normalize_text(r"1 d8 $\mathbf{\text{Q}}$") == "1 d8=Q"
    assert normalize_text(r"1 d8=$\mathrm{N}$+") == "1 d8=N+"
    assert normalize_text(r"1 $\text{P}$ e4") == "1 e4"
    assert normalize_text(r"1 $\mathfrak{K}$ g6") == "1 Xg6"


def test_other_latex_is_left_alone() -> None:
    for text in (r"$\pm$", r"$\frac{1}{2}$", r"costs $5 and $6", r"$\mathbf{K}$ is"):
        assert normalize_text(text) == text.replace(r"$\mathbf{K}$", "K")


def test_main_line_inside_a_sentence_when_the_bold_is_lost() -> None:
    # Our own wording; the shape is a book's short example, with bold lost and LaTeX pieces.
    md = (
        r"A bishop of the wrong colour only draws: 1 $\mathbf{\text{K}}$ g6 "
        r"$\mathbf{\text{K}}$ h8 2 h6 $\mathbf{\text{K}}$ g8 3 h7+ (or 3 $\mathbf{\text{B}}$ d5+ "
        r"$\mathbf{\text{K}}$ h8) 3... $\mathbf{\text{K}}$ h8 4 $\mathbf{\text{K}}$ g5 and so on."
    )
    doc = infer_main_line(parse_markdown(md))
    game = parse_notation("6k1/8/8/6KP/4B3/8/8/8 w - - 0 1", doc).game
    assert [m.san() for m in game.mainline()] == ["Kg6", "Kh8", "h6", "Kg8", "h7+", "Kh8", "Kg5"]
    alt = list(game.mainline())[3].variations[1]  # after 2...Kg8: 3 h7+, or 3 Bd5+
    assert [alt.san(), *(m.san() for m in alt.mainline())] == ["Bd5+", "Kh8"]


def test_inline_main_line_stops_where_the_moves_stop() -> None:
    md = "Play goes 1 e4 e5 (1...c5 2 Nf3) and then 2 Nf3, or 1 d4."
    doc = infer_main_line(parse_markdown(md))
    assert doc.to_markdown() == "Play goes **1 e4 e5** (1...c5 2 Nf3) and then 2 Nf3, or 1 d4."


def test_nag_set_apart_from_its_move() -> None:
    assert normalize_text("7 Rg6 Rh8 ? and 8...Kd7 !") == "7 Rg6 Rh8? and 8...Kd7!"


def test_promotion_with_its_piece_lost_is_a_queen() -> None:
    game = parse("**1 d8 Kb3**", "8/3P4/8/8/8/8/k7/4K3 w - - 0 1")
    assert [m.uci() for m in game.mainline_moves()] == ["d7d8q", "a2b3"]


def lenient(md: str, fen: str = START) -> ParseResult:
    return parse_notation(fen, parse_markdown(md), strict=False)


def test_lenient_keeps_the_game_up_to_an_illegal_main_move() -> None:
    result = lenient("**1 e4 e5 2 Ke4 Nc6**\n\nA comment.\n\n**3 Nf3**")
    moves = [m.uci() for m in result.game.mainline_moves()]
    assert moves == ["e2e4", "e7e5"]
    [note] = result.notes
    assert note.kind == "illegalMove" and note.move == "2.Ke4"
    e5 = result.game.end()
    assert "Ke4" in " ".join(e5.comments) and "A comment." in " ".join(e5.comments)


def test_lenient_cuts_a_variation_at_its_illegal_move() -> None:
    result = lenient("**1 e4 e5**\n\nOr 1...c5 2 Nf3 Qxa1 3 d4 and Black is fine.\n\n**2 Nf3**")
    c5 = result.game.variations[0].variations[1]
    assert c5.san() == "c5"
    nf3 = c5.variations[0]
    assert nf3.san() == "Nf3" and not nf3.variations
    assert "Qxa1" in " ".join(nf3.comments)
    assert [n.kind for n in result.notes] == ["illegalMove"]
    assert [m.uci() for m in result.game.mainline_moves()] == ["e2e4", "e7e5", "g1f3"]


def test_lenient_keeps_an_unanchored_line_as_text() -> None:
    result = lenient("**1 e4 e5**\n\nNot 1...Ke3 which is impossible.\n\n**2 Nf3**")
    assert [n.kind for n in result.notes] == ["unanchoredLine"]
    assert [m.uci() for m in result.game.mainline_moves()] == ["e2e4", "e7e5", "g1f3"]
    e5 = result.game.variations[0].variations[0]
    assert "1...Ke3 which is impossible." in " ".join(e5.comments)


def test_lenient_without_moves_keeps_the_text() -> None:
    result = lenient("Smith – Jones\n\nWhite to play and win.")
    assert not result.game.variations
    assert result.game.headers["White"] == "Smith"
    assert [n.kind for n in result.notes] == ["noMainLine"]


def test_piece_left_outside_the_bold_is_rejoined() -> None:
    """LlamaParse bolds only the square: "**1** K**e2** K**d7** **2...**K**c7**"."""
    doc = parse_markdown("A draw after **1** K**e2** K**d7** **2 h4** K**c7** and so on.")
    assert [r.text for r in doc.paragraphs[0] if r.bold] == ["1 Ke2 Kd7 2 h4 Kc7"]
    doc = parse_markdown("**1 e4** **1...**N**f6**")
    assert [(r.text, r.bold) for r in doc.paragraphs[0]] == [("1 e4 1...Nf6", True)]


def test_bold_inside_brackets_is_an_alternative() -> None:
    g = parse("**1 e4 e5** (or 1...**c5 2 Nf3**) **2 Nf3**")
    assert [m.uci() for m in g.mainline_moves()] == ["e2e4", "e7e5", "g1f3"]
    after_e4 = g.variations[0]
    assert [v.san() for v in after_e4.variations] == ["e5", "c5"]


def test_made_up_piece_on_a_pawn_move_is_dropped() -> None:
    # "2 Kd6" is illegal (the rook checks along the 6th rank); the pawn move d6 blocks it.
    g = parse("**1...Rh6+ 2 Kd6**", "8/8/2K5/3P4/8/8/8/k6r b - - 0 1")
    assert [m.uci() for m in g.mainline_moves()] == ["h1h6", "d5d6"]


def test_king_read_as_rook_is_repaired() -> None:
    # The rook on c7 is pinned by the rook on c6, so "Rd7" can only be the king.
    g = parse("**1 Rc6 Rd7**", "2k5/2r5/4R3/2KP4/8/8/8/8 w - - 0 1")
    assert [m.uci() for m in g.mainline_moves()] == ["e6c6", "c8d7"]


@pytest.mark.parametrize(
    "printed",
    [
        "**1 e4 e5 2 ♘ f3**",
        "**1 e4 e5 2 ♘\nf3**",
        "**1 e4 e5 2 ♘** **f3**",
        "**1 e4 e5 2 ♘**\n**f3**",
    ],
)
def test_piece_set_apart_from_its_square(printed: str) -> None:
    assert [m.uci() for m in parse(printed).mainline_moves()] == ["e2e4", "e7e5", "g1f3"]


def test_times_sign_read_as_takes() -> None:
    game = parse("**1 e4 d5 2 e×d5 ♕×d5**")
    assert [m.uci() for m in game.mainline_moves()][-2:] == ["e4d5", "d8d5"]


def test_move_a_turn_early_is_a_threat_not_a_problem() -> None:
    """ "3 Bc4 (threatening 4 Qxf7#)": the move number skips Black's reply."""
    result = parse_notation(
        START,
        parse_markdown("**1 e4 e5 2 ♕h5 ♘c6 3 ♗c4** (threatening 4 ♕xf7#) **3...g6**"),
        strict=False,
    )
    assert not result.notes
    assert len(result.threats) == 1
    threat = result.threats[0]
    assert threat.node.san() == "Bc4"  # type: ignore[attr-defined]
    assert threat.move.uci() == "h5f7"
    assert [m.uci() for m in result.game.mainline_moves()][-1] == "g7g6"
    bc4 = result.game.end().parent
    assert bc4 is not None and "threatening 4 Qxf7#" in " ".join(bc4.comments)


def test_threat_inside_a_side_line() -> None:
    """ "3 Qf5 Bxf5 (otherwise 4 Qxf7+)": an alternative to Black's move that names White's
    next move without Black's reply; after the reply it can't be played."""
    result = parse_notation(
        START,
        parse_markdown("**1 e4 e5 2 ♕g4 d5** Also 3 ♕f5 ♗xf5 (otherwise 4 ♕xf7+) 4 exf5."),
        strict=False,
    )
    assert not result.notes
    assert [(t.node.san(), t.move.uci()) for t in result.threats] == [("Qf5", "f5f7")]  # type: ignore[attr-defined]


def test_names_joined_by_a_dash_without_spaces() -> None:
    game = parse("**Tal-Sveshnikov**\n\n*41st USSR Ch., Moscow 1973*\n\n**1 e4**")
    assert (game.headers["White"], game.headers["Black"]) == ("Tal", "Sveshnikov")
    assert game.headers["Date"] == "1973.??.??"


def test_text_after_the_game_ends_the_line_that_continued_it() -> None:
    """Commentary that plays on past the last bold move continues the game; a paragraph
    after it closes that line, not the last bold move."""
    game = parse("**1 e4 e5**, and now 2 ♘f3 ♘c6 wins.\n\nA famous game.")
    assert game.end().san() == "Nc6"  # type: ignore[attr-defined]
    assert game.end().comments[-1] == "A famous game."


def test_line_before_the_main_line_is_a_side_line_from_the_diagram() -> None:
    # Our own text: a line from the diagram position before the bold main line, with the
    # same first move number and side, is an alternative to the main line's first move.
    md = (
        "A – B\n\nSomewhere 2001\n\n"
        "The king should head for the centre. So 1 Kd4! holds after 1...Bf5 2 Ke5 Bg4 "
        "3 Kf6!, just in time. Instead the game went **1 Kd2? Bf5 2 Kc3 Bh3 0-1**."
    )
    result = parse_notation("8/7b/8/3B4/5p2/2K3k1/8/8 w - - 0 1", parse_markdown(md))
    game = result.game
    assert not result.notes
    assert game.headers["White"] == "A" and game.headers["Date"] == "2001.??.??"
    assert game.comments == ["The king should head for the centre."]
    assert tree(game) == [
        (
            "Kd2",
            [chess.pgn.NAG_MISTAKE],
            ["Instead the game went"],
            [],
            [("Bf5", [], [], [], [("Kc3", [], [], [], [("Bh3", [], [], [], [])])])],
        ),
        (
            "Kd4",
            [chess.pgn.NAG_GOOD_MOVE],
            ["So"],
            ["holds after"],
            [
                (
                    "Bf5",
                    [],
                    [],
                    [],
                    [
                        (
                            "Ke5",
                            [],
                            [],
                            [],
                            [
                                (
                                    "Bg4",
                                    [],
                                    [],
                                    [],
                                    [("Kf6", [chess.pgn.NAG_GOOD_MOVE], [], ["just in time."], [])],
                                )
                            ],
                        )
                    ],
                )
            ],
        ),
    ]


def test_intro_without_a_line_from_the_diagram_stays_text() -> None:
    # A later move named before the main line is not a line from the diagram: plain intro.
    md = "Here 3 Kf6 is the key idea. **1 Kd2? Bf5 2 Kc3 Bh3 0-1**"
    game = parse(md, "8/7b/8/3B4/5p2/2K3k1/8/8 w - - 0 1")
    assert [c.san() for c in game.variations] == ["Kd2"]
    assert game.comments == ["Here 3 Kf6 is the key idea."]


def test_moves_after_the_result_continue_the_game() -> None:
    # Our own text: a sample continuation printed after the result is playable from the
    # game's last move; a run that doesn't continue it stays text.
    game = parse("**1 e4 e5 2 ♘f3 1-0**, since 2...♘c6 3 ♗b5 follows. Not 5 d4 at once.")
    assert [n.san() for n in game.mainline()] == ["e4", "e5", "Nf3", "Nc6", "Bb5"]
    nf3 = game.variations[0].variations[0].variations[0]
    assert nf3.comments == ["since"]
    assert nf3.variations[0].variations[0].comments == ["follows. Not 5 d4 at once."]
    assert game.headers["Result"] == "1-0"
