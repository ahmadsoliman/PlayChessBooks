# SPDX-License-Identifier: GPL-3.0-or-later
"""The letters and numbers printed around a diagram (a to h, 1 to 8), taken off the page
before its text is read: they are no part of the lesson.

They are told from text by where they stand, not by reading them: one mark at the middle of
(nearly) every square along a side of the board, in one straight row, with nothing between
them. A line of text has letters between those places too. The browser does the same for the
diagrams inside a game that it cuts out of a PDF (frontend/src/lib/boardLabels.ts); keep the
rules in step.

All lengths here are in squares of the board. `along` runs along a side, from 0 to 8; `away`
is the distance from the board's edge."""

from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations
from typing import Any

import cv2
import numpy as np
from numpy.typing import NDArray
from PIL import Image

from app.pipeline.image import to_gray
from app.pipeline.quad import Quad, checker_score, order_corners, warp

REACH = 1.3  # how far from the board labels are looked for
SMALLEST, LARGEST = 0.1, 0.75  # a label's height and width; smaller marks are dots and specks
OFF_CENTRE = 0.3  # how far a label may stand from the middle of its square
OUT_OF_LINE = 0.14  # letters with and without a stem have their middles at two heights
SLOPE = 0.04  # per square, for a page scanned a little askew
ENOUGH = 6  # labels in a row; one or two may be damaged or run into something else
MARGIN = 0.03  # taken off around a label, for its soft edge


@dataclass(frozen=True)
class Mark:
    """One connected piece of print beside the board."""

    id: int
    a0: float  # along
    a1: float
    d0: float  # away
    d1: float

    @property
    def along(self) -> float:
        return (self.a0 + self.a1) / 2

    @property
    def away(self) -> float:
        return (self.d0 + self.d1) / 2


@dataclass(frozen=True)
class Row:
    """A row of labels: the pieces of print they are made of, and the places (a0, a1, d0, d1)
    where a label must be that isn't a piece of its own (it touches the frame or a word)."""

    count: int
    ids: frozenset[int]
    places: tuple[tuple[float, float, float, float], ...]


def _piece_of(m: Mark, label: Mark, wide: float, tall: float) -> bool:
    """A piece of a label whose print is broken: with it, the label is no larger than the
    others."""
    return (
        max(m.a0 - label.a1, label.a0 - m.a1, m.d0 - label.d1, label.d0 - m.d1) <= 0.06
        and max(m.a1, label.a1) - min(m.a0, label.a0) <= 1.2 * wide + 0.05
        and max(m.d1, label.d1) - min(m.d0, label.d0) <= 1.2 * tall + 0.05
    )


def label_row(all_marks: list[Mark], sideways: bool) -> Row | None:
    """The labels along one side among the marks there. `sideways`: a column of numbers left
    or right of the board, where a line of text can end right beside it."""
    marks = [m for m in all_marks if max(m.a1 - m.a0, m.d1 - m.d0) >= SMALLEST]
    near = [
        m
        for m in marks
        if max(m.a1 - m.a0, m.d1 - m.d0) <= LARGEST
        and 0 <= m.along < 8
        and abs(m.along % 1 - 0.5) <= OFF_CENTRE
        and m.d1 <= REACH
    ]
    best: tuple[int, float, dict[int, Mark], float, float] | None = None
    for a, b in combinations(near, 2):
        ka, kb = int(a.along), int(b.along)
        if abs(ka - kb) < 4:
            continue
        slope = (b.away - a.away) / (kb - ka)
        if abs(slope) > SLOPE:
            continue
        start = a.away - slope * ka
        row: dict[int, Mark] = {}
        for m in near:
            k = int(m.along)
            off = abs(m.away - start - slope * k)
            if off <= OUT_OF_LINE and (k not in row or off < abs(row[k].away - start - slope * k)):
                row[k] = m
        if len(row) >= ENOUGH and (best is None or (-len(row), start) < (-best[0], best[1])):
            best = (len(row), start, row, start, slope)
    if best is None:
        return None
    _n, _s, row, start, slope = best
    for m in near:  # a damaged label, or one drawn a little off the line
        k = int(m.along)
        if k not in row and abs(m.away - start - slope * k) <= 2 * OUT_OF_LINE:
            row[k] = m
    tall = float(np.median([m.d1 - m.d0 for m in row.values()]))
    wide = float(np.median([m.a1 - m.a0 for m in row.values()]))
    ids: set[int] = set()
    others = 0
    for m in all_marks:
        k = int(m.along)
        if m is row.get(k) or (k in row and _piece_of(m, row[k], wide, tall)):
            ids.add(m.id)
        elif (
            m in marks
            and 0 <= m.along < 8
            and abs(m.away - start - slope * k) <= max(OUT_OF_LINE, tall / 2)
        ):
            others += 1
    if 4 * others > len(row):
        return None  # a line of text
    if sideways:
        ends = sum(
            any(
                -0.05 <= m.d0 - lab.d1 < 0.4 * (lab.a1 - lab.a0)
                and min(m.a1, lab.a1) - max(m.a0, lab.a0) > 0
                for m in marks
                if m.id not in ids
            )
            for lab in row.values()
        )
        if 3 * ends > len(row):
            return None  # the last letters of lines of text
    places = []
    for k in range(8):
        if k not in row:
            at, w, h = start + slope * k, wide / 2 + MARGIN, tall / 2 + MARGIN
            places.append((k + 0.5 - w, k + 0.5 + w, max(0.0, at - h), at + h))
    return Row(len(row), frozenset(ids), tuple(places))


def _ink(gray: NDArray[np.uint8], square: int) -> NDArray[np.uint8]:
    """Darker than the page around it: works on a page with a shadow over it too."""
    mean = cv2.blur(gray, (square | 1, square | 1)).astype(np.float32)
    return (gray < 0.82 * mean).astype(np.uint8)


def label_mask(gray: NDArray[np.uint8], square: int, margin: int) -> tuple[int, NDArray[np.uint8]]:
    """How many labels there are and which pixels they take, on a picture with the board
    straight at (margin, margin) and `square` px a square."""
    size = gray.shape[0]
    end = margin + 8 * square
    around = np.ones_like(gray, dtype=bool)
    around[margin:end, margin:end] = False
    page = int(np.median(gray[around]))
    found: dict[str, tuple[Row, NDArray[Any], NDArray[Any]]] = {}
    # What is left of the frame can touch the labels: look a little further out as well.
    for rim in (0.03, 0.07, 0.12):
        r = max(1, round(rim * square))
        clean = gray.copy()
        clean[margin - r : end + r, margin - r : end + r] = page
        n, ids, stats, _ = cv2.connectedComponentsWithStats(_ink(clean, square), connectivity=8)
        x0 = (stats[:, 0] - margin) / square
        y0 = (stats[:, 1] - margin) / square
        x1 = x0 + stats[:, 2] / square
        y1 = y0 + stats[:, 3] / square
        for side in ("below", "above", "left", "right"):
            marks = []
            for i in range(1, n):
                a0, a1, d0, d1 = {
                    "below": (x0[i], x1[i], y0[i] - 8, y1[i] - 8),
                    "above": (x0[i], x1[i], -y1[i], -y0[i]),
                    "left": (y0[i], y1[i], -x1[i], -x0[i]),
                    "right": (y0[i], y1[i], x0[i] - 8, x1[i] - 8),
                }[side]
                if d0 >= 0 and d0 < REACH:
                    marks.append(Mark(i, float(a0), float(a1), float(d0), float(d1)))
            row = label_row(marks, side in ("left", "right"))
            if row and (side not in found or row.count > found[side][0].count):
                found[side] = (row, ids, stats)
    mask = np.zeros((size, size), np.uint8)
    pad = max(1, round(MARGIN * square))
    for side, (row, ids, stats) in found.items():
        speck = np.maximum(stats[:, 2], stats[:, 3]) < SMALLEST * square
        erase = speck | np.isin(np.arange(len(stats)), list(row.ids))
        erase[0] = True  # the paper: a label's soft edge
        own = erase[ids]
        for i in row.ids:
            x, y, w, h = (int(v) for v in stats[i][:4])
            box = np.s_[max(0, y - pad) : y + h + pad, max(0, x - pad) : x + w + pad]
            mask[box] |= own[box]
        for a0, a1, d0, d1 in row.places:
            fx0, fx1, fy0, fy1 = {
                "below": (a0, a1, 8 + d0, 8 + d1),
                "above": (a0, a1, -d1, -d0),
                "left": (-d1, -d0, a0, a1),
                "right": (8 + d0, 8 + d1, a0, a1),
            }[side]
            c = [max(0, round(margin + v * square)) for v in (fx0, fx1, fy0, fy1)]
            mask[c[2] : c[3], c[0] : c[1]] = 1
    mask[margin:end, margin:end] = 0
    return sum(row.count for row, _ids, _stats in found.values()), mask


def _outlines(gray: NDArray[np.uint8], quad: Quad, square: float) -> list[Quad]:
    """The board's outline, and the inside of its frame. A label or a line of text that
    nearly touches the frame can pull a corner of the first one out of place, never of the
    second."""
    h, w = gray.shape
    x0, y0 = np.maximum(quad.min(axis=0) - square, 0).astype(int)
    x1, y1 = np.minimum(quad.max(axis=0) + square, (w, h)).astype(int)
    part = gray[y0:y1, x0:x1]
    _t, ink = cv2.threshold(part, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    contours, _ = cv2.findContours(ink, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    best, best_score = None, checker_score(warp(gray, quad, 256))
    for c in contours:
        if cv2.contourArea(c) < 0.6 * cv2.contourArea(quad):
            continue
        corners = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
        if len(corners) != 4 or not cv2.isContourConvex(corners):
            continue
        inner = order_corners(corners.astype(np.float32)) + np.array([x0, y0], np.float32)
        score = checker_score(warp(gray, inner, 256))
        if score > best_score:
            best, best_score = inner, score
    return [quad] if best is None else [quad, best]


def _paper_over(rgb: NDArray[np.uint8], where: NDArray[np.bool_], square: int) -> NDArray[np.uint8]:
    """`where` painted in the colour of the paper around it, shadows included."""
    ys, xs = np.nonzero(where)
    y0, y1 = max(0, ys.min() - 2 * square), ys.max() + 2 * square
    x0, x1 = max(0, xs.min() - 2 * square), xs.max() + 2 * square
    part = rgb[y0:y1, x0:x1].astype(np.float32)
    hole = where[y0:y1, x0:x1]
    gray = part.mean(axis=2)
    paper = ~hole & (gray > 0.9 * cv2.blur(gray, (square | 1, square | 1)))
    size = (square | 1, square | 1)
    weight = cv2.blur(paper.astype(np.float32), size)[..., None]
    colour = cv2.blur(part * paper[..., None], size) / np.maximum(weight, 1e-6)
    out = rgb.copy()
    out[y0:y1, x0:x1][hole] = np.clip(colour[hole], 0, 255).astype(np.uint8)
    return out


def without_labels(img: Image.Image, quad: Quad) -> Image.Image:
    """The page with the letters and numbers around the board at `quad` painted over, or the
    same image when it has none."""
    gray = to_gray(img)
    h, w = gray.shape
    side = float(np.linalg.norm(quad - np.roll(quad, 1, 0), axis=1).mean())
    square = int(np.clip(round(side / 8), 24, 96))
    margin = round((REACH + 0.2) * square)
    end = margin + 8 * square
    straight = np.array([[margin, margin], [end, margin], [end, end], [margin, end]], np.float32)
    size = (end + margin, end + margin)
    page = float(np.median(gray))
    best: tuple[int, NDArray[np.uint8], NDArray[Any]] | None = None
    for outline in _outlines(gray, quad, side / 8):
        m = cv2.getPerspectiveTransform(outline, straight)
        flat = cv2.warpPerspective(gray, m, size, flags=cv2.INTER_AREA, borderValue=page)
        count, mask = label_mask(flat.astype(np.uint8), square, margin)
        if count and (best is None or count > best[0]):
            best = (count, mask, m)
    if best is None:
        return img
    back = cv2.warpPerspective(
        best[1] * 255, best[2], (w, h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    )
    return Image.fromarray(_paper_over(np.asarray(img.convert("RGB")), back > 64, square))
