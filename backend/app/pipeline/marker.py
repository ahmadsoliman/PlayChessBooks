# SPDX-License-Identifier: GPL-3.0-or-later
"""Read a lone "W" or "B" side marker without the OCR model (PRD §7.3).

The marker beside a diagram is printed as its own line ("25c" over "B"). The two letters
differ in shape in every font: a B has two closed holes, a W has none and is wide. Counting
holes on the one-letter line is quick and needs no model, so the board check (/board) doesn't
wait behind page reads for the OCR server. Anything less clear returns None, and the caller
falls back to the text reader.

Other books print a small square beside the diagram, level with any of its ranks: filled when
Black is to move, an outline when White is (`read_square_beside`)."""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np
from numpy.typing import NDArray
from PIL import Image

from app.pipeline.side import Side


@dataclass
class _Glyph:
    x0: int
    y0: int
    x1: int
    y1: int
    mask: NDArray[np.uint8]


def _glyphs(ink: NDArray[np.uint8]) -> list[_Glyph]:
    h, w = ink.shape
    n, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    out = []
    for i in range(1, n):
        x, y, gw, gh, area = (int(v) for v in stats[i])
        if gh < max(6, h * 0.03) or area < 12:
            continue  # specks
        if x == 0 or y == 0 or x + gw >= w or y + gh >= h:
            continue  # the diagram's frame or a cut-off word at the edge
        mask = (labels[y : y + gh, x : x + gw] == i).astype(np.uint8)
        out.append(_Glyph(x, y, x + gw, y + gh, mask))
    return out


def _lines(glyphs: list[_Glyph]) -> list[list[_Glyph]]:
    """Group glyphs whose vertical spans overlap into printed lines."""
    lines: list[list[_Glyph]] = []
    for g in sorted(glyphs, key=lambda g: g.y0):
        for line in lines:
            top = min(x.y0 for x in line)
            bottom = max(x.y1 for x in line)
            overlap = min(bottom, g.y1) - max(top, g.y0)
            if overlap > 0.5 * min(bottom - top, g.y1 - g.y0):
                line.append(g)
                break
        else:
            lines.append([g])
    return lines


def _holes(mask: NDArray[np.uint8]) -> int:
    """Closed background regions inside a glyph, ignoring pinholes."""
    padded = np.pad(1 - mask, 1, constant_values=1).astype(np.uint8)
    n, _labels, stats, _ = cv2.connectedComponentsWithStats(padded, connectivity=4)
    min_area = max(4, mask.size * 0.01)
    # Label 1 is the outside (it touches the padding); the rest are holes.
    return sum(1 for i in range(2, n) if stats[i][cv2.CC_STAT_AREA] >= min_area)


def _square(mask: NDArray[np.uint8]) -> Side | None:
    """A printed square: filled when Black is to move, an outline when White is."""
    h, w = mask.shape
    if not 0.85 <= w / h <= 1.18 or min(h, w) < 8:
        return None
    # Straight edges on all four sides (a letter O or D has round corners).
    e = max(1, min(h, w) // 12)
    edges = (mask[:e], mask[-e:], mask[:, :e], mask[:, -e:])
    if min(float(x.mean()) for x in edges) < 0.85:
        return None
    if mask.mean() > 0.93:
        return "b"
    inside = mask[h // 4 : h - h // 4, w // 4 : w - w // 4]
    return "w" if inside.mean() < 0.05 and _holes(mask) == 1 else None


def _classify(g: _Glyph) -> Side | None:
    h, w = g.mask.shape
    holes = _holes(g.mask)
    if holes == 2:
        return "b"
    if holes == 0 and w >= 0.8 * h:
        return "w"
    return None


def _without_ranks(glyphs: list[_Glyph]) -> list[_Glyph]:
    """Leave out the numbers printed beside the ranks: "8" has two holes, like a B. They
    are a column of three or more single characters, evenly spaced."""
    column: list[_Glyph] = []
    for g in glyphs:  # top to bottom
        aligned = [
            x
            for x in glyphs
            if abs((x.x0 + x.x1) - (g.x0 + g.x1)) <= max(x.x1 - x.x0, g.x1 - g.x0, 4)
        ]
        if len(aligned) > len(column):
            column = aligned
    steps = [b.y1 - a.y1 for a, b in zip(column, column[1:], strict=False)]
    if len(column) < 3 or max(steps) - min(steps) > 0.25 * max(steps):
        return glyphs
    return [g for g in glyphs if not any(g is c for c in column)]


def read_marker_glyph(crop: Image.Image) -> Side | None:
    """ "w" or "b" when the crop has exactly one one-letter line that is clearly W or B."""
    gray = np.asarray(crop.convert("L"), dtype=np.uint8)
    if gray.size == 0 or gray.std() < 8:
        return None  # blank
    _t, ink = cv2.threshold(gray, 0, 1, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    alone = [line[0] for line in _lines(_glyphs(ink.astype(np.uint8))) if len(line) == 1]
    found = {side for g in _without_ranks(alone) if (side := _classify(g)) is not None}
    return found.pop() if len(found) == 1 else None


def read_square_beside(image: Image.Image, board_box: tuple[int, int, int, int]) -> Side | None:
    """The side to move from a square printed left or right of the diagram, or None when
    there is no square, or more than one kind."""
    x0, y0, x1, y1 = board_box
    size = y1 - y0
    gray = np.asarray(image.convert("L"), dtype=np.uint8)
    pad = size // 20
    top, bottom = max(0, y0 - pad), min(gray.shape[0], y1 + pad)
    reach = size // 3  # a marker further away belongs to something else
    found: set[Side] = set()
    for a, b in ((max(0, x0 - reach), x0), (x1, min(gray.shape[1], x1 + reach))):
        strip = gray[top:bottom, a:b]
        if strip.size == 0 or strip.shape[1] < 8:
            continue
        for g in _glyphs((strip < 128).astype(np.uint8)):
            # About as big as a letter: at most the size of a square of the board.
            if 0.025 * size <= g.y1 - g.y0 <= 0.14 * size and (side := _square(g.mask)):
                found.add(side)
    return found.pop() if len(found) == 1 else None
