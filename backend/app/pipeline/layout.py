# SPDX-License-Identifier: GPL-3.0-or-later
"""Step 1: split a book page into the diagram, the side-to-move marker and the text (PRD §7.1)."""

from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np
from numpy.typing import NDArray
from PIL import Image

from app.pipeline.errors import PipelineError
from app.pipeline.image import to_gray

Quad = NDArray[np.float32]  # 4x2, ordered top-left, top-right, bottom-right, bottom-left


@dataclass
class Layout:
    board_quad: Quad
    board: Image.Image  # tight, perspective-corrected, square crop
    side_marker: Image.Image | None
    text: Image.Image | None
    board_box: tuple[int, int, int, int]  # x0, y0, x1, y1 in page pixels


def order_corners(pts: NDArray[np.float32]) -> Quad:
    pts = pts.reshape(4, 2).astype(np.float32)
    s = pts.sum(axis=1)
    d = np.diff(pts, axis=1).ravel()
    return np.array(
        [pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]],
        dtype=np.float32,
    )


@dataclass(eq=False)  # compared by identity: a numpy field can't be compared with ==
class BoardHit:
    quad: Quad
    box: tuple[int, int, int, int]  # x0, y0, x1, y1 in page pixels
    area: float
    score: float  # checker_score of the warped board, 0..1


# A photo of one diagram: the board is large. A book page can hold 6-12 small diagrams.
PHOTO_MIN_AREA = 0.03
PAGE_MIN_AREA = 0.008


def find_boards(gray: NDArray[np.uint8], min_area: float = PHOTO_MIN_AREA) -> list[BoardHit]:
    """Every near-square quadrilateral that looks like an 8x8 board, in reading order
    (top to bottom, then left to right for boards side by side).

    One black-and-white threshold for the whole image finds nearly every board. Two more
    looks find the rest, and only add boards the first one missed: a threshold worked out
    for each part of the page (a faint or shaded board on an uneven scan), and the image at
    two thirds and half its size when it is large (a frame whose gaps are wider than the
    5 px the frame is closed over)."""
    h, w = gray.shape
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, binary = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    hits = _drop_nested(_hits_in(gray, binary, min_area))
    block = max(15, (min(h, w) // 16) | 1)
    local = cv2.adaptiveThreshold(
        blur, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, block, 10
    )
    extra = _hits_in(gray, local, min_area)
    for scale in SMALLER if min(h, w) >= LARGE_IMAGE else ():
        size = (round(w * scale), round(h * scale))
        small = cv2.resize(gray, size, interpolation=cv2.INTER_AREA).astype(np.uint8)
        small_blur = cv2.GaussianBlur(small, (5, 5), 0)
        _, small_binary = cv2.threshold(small_blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        for b in _hits_in(small, small_binary, min_area):
            if b.score < SMALLER_MIN_SCORE:
                continue
            quad = (b.quad / scale).astype(np.float32)
            x0, y0 = np.floor(quad.min(axis=0)).astype(int)
            x1, y1 = np.ceil(quad.max(axis=0)).astype(int)
            box = (max(int(x0), 0), max(int(y0), 0), min(int(x1), w), min(int(y1), h))
            score = checker_score(warp(gray, quad, 256))
            extra.append(BoardHit(quad, box, b.area / scale**2, score))
    for b in _drop_nested(extra):
        if all(_overlap(b.box, k.box) < 0.5 for k in hits):
            hits.append(b)
    # Rows of boards: boards whose tops are within half a board height share a row.
    hits.sort(key=lambda b: b.box[1])
    rows: list[list[BoardHit]] = []
    for b in hits:
        if rows and b.box[1] - rows[-1][0].box[1] < 0.5 * (b.box[3] - b.box[1]):
            rows[-1].append(b)
        else:
            rows.append([b])
    return [b for row in rows for b in sorted(row, key=lambda b: b.box[0])]


# Pixels on the short side from which the image is also searched smaller, at these scales.
LARGE_IMAGE = 600
SMALLER = (2 / 3, 1 / 2)
# A block of text at half size can pass the checker test (two such were found on 396 pages of
# old books, both scoring under 0.25); the boards only the smaller copies find score over 0.5.
SMALLER_MIN_SCORE = 0.3


def _hits_in(gray: NDArray[np.uint8], binary: NDArray[Any], min_area: float) -> list[BoardHit]:
    """The boards whose outline is in `binary` (ink white), checked on `gray`."""
    h, w = gray.shape
    # Close small gaps in the frame so it forms one contour.
    closed = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    # Every contour, not just the outer ones: a screenshot's frame or a box drawn around the
    # diagram and its text encloses the board.
    contours, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    hits: list[BoardHit] = []
    for c in contours:
        area = cv2.contourArea(c)
        if area < min_area * h * w:
            continue
        approx = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
        if len(approx) == 4 and cv2.isContourConvex(approx):
            quad = order_corners(approx.astype(np.float32))
        else:
            # A board whose frame runs into something (a screenshot's edge or border, the
            # label beside it) is not a clean quadrilateral: try its bounding box, if the
            # contour mostly fills it. The checker test below still has to pass.
            x, y, bw, bh = cv2.boundingRect(c)
            if area < 0.6 * bw * bh:
                continue
            quad = np.array([[x, y], [x + bw, y], [x + bw, y + bh], [x, y + bh]], np.float32)
        side_a = np.linalg.norm(quad[1] - quad[0])
        side_b = np.linalg.norm(quad[3] - quad[0])
        if not 0.8 < side_a / max(side_b, 1) < 1.25:
            continue
        score = checker_score(warp(gray, quad, 256))
        if score < 0.15:
            continue
        x0, y0 = np.floor(quad.min(axis=0)).astype(int)
        x1, y1 = np.ceil(quad.max(axis=0)).astype(int)
        box = (max(int(x0), 0), max(int(y0), 0), min(int(x1), w), min(int(y1), h))
        hits.append(BoardHit(quad, box, float(area), score))
    return hits


def _overlap(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
    """Intersection over the smaller box's area."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    smaller = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return w * h / max(smaller, 1)


def _drop_nested(hits: list[BoardHit]) -> list[BoardHit]:
    """One hit per board: the outer and inner edges of a board's frame (and its squares'
    area) give several nested quadrilaterals; keep the largest."""
    kept: list[BoardHit] = []
    for b in sorted(hits, key=lambda b: -b.area):
        if all(_overlap(b.box, k.box) < 0.5 for k in kept):
            kept.append(b)
    return kept


def find_board(gray: NDArray[np.uint8]) -> Quad:
    """The largest board in the image."""
    hits = find_boards(gray)
    if not hits:
        raise PipelineError("BOARD_NOT_FOUND", "No chess diagram was found in the image.")
    return max(hits, key=lambda b: b.area).quad


def warp(gray_or_rgb: NDArray[np.uint8], quad: Quad, size: int) -> NDArray[np.uint8]:
    dst = np.array([[0, 0], [size - 1, 0], [size - 1, size - 1], [0, size - 1]], np.float32)
    m = cv2.getPerspectiveTransform(quad, dst)
    return np.asarray(cv2.warpPerspective(gray_or_rgb, m, (size, size)), dtype=np.uint8)


def checker_score(board: NDArray[np.uint8]) -> float:
    """How well square darkness alternates like a chessboard (0 = not at all, 1 = perfectly).

    Uses the darkness of each square's border ring, which pieces rarely cover.
    """
    n = board.shape[0] // 8
    dark = np.zeros((8, 8))
    for r in range(8):
        for f in range(8):
            sq = board[r * n : (r + 1) * n, f * n : (f + 1) * n].astype(float)
            ring = np.concatenate(
                [sq[2:5, 2:-2].ravel(), sq[-5:-2, 2:-2].ravel(), sq[2:-2, 2:5].ravel()]
            )
            dark[r, f] = 255 - ring.mean()
    pattern = np.indices((8, 8)).sum(axis=0) % 2  # 1 = dark square (a8 is light)
    if dark.std() < 1e-6:
        return 0.0
    return float(abs(np.corrcoef(dark.ravel(), pattern.ravel())[0, 1]))


def split_page(img: Image.Image) -> Layout:
    rgb = np.asarray(img.convert("RGB"))
    gray = to_gray(img)
    quad = find_board(gray)
    size = 768
    board = Image.fromarray(warp(rgb, quad, size))
    h, w = gray.shape
    x0, y0 = np.floor(quad.min(axis=0)).astype(int)
    x1, y1 = np.ceil(quad.max(axis=0)).astype(int)
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, w), min(y1, h)
    bh = y1 - y0

    # The "25c / B" marker sits beside the top part of the diagram.
    marker_box = None
    if x0 > 0.04 * w:
        marker_box = (0, y0, x0, y0 + int(0.45 * bh))
    elif w - x1 > 0.04 * w:
        marker_box = (x1, y0, w, y0 + int(0.45 * bh))
    side_marker = img.crop(marker_box) if marker_box else None

    # Text: the part of the page below the diagram (caption included), and above it if large.
    parts = []
    if h - y1 > 0.05 * h:
        parts.append(img.crop((0, y1, w, h)))
    if y0 > 0.15 * h:
        parts.insert(0, img.crop((0, 0, w, y0)))
    text = stack(parts) if parts else None
    return Layout(quad, board, side_marker, text, (int(x0), int(y0), int(x1), int(y1)))


def stack(parts: list[Image.Image]) -> Image.Image:
    width = max(p.width for p in parts)
    out = Image.new("RGB", (width, sum(p.height for p in parts)), "white")
    y = 0
    for p in parts:
        out.paste(p, (0, y))
        y += p.height
    return out
