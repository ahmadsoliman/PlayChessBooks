# SPDX-License-Identifier: GPL-3.0-or-later
"""Read a lone "W" or "B" side marker without the OCR model (PRD §7.3).

The marker beside a diagram is printed as its own line ("25c" over "B"). The two letters
differ in shape in every font: a B has two closed holes, a W has none and is wide. Counting
holes on the one-letter line is quick and needs no model, so the board check (/board) doesn't
wait behind page reads for the OCR server. Anything less clear returns None, and the caller
falls back to the text reader."""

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


def _classify(g: _Glyph) -> Side | None:
    h, w = g.mask.shape
    holes = _holes(g.mask)
    if holes == 2:
        return "b"
    if holes == 0 and w >= 0.8 * h:
        return "w"
    return None


def read_marker_glyph(crop: Image.Image) -> Side | None:
    """ "w" or "b" when the crop has exactly one one-letter line that is clearly W or B."""
    gray = np.asarray(crop.convert("L"), dtype=np.uint8)
    if gray.size == 0 or gray.std() < 8:
        return None  # blank
    _t, ink = cv2.threshold(gray, 0, 1, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    found = {
        side
        for line in _lines(_glyphs(ink.astype(np.uint8)))
        if len(line) == 1 and (side := _classify(line[0])) is not None
    }
    return found.pop() if len(found) == 1 else None
