# SPDX-License-Identifier: GPL-3.0-or-later
"""A small born-digital chess book PDF for the book viewer's tests (M11-14).

Page 1: a chapter heading and intro, then a lesson (the public sample's own text) whose
notes run on to the top of page 2.
Page 2: the end of that lesson, then an exercise diagram with only a caption.
With a page count (book-long.pdf), plain text pages follow, so there is a book to scroll
through and to bookmark.

The text is real PDF text (Helvetica, bold main line), so pdf.js finds a text layer.
Needs reportlab, which is not a dependency of the app:

    uv run --with reportlab python -m scripts.make_book_pdf ../frontend/e2e/fixtures/book.pdf
    uv run --with reportlab python -m scripts.make_book_pdf \
        ../frontend/e2e/fixtures/book-long.pdf 12
"""

import io
import re
import sys
from pathlib import Path

from reportlab.lib.pagesizes import A4  # type: ignore[import-untyped]
from reportlab.lib.utils import ImageReader, simpleSplit  # type: ignore[import-untyped]
from reportlab.pdfgen import canvas  # type: ignore[import-untyped]

from app.pipeline.synth import render_diagram

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_MD = (ROOT / "tests" / "fixtures" / "bishop-vs-pawns.md").read_text()
SAMPLE_FEN = "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"
EXERCISE_FEN = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"
INTRO = (
    "A bishop can often hold back connected pawns on its own, as long as its king is "
    "close enough to help. These short examples show when it can and when it can't."
)
FIGURINES = {"♔": "K", "♕": "Q", "♖": "R", "♗": "B", "♘": "N"}

W, H = A4
MARGIN = 60
SIZE = 12
LEAD = 17


def _png(fen: str) -> ImageReader:
    buf = io.BytesIO()
    render_diagram(fen, square=40).save(buf, "PNG")
    buf.seek(0)
    return ImageReader(buf)


class Writer:
    def __init__(self, c: canvas.Canvas) -> None:
        self.c = c
        self.y = H - MARGIN

    def page(self) -> None:
        self.c.showPage()
        self.y = H - MARGIN

    def diagram(self, fen: str, label: str, side: str) -> None:
        side_pt = 200
        x = (W - side_pt) / 2
        self.y -= side_pt
        self.c.drawImage(_png(fen), x, self.y, side_pt, side_pt)
        self.c.setFont("Helvetica-Oblique", 11)
        self.c.drawRightString(x - 10, self.y + side_pt - 20, label)
        self.c.drawRightString(x - 10, self.y + side_pt - 36, side)
        self.y -= 10

    def paragraph(self, text: str, bold: bool, indent: float = 12) -> None:
        font = "Helvetica-Bold" if bold else "Helvetica"
        lines = simpleSplit(text, font, SIZE, W - 2 * MARGIN - indent)
        for i, line in enumerate(lines):
            if self.y - LEAD < MARGIN:
                self.page()
            self.y -= LEAD
            self.c.setFont(font, SIZE)
            self.c.drawString(MARGIN + (indent if i == 0 else 0), self.y, line)


def make(out: Path, pages: int = 2) -> None:
    c = canvas.Canvas(str(out), pagesize=A4)
    c.setTitle("Endgame Studies (sample)" if pages <= 2 else "Endgame Studies (long sample)")
    w = Writer(c)
    c.setFont("Helvetica-Bold", 22)
    w.y -= 22
    c.drawString(MARGIN, w.y, "Chapter 2: Bishop against pawns")
    w.y -= 14
    for _ in range(6):
        w.paragraph(INTRO, False)
    w.y -= LEAD
    w.diagram(SAMPLE_FEN, "25c", "B")
    for para in re.split(r"\n\s*\n", SAMPLE_MD.strip()):
        if para.strip() == "25c":
            continue  # the label is printed beside the diagram
        bold = para.startswith("**")
        text = para.replace("**", "").replace("*", "")
        for glyph, letter in FIGURINES.items():
            text = text.replace(glyph, letter)
        w.paragraph(text, bold)
        if w.c.getPageNumber() > 2:
            break
    w.y -= 2 * LEAD
    if w.y < 300:
        w.page()
    w.diagram(EXERCISE_FEN, "Ex. 1", "W")
    w.paragraph("White to play and win.", False, indent=0)
    for n in range(3, pages + 1):
        w.page()
        c.setFont("Helvetica-Bold", 16)
        w.y -= 16
        c.drawString(MARGIN, w.y, f"Notes, page {n}")
        w.y -= 8
        for _ in range(4):
            w.paragraph(INTRO, False)
    c.showPage()
    c.save()


if __name__ == "__main__":
    make(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 2)
