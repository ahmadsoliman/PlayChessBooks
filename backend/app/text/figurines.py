# SPDX-License-Identifier: GPL-3.0-or-later
"""Piece icons that the OCR dropped, recognised from the page itself.

Google's OCR (Document AI and Vision) reads no chess figurines: "2 ♔d4 ♔d8" comes back as
"2 d4d8". It does give a box for every character, so the gap where an icon was is known.
This module rebuilds a paragraph's text from those characters, splits glued moves, and cuts
each gap that holds ink out of the page. Crops of the same icon look alike, so they are
grouped by shape; every group gets its own placeholder character in the markdown.

`resolve_icons` then names each group: it tries every piece letter for the group's moves
and keeps the one that the rules of chess accept best (the moves stay legal, the lines go
further). One move often can't tell a king from a rook, but a group of twenty crops of the
same icon can. A group no letter fits better than the others keeps X, the unknown piece,
which the tree builder resolves move by move as before.

Nothing here is learnt ahead of time or sent anywhere: the shapes come from the page.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import numpy as np
from PIL import Image

if TYPE_CHECKING:
    from app.text.normalized import NormalizedText

# Placeholders in the markdown: one per group of icons that look alike...
GROUP_BASE = 0xE000
GROUP_LAST = 0xF8FF
# ...and, while a page is being composed, one per crop.
SLOT_BASE = 0xF0000
SLOT_LAST = 0xFFFFD
# Any unknown piece: X, a group, or a crop.
ICON = "[X-\U000f0000-\U000ffffd]"
_GROUPS = re.compile("[-]")

Box = tuple[float, float, float, float]  # x0, y0, x1, y1 in the page image's pixels

# A word that starts like a piece move with its icon missing: "d4", "xd4", "d4+".
MOVE_LIKE = re.compile(r"x?[a-h][1-8](?![a-z]{2})")
# A figurine read as a stray sign: "Wd5" for "♕d5", "&f3" for "♔f3".
# Document AI also reads some rooks as E or H ("Exf6", "He6"), bishops as A or £ ("Ac6"),
# and a king as b ("1 be2?": no pawn move is written so).
_ICON_AS_SIGN = re.compile(r"(?<![\w£])(?:[W&%@$EHA£]|b(?=[a-h][1-8]))(?=x?[a-h][1-8](?![\w]))")
# A move number glued to its move: "1g4" for "1 g4", "10f6" for "10 ♔f6".
_NUMBER_ON_MOVE = re.compile(rf"(?<![\w.])(\d{{1,3}})(?=(?:{ICON})?x?[a-h][1-8](?![\w]))")
# A move number glued to the move before it: "Xc89 Xg7" for "♔c8 9 ♖g7".
_GLUED_NUMBER = re.compile(rf"(?<![\w])({ICON}?x?[a-h][1-8])(\d{{1,3}})(?=\s+{ICON}?x?[a-hO])")
# The digit 1 read as a letter l on a square after an icon or a move number: "Xel", "20 gl".
_L_FOR_ONE = re.compile(rf"(?:(?<={ICON})|(?<={ICON}x)|(?<=\d )|(?<=\d\.\.\. ))([a-h])l(?![\w])")

SIZE = 16  # crops are compared at SIZE x SIZE
SAME_ICON = 0.72  # correlation above which two crops are the same icon (tuned on real pages)


@dataclass
class Char:
    text: str  # one character; whitespace separates words
    box: Box | None = None
    bold: bool = False


@dataclass
class Slots:
    """The crops of one page image. Without an image every gap just gets X."""

    image: Image.Image | None
    _ink: np.ndarray | None = field(default=None, init=False)
    features: list[np.ndarray] = field(default_factory=list, init=False)

    def __post_init__(self) -> None:
        if self.image is not None:
            gray = np.asarray(self.image.convert("L"), dtype=np.uint8)
            self._ink = gray < _otsu(gray)

    def take(self, region: Box, cw: float, ch: float) -> str | None:
        """The placeholder for the icon in `region`, or None if the gap holds no icon."""
        if self._ink is None:
            return "X"
        h, w = self._ink.shape
        x0, y0, x1, y1 = (int(round(v)) for v in region)
        x0, x1 = max(x0, 0), min(x1, w)
        y0, y1 = max(y0, 0), min(y1, h)
        if x1 - x0 < 2 or y1 - y0 < 2:
            return None
        crop = self._ink[y0:y1, x0:x1]
        ys, xs = np.nonzero(crop)
        if len(xs) < 6:
            return None
        crop = crop[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        # An icon is about as tall as a capital letter; a comma or a dot is not.
        if crop.shape[0] < 0.45 * ch or crop.shape[1] < 0.3 * cw:
            return None
        if len(self.features) > SLOT_LAST - SLOT_BASE:
            return "X"
        self.features.append(_feature(crop))
        return chr(SLOT_BASE + len(self.features) - 1)

    def finish(self, text: str) -> str:
        """`text` with every crop's placeholder replaced by its group's."""
        groups = cluster(self.features)

        def group(m: re.Match[str]) -> str:
            g = groups[ord(m.group(0)) - SLOT_BASE]
            return chr(GROUP_BASE + g) if GROUP_BASE + g <= GROUP_LAST else "X"

        return re.sub("[\U000f0000-\U000ffffd]", group, text)


def _otsu(gray: np.ndarray) -> int:
    hist = np.bincount(gray.ravel(), minlength=256).astype(np.float64)
    total = hist.sum()
    if total == 0:
        return 128
    levels = np.arange(256)
    w0 = np.cumsum(hist)
    m0 = np.cumsum(hist * levels)
    w1 = total - w0
    mean_all = m0[-1] / total
    with np.errstate(divide="ignore", invalid="ignore"):
        between = (mean_all * w0 - m0) ** 2 / (w0 * w1)
    between[~np.isfinite(between)] = 0
    return int(np.argmax(between)) + 1


def _feature(ink: np.ndarray) -> np.ndarray:
    """A crop of ink as a unit vector: padded to a square, centred, shrunk to SIZE x SIZE."""
    h, w = ink.shape
    side = max(h, w)
    square = np.zeros((side, side), dtype=np.uint8)
    top, left = (side - h) // 2, (side - w) // 2
    square[top : top + h, left : left + w] = ink * 255
    small = Image.fromarray(square).resize((SIZE, SIZE), Image.Resampling.BILINEAR)
    v = np.asarray(small, dtype=np.float64).ravel()
    v -= v.mean()
    norm = np.linalg.norm(v)
    return v / norm if norm else v


def cluster(features: list[np.ndarray], same: float = SAME_ICON) -> list[int]:
    """A group number for every crop: crops whose shape correlates above `same` with a
    group's mean join it, the most common shapes first."""
    centres: list[np.ndarray] = []
    sums: list[np.ndarray] = []
    out: list[int] = []
    for f in features:
        scores = [float(c @ f) for c in centres]
        best = int(np.argmax(scores)) if scores else -1
        if best >= 0 and scores[best] >= same:
            sums[best] = sums[best] + f
            n = np.linalg.norm(sums[best])
            centres[best] = sums[best] / n if n else sums[best]
            out.append(best)
        else:
            centres.append(f)
            sums.append(f.copy())
            out.append(len(centres) - 1)
    return out


def _median(values: list[float]) -> float:
    values = sorted(values)
    return values[len(values) // 2] if values else 0.0


def compose(chars: list[Char], slots: Slots) -> str:
    """One paragraph's markdown from its characters: words split at whitespace and at gaps
    the OCR glued over ("d4d8" printed "♔d4 ♔d8"), bold runs in `**`, and a placeholder for
    the icon in front of every move-like word after an inked gap."""
    boxed = [c.box for c in chars if c.box is not None and c.text.isalnum()]
    cw = _median([b[2] - b[0] for b in boxed])
    ch = _median([b[3] - b[1] for b in boxed])
    left = min((b[0] for b in boxed), default=0.0)
    text = "".join(c.text for c in chars)
    words: list[tuple[str, bool]] = []
    word: list[str] = []
    word_bold = False
    prev: Box | None = None
    space = False

    def end_word() -> None:
        nonlocal word
        if word:
            words.append(("".join(word), word_bold))
            word = []

    for i, c in enumerate(chars):
        if not c.text or c.text.isspace():
            space = True
            continue
        gap: float | None = None
        region: Box | None = None
        if c.box is not None and cw and ch:
            top, bottom = c.box[3] - 1.25 * ch, c.box[3] + 0.25 * ch
            if prev is not None and abs(prev[1] - c.box[1]) < 0.6 * ch:
                gap = c.box[0] - prev[2]
                region = (prev[2] + 1, top, c.box[0] - 1, bottom)
                if not space and gap > 0.35 * cw:
                    space = True  # two words the OCR glued together
            elif prev is not None:  # the first character of a line: the gap from the margin
                gap = c.box[0] - left
                region = (left, top, c.box[0] - 1, bottom)
        starts = space or not word
        if space:
            end_word()
            space = False
        if starts:
            word_bold = c.bold
            icon_gap = gap is not None and region is not None and gap > 0.75 * cw
            if icon_gap and region is not None and MOVE_LIKE.match(text, i):
                mark = slots.take(region, cw, ch)
                if mark:
                    word.append(mark)
        word.append(c.text)
        if c.box is not None:
            prev = c.box
    end_word()
    parts: list[str] = []
    run: list[str] = []
    run_bold = words[0][1] if words else False
    for w, bold in words:
        if bold != run_bold and run:
            parts.append(_wrap(run, run_bold))
            run = []
        run_bold = bold
        run.append(w)
    if run:
        parts.append(_wrap(run, run_bold))
    return tidy(" ".join(parts))


def _wrap(words: list[str], bold: bool) -> str:
    s = " ".join(words)
    return f"**{s}**" if bold else s


def tidy(line: str) -> str:
    """OCR slips around moves: stray signs for icons, glued move numbers, l for 1."""
    line = _ICON_AS_SIGN.sub("X", line)
    line = _GLUED_NUMBER.sub(r"\1 \2", line)
    line = _NUMBER_ON_MOVE.sub(r"\1 ", line)
    return _L_FOR_ONE.sub(r"\g<1>1", line)


def has_groups(md: str) -> bool:
    return bool(_GROUPS.search(md))


def without_groups(md: str) -> str:
    return _GROUPS.sub("X", md)


def resolve_icons(
    md: str,
    to_doc: Callable[[str], NormalizedText],
    score: Callable[[NormalizedText], tuple[int, int]],
) -> NormalizedText:
    """The page with every group of icons named, where the moves say which piece it is.

    `score` rates a reading (higher is better): it must punish a wrong piece letter, so the
    caller parses with the lookalike repair off. Groups are named one at a time, the largest
    first. A group gets the letter that scores best, if no other letter scores as well and it
    reads at least as many moves as X with at most a few more notes: a group of twenty kings
    may hold one rook, which the tree builder's lookalike repair then puts right."""
    counts: dict[str, int] = {}
    for m in _GROUPS.finditer(md):
        counts[m.group(0)] = counts.get(m.group(0), 0) + 1
    names: dict[str, str] = {}

    def render(extra: dict[str, str]) -> str:
        table = {**names, **extra}
        return _GROUPS.sub(lambda m: table.get(m.group(0), "X"), md)

    current = score(to_doc(render({})))
    for g in sorted(counts, key=lambda k: -counts[k]):
        tried = {letter: score(to_doc(render({g: letter}))) for letter in "KQRBN"}
        best = max(tried.values())
        winners = [letter for letter, s in tried.items() if s == best]
        notes, moves = best
        slack = max(1, counts[g] // 8)
        if len(winners) == 1 and moves >= current[1] and notes >= current[0] - slack:
            names[g] = winners[0]
            current = best
    return to_doc(render({}))
