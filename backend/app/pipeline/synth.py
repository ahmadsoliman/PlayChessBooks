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
