# SPDX-License-Identifier: GPL-3.0-or-later
"""Book pages for tests, with the text that a PDF's own layer would give for them."""

from PIL import Image, ImageDraw

from app.pipeline.regions import TextItem
from app.pipeline.synth import render_diagram

W, H, MARGIN, GUTTER = 1100, 1600, 100, 30
SIZE, STEP = 18, 24  # the height of a line, and from one line to the next
CHAR = 9  # the width of a letter

NOTES = "the notes to this game say what each side wants and why a move is good or bad"


def words(
    text: str, y: int, x: int = MARGIN, *, centre: bool = False, middle: int | None = None
) -> TextItem:
    """One line of text at height `y`, from `x` or centred (on the page, or on `middle`)."""
    width = CHAR * len(text)
    if centre or middle is not None:
        x = (middle or W // 2) - width // 2
    return TextItem(text, (x, y, x + width, y + SIZE), SIZE)


def book_page(
    columns: list[list[tuple[str, str]]], *, across: tuple[int, str] | None = None
) -> tuple[Image.Image, list[TextItem], list[tuple[int, int, int, int]]]:
    """A page of columns, each a list of pieces: ("text", a line), ("lines", how many lines of
    notes), ("title", a centred line after a blank one), ("board", a FEN), ("to", a height).
    `across`: a title over all columns at a height, one line or more.
    Returns the page, its text and its boards."""
    n = len(columns)
    col_w = (W - 2 * MARGIN - (n - 1) * GUTTER) // n
    page = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(page)
    items: list[TextItem] = []
    boards: list[tuple[int, int, int, int]] = []

    def line(text: str, y: int, x0: int, width: int) -> None:
        """Drawn as a row of blocks, each a word."""
        at = x0
        end = x0 + width
        for word in text.split(" "):
            w = CHAR * len(word)
            if at + 2 < end:
                d.rectangle((at, y + 2, min(at + w, end) - 1, y + SIZE - 3), fill="black")
            at += w + CHAR
        items.append(TextItem(text, (x0, y, end, y + SIZE), SIZE))

    for c, pieces in enumerate(columns):
        x0 = MARGIN + c * (col_w + GUTTER)
        room = col_w // CHAR
        y = MARGIN
        for kind, arg in pieces:
            if kind == "text":
                line(arg, y, x0, CHAR * len(arg))
                y += STEP
            elif kind == "lines":
                notes = NOTES.split()
                for k in range(int(arg)):
                    # Each line starts at another word, so no blank stretch runs down the page.
                    text = " ".join((notes[(5 * k + c) % len(notes) :] + notes) * 2)[:room]
                    line(text, y, x0, CHAR * room)
                    y += STEP
            elif kind == "title":
                y += STEP
                width = CHAR * len(arg)
                line(arg, y, x0 + (col_w - width) // 2, width)
                y += STEP
            elif kind == "board":
                y += 16
                diagram = render_diagram(arg, square=34)
                x = x0 + (col_w - diagram.width) // 2
                page.paste(diagram, (x, y))
                boards.append((x, y, x + diagram.width, y + diagram.height))
                y += diagram.height + 20
            else:
                y = int(arg)
    if across:
        y, title = across
        for text in title.split("\n"):
            line(text, y, (W - CHAR * len(text)) // 2, CHAR * len(text))
            y += STEP
    return page, items, boards
