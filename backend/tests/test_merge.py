# SPDX-License-Identifier: GPL-3.0-or-later
"""Combining two readings of a page (notation/merge.py), on the public sample page."""

from pathlib import Path

from app.notation.merge import from_words, merge_readings, score, to_words
from app.notation.tree import parse_notation
from app.text.normalized import parse_markdown
from tests.test_notation import SAMPLE_FEN, pgn, tree

FIXTURES = Path(__file__).parent / "fixtures"
PAGE = (FIXTURES / "bishop-vs-pawns.md").read_text()
EXPECTED = pgn((FIXTURES / "bishop-vs-pawns.pgn").read_text())


def misread(*swaps: tuple[str, str]) -> str:
    text = PAGE
    for old, new in swaps:
        assert text.count(old) == 1, old
        text = text.replace(old, new)
    return text


def notes(md: str) -> int:
    return len(parse_notation(SAMPLE_FEN, parse_markdown(md), strict=False).notes)


def test_words_round_trip() -> None:
    doc = parse_markdown(PAGE)
    again = from_words(to_words(doc))
    assert tree(parse_notation(SAMPLE_FEN, again).game) == tree(EXPECTED)


def test_each_reading_fixes_the_other() -> None:
    # Each reader misreads a different move; neither reading is clean on its own.
    a = misread(("**6 g5! ♗c2", "**6 g6! ♗c2"), ("5...♗e4! stopping", "5...♗h2! stopping"))
    b = misread(("13 f6 ♔g6", "13 ♔f6 ♔g6"), ("2...♗f3 3", "2...♗f8 3"))
    assert notes(a) and notes(b)
    for base, other in ((a, b), (b, a)):
        merged = merge_readings(SAMPLE_FEN, parse_markdown(base), parse_markdown(other))
        got = parse_notation(SAMPLE_FEN, merged)  # strict: raises on any unreadable move
        assert tree(got.game) == tree(EXPECTED)


def test_a_fix_from_a_reading_without_bold() -> None:
    # The second reader lost all bold, but reads the move that the first one got wrong.
    a = misread(("**6 g5! ♗c2", "**6 g6! ♗c2"))
    b = PAGE.replace("**", "")
    merged = merge_readings(SAMPLE_FEN, parse_markdown(a), parse_markdown(b))
    assert tree(parse_notation(SAMPLE_FEN, merged).game) == tree(EXPECTED)


def test_a_clean_reading_is_left_alone() -> None:
    base = parse_markdown(PAGE)
    other = parse_markdown(misread(("**6 g5! ♗c2", "**6 g6! ♗c2")))
    assert merge_readings(SAMPLE_FEN, base, other) is base


def test_dropping_bold_is_not_a_fix() -> None:
    # Unbolding the misread move would remove its note but lose the rest of the main line.
    a = parse_markdown(misread(("**6 g5! ♗c2", "**6 g6! ♗c2")))
    b = parse_markdown(misread(("**6 g5! ♗c2", "6 g6! **♗c2")))
    merged = merge_readings(SAMPLE_FEN, a, b)
    assert score(SAMPLE_FEN, merged).notes == 1
    main = parse_notation(SAMPLE_FEN, merged, strict=False).game.mainline_moves()
    assert len(list(main)) >= len(
        list(parse_notation(SAMPLE_FEN, a, strict=False).game.mainline_moves())
    )


def test_a_legal_misread_taken_from_a_reader_that_reads_moves_better() -> None:
    # "12...Ba2" is legal too, so the first reading has no note; the second has the right
    # move but lost all bold. Its moves are trusted, the first reading's bold kept.
    a = parse_markdown(misread(("12 ♔e7 ♗b3", "12 ♔e7 ♗a2")))
    assert notes(misread(("12 ♔e7 ♗b3", "12 ♔e7 ♗a2"))) == 0
    b = parse_markdown(PAGE.replace("**", ""))
    assert merge_readings(SAMPLE_FEN, a, b) is a  # not trusted: nothing to fix
    merged = merge_readings(SAMPLE_FEN, a, b, trust_other_moves=True)
    assert tree(parse_notation(SAMPLE_FEN, merged).game) == tree(EXPECTED)


def test_taken_moves_keep_the_first_readings_punctuation() -> None:
    from app.notation.merge import _with_punctuation

    assert _with_punctuation("Bc4", "Bc4.") == "Bc4."
    assert _with_punctuation("Bd1", "(Kd1),") == "(Bd1),"
    assert _with_punctuation("Bd1!", "Kd1),") == "Bd1!),"
