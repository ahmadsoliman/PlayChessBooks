# SPDX-License-Identifier: GPL-3.0-or-later
"""A PDF's own text as a text source (PRD §24.5): text runs → normalized text, no OCR.

The browser sends the runs pdf.js found inside a lesson region. They are put back into
lines and paragraphs here, written as markdown (bold kept) and read with the same
`parse_markdown` as OCR output, so both sources give the notation parser the same input.
"""

from __future__ import annotations

import re
from statistics import median

from pydantic import BaseModel, Field

from app.text.caption import MAX_PARTS, caption_length
from app.text.normalized import UNKNOWN_PIECE, NormalizedText, parse_markdown

# Fonts that draw pieces as figurines. Their letters usually come out as K Q R B N; some
# books' fonts give private-use characters, which become the unknown piece.
FIGURINE_FONT = re.compile(r"figurine|chess|merida|diagram|skak|alpha|leipzig|linares", re.I)
BOLD_FONT = re.compile(r"bold|black|heavy|semibold|demi|[-,]bd\b|\bbd\b", re.I)
_PRIVATE_USE = re.compile(r"[-]")
_PIECES = re.compile("[♔-♟]+")
_SQUARE_NEXT = re.compile(r"\s*[a-h1-8]?[x×]?[a-h][1-8]")  # what follows a move's piece letter
_FIGURINE_LETTERS = {"k": "K", "q": "Q", "r": "R", "b": "B", "n": "N"}


class LayerItem(BaseModel):
    """One text run, in any units as long as they are the same for all runs of a region.
    `part` is the region box it came from (0 = the box with the diagram)."""

    text: str = Field(max_length=2000)
    x0: float
    y0: float
    x1: float
    y1: float
    size: float = Field(gt=0)
    bold: bool = False
    font: str = Field(default="", max_length=200)
    part: int = 0


def item_text(item: LayerItem) -> str:
    text = item.text
    if item.font and FIGURINE_FONT.search(item.font):
        text = _PRIVATE_USE.sub(UNKNOWN_PIECE, text)
        if len(text.strip()) == 1:
            text = _FIGURINE_LETTERS.get(text, text)
    return text


def _is_bold(item: LayerItem) -> bool:
    return item.bold or bool(item.font and BOLD_FONT.search(item.font))


def _is_piece(item: LayerItem) -> bool:
    """A run that is only a figurine: "♕", or "Q" in a figurine font."""
    text = item.text.strip()
    if item.font and FIGURINE_FONT.search(item.font):
        return len(text) == 1
    return bool(_PIECES.fullmatch(text))


def _touch(a: LayerItem, b: LayerItem) -> bool:
    return b.x0 - a.x1 <= 0.5 * a.size


def _weights(line: list[LayerItem]) -> list[bool]:
    """Which runs of a line are bold. A figurine has the weight of the move it is part of
    ("**18...**♕**xa1**"): most fonts have no bold figurines, so its own says nothing."""
    bold = [_is_bold(it) for it in line]
    for n, it in enumerate(line):
        if not _is_piece(it):
            continue
        before = line[n - 1] if n else None
        after = line[n + 1] if n + 1 < len(line) else None
        if before is not None and before.text.endswith("=") and _touch(before, it):
            bold[n] = bold[n - 1]  # a promotion: "d8=♕"
        elif after is not None and _SQUARE_NEXT.match(after.text) and _touch(it, after):
            bold[n] = bold[n + 1]
    return bold


def _is_file_letters(line: list[LayerItem]) -> bool:
    """The letters a to h printed under a diagram."""
    return "".join("".join(it.text.split()) for it in line) in ("abcdefgh", "hgfedcba")


def _lines(items: list[LayerItem]) -> list[list[LayerItem]]:
    """Runs grouped into lines: same part, vertical centres within half a font size."""
    ordered = sorted(items, key=lambda i: (i.part, (i.y0 + i.y1) / 2, i.x0))
    lines: list[list[LayerItem]] = []
    for it in ordered:
        mid = (it.y0 + it.y1) / 2
        if lines:
            last = lines[-1]
            last_mid = median((i.y0 + i.y1) / 2 for i in last)
            if last[0].part == it.part and abs(mid - last_mid) < 0.5 * max(it.size, 1e-6):
                last.append(it)
                continue
        lines.append([it])
    for line in lines:
        line.sort(key=lambda i: i.x0)
    return lines


def _line_markdown(line: list[LayerItem]) -> str:
    runs: list[tuple[bool, str]] = []  # neighbours with the same weight merged
    prev: LayerItem | None = None
    for it, heavy in zip(line, _weights(line), strict=True):
        text = item_text(it)
        if not text:
            continue
        if prev is not None and it.x0 - prev.x1 > 0.15 * it.size and not text.startswith(" "):
            text = " " + text
        # Spaces take the weight of the run before them, so they don't split a bold run.
        bold = heavy if text.strip() else bool(runs and runs[-1][0])
        if runs and runs[-1][0] == bold:
            runs[-1] = (bold, runs[-1][1] + text)
        else:
            runs.append((bold, text))
        prev = it
    out = ""
    for bold, t in runs:
        if bold and t.strip():
            core = t.strip()
            lead = t[: len(t) - len(t.lstrip())]
            trail = t[len(t.rstrip()) :]
            out += f"{lead}**{core}**{trail}"
        else:
            out += t
    return out.strip()


def text_layer_markdown(items: list[LayerItem]) -> str:
    """Markdown for the runs: paragraphs from indents, short lines and wide gaps; bold kept."""
    lines = [
        ln for ln in _lines(items) if any(i.text.strip() for i in ln) and not _is_file_letters(ln)
    ]
    if not lines:
        return ""
    size = median(i.size for ln in lines for i in ln)
    left = {
        p: min(ln[0].x0 for ln in lines if ln[0].part == p) for p in {ln[0].part for ln in lines}
    }
    right = {p: max(ln[-1].x1 for ln in lines if ln[0].part == p) for p in left}
    # Most lines of justified text reach the right edge; ragged text has no such signal.
    justified = {
        p: sum(ln[-1].x1 >= right[p] - size for ln in lines if ln[0].part == p)
        >= 0.6 * sum(ln[0].part == p for ln in lines)
        for p in left
    }
    gaps = [
        b[0].y0 - a[0].y1 for a, b in zip(lines, lines[1:], strict=False) if a[0].part == b[0].part
    ]
    usual_gap = median(gaps) if gaps else 0.0
    # The lines of the diagram's caption are one paragraph, whatever their indents.
    caption = caption_length([_line_markdown(ln).replace("**", "") for ln in lines[:MAX_PARTS]])
    paragraphs: list[list[str]] = []
    prev: list[LayerItem] | None = None
    for n, ln in enumerate(lines):
        indented = ln[0].x0 - left[ln[0].part] > 0.8 * size
        wide_gap = (
            prev is not None
            and prev[0].part == ln[0].part
            and ln[0].y0 - prev[0].y1 > usual_gap + 0.6 * size
        )
        # Justified text: a line that stops well short of the right edge ends its paragraph.
        after_short = (
            prev is not None
            and justified[prev[0].part]
            and prev[-1].x1 < right[prev[0].part] - 3 * size
        )
        new = n == caption if n <= caption else indented or wide_gap or after_short
        if prev is None or new:
            paragraphs.append([])
        paragraphs[-1].append(_line_markdown(ln))
        prev = ln
    return "\n\n".join("\n".join(p) for p in paragraphs)


def read_text_layer(items: list[LayerItem]) -> NormalizedText:
    return parse_markdown(text_layer_markdown(items))
