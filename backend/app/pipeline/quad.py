# SPDX-License-Identifier: GPL-3.0-or-later
"""The four corners of a board on a page: putting them in order, cutting the board out
straight, and telling whether it is a chessboard."""

import cv2
import numpy as np
from numpy.typing import NDArray

Quad = NDArray[np.float32]  # 4x2, ordered top-left, top-right, bottom-right, bottom-left


def order_corners(pts: NDArray[np.float32]) -> Quad:
    pts = pts.reshape(4, 2).astype(np.float32)
    s = pts.sum(axis=1)
    d = np.diff(pts, axis=1).ravel()
    return np.array(
        [pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]],
        dtype=np.float32,
    )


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
