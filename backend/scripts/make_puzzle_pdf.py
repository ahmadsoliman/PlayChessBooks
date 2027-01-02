# SPDX-License-Identifier: GPL-3.0-or-later
"""A small born-digital puzzle book PDF for the puzzle mode's tests (docs/puzzles.md).

Page 1: four numbered puzzles, two by two, each with its task under it. The first has its
answer under the task; the others' answers are on page 2.
Page 2: "Solutions", the answers by number: "(2) 1.Qb8#". Puzzle 4 has none, for the engine.

The positions are made up for this file. Needs reportlab, like make_book_pdf:

    uv run --with reportlab python -m scripts.make_puzzle_pdf ../frontend/e2e/fixtures/puzzles.pdf

It prints each puzzle's border and board box in page fractions, for the test's mocked API.
"""

import io
import sys
from pathlib import Path

from reportlab.lib.pagesizes import A4  # type: ignore[import-untyped]
from reportlab.lib.utils import ImageReader  # type: ignore[import-untyped]
from reportlab.pdfgen import canvas  # type: ignore[import-untyped]

from app.pipeline.synth import render_diagram

# Number, position, task, answer printed under it (or None).
PUZZLES = [
    ("1", "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "White to play", "1.Rd8#"),
    ("2", "6k1/5ppp/8/8/8/8/6PP/1Q4K1 w - - 0 1", "White to play", None),
    ("3", "3r2k1/8/8/8/8/8/5PPP/6K1 b - - 0 1", "Black to play", None),
    ("4", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "White to play", None),
]
SOLUTIONS = ["(2) 1.Qb8#", "(3) 1...Rd1#"]

W, H = A4
BOARD = 170
COLS = (70, 320)
ROWS = (H - 110, H - 430)  # the top of each row's number line


def _png(fen: str) -> ImageReader:
    buf = io.BytesIO()
    render_diagram(fen, square=40).save(buf, "PNG")
    buf.seek(0)
    return ImageReader(buf)


def _fractions(box: tuple[float, float, float, float]) -> list[float]:
    """A box in PDF points (left, top, right, bottom) in page fractions, top down."""
    x0, y0, x1, y1 = box
    return [round(v, 4) for v in (x0 / W, 1 - y0 / H, x1 / W, 1 - y1 / H)]


def make(out: Path) -> None:
    c = canvas.Canvas(str(out), pagesize=A4)
    c.setTitle("Mates in One (sample)")
    c.setFont("Helvetica-Bold", 20)
    c.drawString(70, H - 70, "Chapter 3: Mates in one")
    for i, (number, fen, task, answer) in enumerate(PUZZLES):
        x = COLS[i % 2]
        top = ROWS[i // 2]
        c.setFont("Helvetica-Bold", 13)
        c.drawCentredString(x + BOARD / 2, top, number)
        board_top = top - 10
        c.drawImage(_png(fen), x, board_top - BOARD, BOARD, BOARD)
        c.setFont("Helvetica", 12)
        c.drawCentredString(x + BOARD / 2, board_top - BOARD - 18, task)
        if answer:
            c.drawCentredString(x + BOARD / 2, board_top - BOARD - 36, answer)
        bottom = board_top - BOARD - (44 if answer else 26)
        border = (x - 8, top + 16, x + BOARD + 8, bottom)
        board = (x, board_top, x + BOARD, board_top - BOARD)
        print(f"puzzle {number}: border", _fractions(border), "board", _fractions(board))
    c.showPage()
    c.setFont("Helvetica-Bold", 18)
    c.drawString(70, H - 70, "Solutions")
    c.setFont("Helvetica", 12)
    for n, line in enumerate(SOLUTIONS):
        c.drawString(70, H - 100 - 18 * n, line)
    c.showPage()
    c.save()


if __name__ == "__main__":
    make(Path(sys.argv[1]))
