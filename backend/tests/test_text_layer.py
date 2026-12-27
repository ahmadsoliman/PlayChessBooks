# SPDX-License-Identifier: GPL-3.0-or-later
"""A PDF's own text as a text source (M11-15)."""

import re
from pathlib import Path

from app.text.normalized import parse_markdown
from app.text.text_layer import LayerItem, item_text, read_text_layer, text_layer_markdown

FIXTURES = Path(__file__).parent / "fixtures"
SAMPLE_MD = (FIXTURES / "bishop-vs-pawns.md").read_text()
LETTERS = {"♔": "K", "♕": "Q", "♖": "R", "♗": "B", "♘": "N"}


def layout_markdown(md: str, words_per_line: int = 7, part: int = 0) -> list[LayerItem]:
    """Lay markdown out the way pdf.js reports a printed page: one run per word, figurines
    as single letters in a figurine font, bold from the font name, first lines indented."""
    items: list[LayerItem] = []
    y = 0.0
    size = 10.0
    for para in re.split(r"\n\s*\n", md.strip()):
        bold = para.startswith("**")
        words = para.replace("**", "").replace("*", "").split()
        for i in range(0, len(words), words_per_line):
            x = 15.0 if i == 0 else 0.0
            for word in words[i : i + words_per_line]:
                font = "ABCDEF+Times-Bold" if bold else "ABCDEF+Times-Roman"
                for ch in re.findall(r"[♔♕♖♗♘]|[^♔♕♖♗♘]+", word):
                    fig = ch in LETTERS
                    w = 6.0 * len(ch)
                    items.append(
                        LayerItem(
                            text=LETTERS.get(ch, ch),
                            x0=x,
                            y0=y,
                            x1=x + w,
                            y1=y + size,
                            size=size,
                            bold=False,
                            font="FigurineCB-Bold"
                            if fig and bold
                            else "FigurineCB"
                            if fig
                            else font,
                            part=part,
                        )
                    )
                    x += w
                x += 4.0
            y += size * 1.2
    return items


def squash(s: str) -> str:
    return " ".join(s.split())


def test_text_layer_reads_like_the_transcription() -> None:
    got = read_text_layer(layout_markdown(SAMPLE_MD))
    want = parse_markdown(SAMPLE_MD)
    assert squash(got.plain()) == squash(want.plain())
    # Bold survives: the main line moves are bold runs.
    bold = [r.text.strip() for p in got.paragraphs for r in p if r.bold]
    assert "1...Ke7" in bold and "2 Kg5?" in bold


def test_paragraphs_from_indents_and_short_lines() -> None:
    text = "First paragraph that is long enough.\n\nSecond one."
    md = text_layer_markdown(layout_markdown(text, words_per_line=4))
    assert md.split("\n\n") == ["First paragraph that is\nlong enough.", "Second one."]


def test_runs_are_ordered_by_part_then_line() -> None:
    first = layout_markdown("**1 Ne2**\n\nHeading for c3.")
    second = layout_markdown("And then d5.", part=1)
    md = text_layer_markdown(second + first)
    assert md.index("1 Ne2") < md.index("Heading") < md.index("And then")


def test_figurine_fonts() -> None:
    def item(text: str, font: str) -> LayerItem:
        return LayerItem(text=text, x0=0, y0=0, x1=5, y1=10, size=10, font=font)

    assert item_text(item("", "ChessMerida")) == "X"  # private use → unknown piece
    assert item_text(item("n", "FigurineCB")) == "N"
    assert item_text(item("n", "Times-Roman")) == "n"


def test_empty_layer() -> None:
    assert read_text_layer([]).paragraphs == []


def test_justified_text_splits_paragraphs_at_short_lines() -> None:
    def line(text: str, y: float, x1: float) -> LayerItem:
        return LayerItem(text=text, x0=0, y0=y, x1=x1, y1=y + 10, size=10, font="Times")

    items = [
        line("A full line of justified text that", 0, 200),
        line("ends short.", 12, 60),
        line("Next paragraph starts flush left and", 24, 200),
        line("fills the line again across the", 36, 200),
        line("column.", 48, 40),
    ]
    paras = text_layer_markdown(items).split("\n\n")
    assert len(paras) == 2 and paras[1].startswith("Next paragraph")


def _run(text: str, x: float, y: float, bold: bool = False, font: str = "Serif") -> LayerItem:
    return LayerItem(
        text=text, x0=x, y0=y, x1=x + 5 * len(text), y1=y + 10, size=10, bold=bold, font=font
    )


def test_a_figurine_has_the_weight_of_its_move() -> None:
    """Digital books often take the figurines from a font that has no bold."""
    bold = [
        _run("18…", 0, 0, True),
        _run("♕", 15, 0),
        _run("xa1+ 19.", 20, 0, True),
        _run(" ", 60, 0, True),
        _run("♔", 65, 0),
        _run("e2", 70, 0, True),
    ]
    assert text_layer_markdown(bold) == "**18…♕xa1+ 19. ♔e2**"
    promotion = [_run("13. d8=", 0, 0, True), _run("♕", 35, 0), _run("+", 40, 0, True)]
    assert text_layer_markdown(promotion) == "**13. d8=♕+**"
    plain = [_run("After ", 0, 0), _run("♕", 30, 0, True), _run("d2 wins.", 35, 0)]
    assert text_layer_markdown(plain) == "After ♕d2 wins."
    alone = [_run("the", 0, 0, True), _run("♕", 20, 0), _run("moves", 30, 0, True)]
    assert text_layer_markdown(alone) == "**the** ♕ **moves**"


def test_the_letters_under_the_board_are_not_text() -> None:
    files = [_run(c, 20.0 * i, 0) for i, c in enumerate("abcdefgh")]
    assert text_layer_markdown([*files, _run("A plan.", 0, 20)]) == "A plan."


def test_the_caption_is_a_paragraph_of_its_own() -> None:
    layer = [
        _run("An example. After 12…b6, White", 40, 0),
        _run("to move.", 60, 12),
        _run("White stands better here.", 0, 24),
    ]
    want = "An example. After 12…b6, White\nto move.\n\nWhite stands better here."
    assert text_layer_markdown(layer) == want
