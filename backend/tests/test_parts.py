# SPDX-License-Identifier: GPL-3.0-or-later
"""A lesson read in parts and joined (docs/split-lessons.md, step 2)."""

import json
import re
from pathlib import Path

import pytest

from app.notation.tree import parse_notation
from app.styles import STYLES
from app.text.normalized import parse_markdown
from app.text.parts import join_parts

FIXTURES = Path(__file__).parent / "fixtures"
SAMPLE_FEN = "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"
SAMPLE_MD = (FIXTURES / "bishop-vs-pawns.md").read_text()


def pgn(markdown: str) -> str:
    doc = STYLES["figurine-wb"].normalize(parse_markdown(markdown))
    parsed = parse_notation(SAMPLE_FEN, doc, strict=False)
    assert not parsed.notes
    return str(parsed.game.mainline_moves()) + " " + str(parsed.game)


def test_joining_puts_back_words_sentences_and_paragraphs() -> None:
    assert join_parts(["the ex-", "change loses."]) == "the exchange loses."
    assert join_parts(["and after 10 fxg5 he", "continued"]) == "and after 10 fxg5 he\ncontinued"
    assert join_parts(["the game.", "**14 0-0** Nothing"]) == "the game.\n\n**14 0-0** Nothing"
    assert join_parts(["3 Bxg4.", "If instead 1...g3"]) == "3 Bxg4.\nIf instead 1...g3"
    assert join_parts(["", "only this", "  "]) == "only this"
    # A capital after a cut that isn't a sentence end stays in the paragraph.
    assert join_parts(["White has both 20", "Rg5"]) == "White has both 20\nRg5"


@pytest.mark.parametrize(
    "cut",
    [
        "(2...♗f7+ 3 ♔g7 ",  # inside a bracketed side line
        "Black must hurry. ",  # between sentences
        "for Black.\n\n",  # between paragraphs, before a main-line move
        "7 h6+ ",  # inside the bold main line
    ],
)
def test_a_page_cut_in_two_reads_like_the_whole_page(cut: str) -> None:
    at = SAMPLE_MD.index(cut) + len(cut)
    first, second = SAMPLE_MD[:at], SAMPLE_MD[at:]
    if first.rstrip().endswith("h6+"):  # a reader closes the bold on each part
        first, second = first.rstrip() + "**", "**" + second
    assert pgn(join_parts([first, second])) == pgn(SAMPLE_MD)


def test_a_word_split_over_the_break() -> None:
    md = SAMPLE_MD.replace("advanced.", "ad-\n\nvanced.")
    at = md.index("ad-") + 3
    joined = join_parts([md[:at], md[at:].lstrip()])
    assert "advanced." in joined
    assert pgn(joined) == pgn(SAMPLE_MD)


PAGES = Path(__file__).parents[2] / "fixtures-private" / "pages"
ANSWERS = (
    json.loads((PAGES / "answers.json").read_text()) if (PAGES / "answers.json").exists() else {}
)
HAND = sorted(n for n in ANSWERS if (PAGES / n).with_suffix(".md").exists())


@pytest.mark.skipif(not HAND, reason="fixtures-private/pages missing")
@pytest.mark.parametrize("name", HAND)
@pytest.mark.parametrize("where", ["word", "sentence"])
def test_real_pages_cut_in_two_read_like_the_whole_page(name: str, where: str) -> None:
    """Each hand-checked real page, cut in the middle as if the text went on in the next
    column, joins back into the same move tree and comments."""
    md = (PAGES / name).with_suffix(".md").read_text()
    fen = ANSWERS[name]
    mid = len(md) // 2
    # The first sentence end (or, for "word", space) after the middle, outside bold.
    gap = re.compile(r"[.!?]\s" if where == "sentence" else r"\s")
    cuts = [m.end() for m in gap.finditer(md) if not md[: m.start()].count("**") % 2]
    at = min((c for c in cuts if c >= mid), default=max(cuts))
    assert 0 < at < len(md)

    def read(text: str) -> str:
        doc = STYLES["figurine-wb"].normalize(parse_markdown(text))
        return str(parse_notation(fen, doc, strict=False).game)

    assert read(join_parts([md[:at], md[at:]])) == read(md)


def test_caption_under_the_diagram_ends_a_paragraph() -> None:
    assert (
        join_parts(["**Tal-Sveshnikov**\n\n*41st USSR Ch., Moscow 1973*", "Objectively speaking"])
        == "**Tal-Sveshnikov**\n\n*41st USSR Ch., Moscow 1973*\n\nObjectively speaking"
    )
    assert join_parts(["Moscow 1973", "White to move"]) == "Moscow 1973\n\nWhite to move"
