# SPDX-License-Identifier: GPL-3.0-or-later
"""Synthetic book pages for tests and model training (tasks M3-13, M4-09).

Renders a diagram in the style of printed chess books (hatched dark squares, figurine
pieces), an optional side marker and lines of text, so the pipeline can be tested without
copyrighted book pages.
"""

from pathlib import Path

import chess
from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerif.ttf",
    "/Library/Fonts/Arial Unicode.ttf",
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
]
GLYPHS = {
    "K": "♔", "Q": "♕", "R": "♖", "B": "♗", "N": "♘", "P": "♙",
    "k": "♚", "q": "♛", "r": "♜", "b": "♝", "n": "♞", "p": "♟",
}  # fmt: skip


def font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size)


def _hatch_tile(square: int) -> Image.Image:
    tile = Image.new("RGB", (square, square), "white")
    d = ImageDraw.Draw(tile)
    for i in range(-square, 2 * square, 5):
        d.line([(i, 0), (i - square, square)], fill="black", width=1)
    return tile


def render_diagram(fen: str, square: int = 60, style: str = "hatched") -> Image.Image:
    board = chess.Board(fen)
    border = 3
    size = square * 8 + border * 2
    img = Image.new("RGB", (size, size), "white")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, size - 1, size - 1], outline="black", width=border)
    f = font(int(square * 0.8))
    for rank in range(8):
        for file in range(8):
            x0 = border + file * square
            y0 = border + (7 - rank) * square
            if (rank + file) % 2 == 0:  # dark square (a1 is dark)
                if style == "hatched":
                    img.paste(_hatch_tile(square), (x0, y0))
                else:
                    d.rectangle([x0, y0, x0 + square, y0 + square], fill=(150, 150, 150))
            piece = board.piece_at(chess.square(file, rank))
            if piece:
                glyph = GLYPHS[piece.symbol()]
                # White backing so hatching does not run through the piece.
                d.text((x0 + square / 2, y0 + square / 2), "♟", font=f, anchor="mm", fill="white")
                d.text((x0 + square / 2, y0 + square / 2), glyph, font=f, anchor="mm", fill="black")
    return img


def render_page(
    fen: str,
    marker: str | None = "B",
    label: str | None = "25c",
    lines: list[str] | None = None,
    width: int = 700,
) -> Image.Image:
    diagram = render_diagram(fen)
    lines = lines or ["Nakamura - Hillarp Persson", "1...Ke7 2 Kg5? Kf7 3 g4 Bf3"]
    line_h = 34
    height = 40 + diagram.height + 30 + line_h * len(lines) + 40
    page = Image.new("RGB", (width, height), "white")
    x = (width - diagram.width) // 2
    page.paste(diagram, (x, 40))
    d = ImageDraw.Draw(page)
    f = font(24)
    if label:
        d.text((x - 20, 70), label, font=f, anchor="ra", fill="black")
    if marker:
        d.text((x - 20, 110), marker, font=f, anchor="ra", fill="black")
    y = 40 + diagram.height + 30
    for line in lines:
        d.text((40, y), line, font=f, fill="black")
        y += line_h
    return page


# Our own text for synthetic lessons (book text is copyrighted).
SAMPLE_LINES = [
    "Smith - Jones, Club Ch 2024",
    "The white king is closer to the pawns.",
    "1...Ke7 2 Kg5 Kf7 3 g4 Bf3",
    "Black keeps the pawns under control.",
    "4 h5 Be4 5 Kf4 Bd3 6 g5",
]


def render_book_page(
    fens: list[str],
    columns: int = 1,
    lines_per_lesson: int = 5,
    width: int = 1240,
    height: int = 1754,
    square: int = 34,
    heading: str | None = None,
    lead_lines: int = 0,
) -> tuple[Image.Image, list[tuple[int, int, int, int]]]:
    """A book page (A4 at 150 dpi by default) with one lesson per FEN: a diagram with its
    label and side marker, then `lines_per_lesson` lines of text below it, flowing down the
    columns. Returns the page and the expected box of each lesson's diagram."""
    page = Image.new("RGB", (width, height), "white")
    d = ImageDraw.Draw(page)
    f = font(22)
    big = font(40)
    margin = 90
    gap = 60
    col_w = (width - 2 * margin - gap * (columns - 1)) // columns
    line_h = 32
    col = 0
    y = margin
    if heading:
        d.text((margin, y), heading, font=big, fill="black")
        y += 80
    for i in range(lead_lines):
        d.text((margin, y), f"End of the previous lesson, line {i + 1}.", font=f, fill="black")
        y += line_h
    if lead_lines:
        y += line_h
    boxes = []
    for n, fen in enumerate(fens):
        diagram = render_diagram(fen, square=square)
        need = diagram.height + 20 + line_h * min(lines_per_lesson, 2)
        if y + need > height - margin:
            col += 1
            y = margin
            if col >= columns:
                break
        x_col = margin + col * (col_w + gap)
        x = x_col + (col_w - diagram.width) // 2
        page.paste(diagram, (x, y))
        boxes.append((x, y, x + diagram.width, y + diagram.height))
        d.text((x - 12, y + 20), f"{n + 1}a", font=f, anchor="ra", fill="black")
        d.text((x - 12, y + 52), "W" if " w " in fen else "B", font=f, anchor="ra", fill="black")
        y += diagram.height + 20
        for k in range(lines_per_lesson):
            if y + line_h > height - margin:
                col += 1
                y = margin
                if col >= columns:
                    break
                x_col = margin + col * (col_w + gap)
            d.text((x_col, y), SAMPLE_LINES[k % len(SAMPLE_LINES)], font=f, fill="black")
            y += line_h
        y += line_h
    return page, boxes
