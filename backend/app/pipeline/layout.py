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
from app.pipeline.labels import without_labels
from app.pipeline.quad import Quad, checker_score, order_corners, warp


@dataclass
class Layout:
    board_quad: Quad
    board: Image.Image  # tight, perspective-corrected, square crop
    side_marker: Image.Image | None
    text: Image.Image | None
    board_box: tuple[int, int, int, int]  # x0, y0, x1, y1 in page pixels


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


# A board narrower than CLOSER_BELOW px is looked at again at about these widths. The frame is
# closed over 5 px whatever the size of the image, and on a small board that also joins it to
# the caption above and the letters below: the outline is then up to a square too tall, and
# every row of the board is read from the wrong place (docs/benchmarks/board-reading.md).
CLOSER_BELOW = 512
CLOSER = (768, 1152)
# A board cut out right scores about 0.8 or more, one with a caption on it under 0.55.
GOOD_SCORE = 0.8


def find_board(gray: NDArray[np.uint8]) -> Quad:
    """The largest board in the image."""
    hits = find_boards(gray)
    hit = max(hits, key=lambda b: b.area) if hits else None
    quad = None if hit is None else hit.quad
    closer = _look_closer(gray, hit)
    if closer is not None:
        quad = closer
    if quad is None:
        raise PipelineError("BOARD_NOT_FOUND", "No chess diagram was found in the image.")
    return quad


def _look_closer(gray: NDArray[np.uint8], hit: BoardHit | None) -> Quad | None:
    """The outline of a small board, found on an enlarged copy of the image around `hit` (of
    the whole image when nothing was found). None when the board or the image is large
    enough already, or when no copy shows a board that looks better than `hit`."""
    h, w = gray.shape
    if hit is None:
        x0, y0, x1, y1 = 0, 0, w, h
        width = min(w, h) / 2  # a guess: the diagram and its text
    else:
        x0, y0, x1, y1 = hit.box
        width = x1 - x0
        margin = round(0.15 * width)
        x0, y0 = max(0, x0 - margin), max(0, y0 - margin)
        x1, y1 = min(w, x1 + margin), min(h, y1 + margin)
    if width >= CLOSER_BELOW:
        return None
    found: Quad | None = None
    score = 0.0 if hit is None else hit.score
    for closer in CLOSER:
        scale = closer / width
        size = (round((x1 - x0) * scale), round((y1 - y0) * scale))
        large = cv2.resize(gray[y0:y1, x0:x1], size, interpolation=cv2.INTER_CUBIC)
        hits = find_boards(large.astype(np.uint8))
        best = max(hits, key=lambda b: b.area) if hits else None
        if best is None or best.score < score:
            continue
        # The middle of a pixel is at a whole number in both images.
        corner = np.array([x0, y0], np.float32)
        found, score = np.asarray((best.quad + 0.5) / scale - 0.5 + corner, np.float32), best.score
        if score >= GOOD_SCORE:
            break
    return found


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

    # The letters and numbers around the diagram aren't text.
    page = without_labels(img, quad)
    text: Image.Image | None
    if text_beside(to_gray(page), (x0, y0, x1, y1)):
        # Everything but the board, as it is printed: cutting the page at the board's bottom
        # edge could cut through a line beside it.
        text = without_board(page, quad)
    else:
        # The part of the page below the diagram (caption included), and above it if large.
        parts = []
        if h - y1 > 0.05 * h:
            parts.append(page.crop((0, y1, w, h)))
        if y0 > 0.15 * h:
            parts.insert(0, page.crop((0, 0, w, y0)))
        text = stack(parts) if parts else None
        if text is not None and not has_print(to_gray(text), (y1 - y0) / 8):
            text = None  # a reader makes something up for a blank picture, and costs a call
    return Layout(quad, board, side_marker, text, (int(x0), int(y0), int(x1), int(y1)))


# A line of text beside a diagram is at least this wide, in squares of the board. The diagram's
# label and its side marker ("25c" over "B") are narrower.
MIN_LINE = 2.4


def _marks(gray: NDArray[np.uint8], square: float, join: float = 0) -> NDArray[Any]:
    """Width and height of each connected piece of print; `join` closes gaps along a line.
    Print is darker than the page around it, which works on a page with a shadow too."""
    size = (round(square) | 1, round(square) | 1)
    ink = (gray < 0.82 * cv2.blur(gray, size).astype(np.float32)).astype(np.uint8)
    if join:
        row = np.ones((1, max(1, round(join))), np.uint8)
        ink = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, row).astype(np.uint8)
    _n, _ids, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    return np.asarray(stats[1:, 2:4])


def has_print(gray: NDArray[np.uint8], square: float) -> bool:
    """Whether anything as tall as a letter is printed here. Specks, and what is left of the
    diagram's frame, are not. `square` is the size of a square of the board."""
    return bool((_marks(gray, square)[:, 1] >= max(4, 0.1 * square)).any())


def text_beside(gray: NDArray[np.uint8], box: tuple[int, int, int, int]) -> bool:
    """Whether lines of text stand left or right of the board at `box`, level with it. Books
    with the diagrams in one column and the text in the next are printed like this."""
    x0, y0, x1, y1 = box
    square = (y1 - y0) / 8
    pad = round(0.1 * square)  # what is left of the frame
    for side in (gray[y0:y1, : max(0, x0 - pad)], gray[y0:y1, x1 + pad :]):
        if side.shape[1] < MIN_LINE * square:
            continue
        for width, height in _marks(side, square, join=0.5 * square):
            if width >= MIN_LINE * square and 0.1 * square <= height <= square:
                return True
    return False


def without_board(img: Image.Image, quad: Quad) -> Image.Image:
    """The page with the board and its frame painted in the colour of the paper."""
    rgb = np.array(img.convert("RGB"))
    hole = np.zeros(rgb.shape[:2], np.uint8)
    middle = quad.mean(axis=0)
    cv2.fillConvexPoly(hole, np.round(middle + (quad - middle) * 1.02).astype(np.int32), 1)
    rgb[hole > 0] = np.median(rgb[hole == 0], axis=0)
    return Image.fromarray(rgb)


def stack(parts: list[Image.Image]) -> Image.Image:
    width = max(p.width for p in parts)
    out = Image.new("RGB", (width, sum(p.height for p in parts)), "white")
    y = 0
    for p in parts:
        out.paste(p, (0, y))
        y += p.height
    return out
