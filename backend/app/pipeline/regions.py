# SPDX-License-Identifier: GPL-3.0-or-later
"""Lesson regions on a book page (PRD §24.3): each diagram with the text that belongs to it.

The same rules serve a whole PDF page (the book viewer draws the regions) and a photo with
several diagrams (the photo is cut to the largest diagram's region before it is read), so the
two imports can't drift apart.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from statistics import median
from typing import Literal

import cv2
import numpy as np
from numpy.typing import NDArray
from PIL import Image

from app.pipeline.image import to_gray
from app.pipeline.layout import PAGE_MIN_AREA, BoardHit, Layout, find_boards, split_page, stack
from app.pipeline.titles import (
    Start,
    TextLine,
    game_starts,
    has_words,
    is_result,
    move_number,
    not_a_title,
    shows_moves,
    text_lines,
    without_running_head,
)

Box = tuple[int, int, int, int]  # x0, y0, x1, y1 in page pixels


@dataclass
class TextItem:
    """A run of text from a PDF's text layer, in page pixels."""

    text: str
    box: Box
    size: float  # font height in pixels
    bold: bool = False


@dataclass
class Line:
    y0: int
    y1: int
    x0: int
    x1: int
    heading: bool = False
    gap: int = 0  # the widest blank stretch inside the line (wide in a table of moves)


@dataclass
class Column:
    x0: int
    x1: int
    lines: list[Line] = field(default_factory=list)


@dataclass
class LessonRegion:
    id: str
    boxes: list[Box]  # the first box holds the start; more boxes are its continuation
    board_box: Box | None  # the diagram it starts from; None for a game that starts at its title
    kind: Literal["lesson", "position"]
    score: float
    continues: bool  # the text runs on to the top of the next page
    # A game that starts at its title: the diagrams printed among its moves, and the ids of
    # their own regions. Those are part of the game, not lessons beside it.
    boards: list[Box] = field(default_factory=list)
    holds: list[str] = field(default_factory=list)
    # A title over several columns. The boxes start under it, one for each column.
    title: Box | None = None


@dataclass
class GameLead:
    """The top of a page as a game from the previous page goes on there: like the lead, but
    past the diagrams that belong to the game."""

    parts: list[Box]
    continues: bool
    boards: list[Box]
    holds: list[str]


@dataclass
class PageRegions:
    width: int
    height: int
    regions: list[LessonRegion]
    columns: list[tuple[int, int]]
    # Text at the top of the first column, before any diagram or heading: the end of a
    # lesson that started on the previous page. When it fills that column, the head of the
    # next column follows, and so on.
    lead_parts: list[Box] = field(default_factory=list)
    # The lead fills the last column too: the lesson goes on to the next page.
    lead_continues: bool = False
    # Only when it differs from the lead: diagrams of the running game are on the page.
    game_lead: GameLead | None = None
    # Text that belongs to no lesson, as far as the rules can tell (after a chapter heading):
    # where a lesson the reader starts by hand would end.
    rest: list[tuple[list[Box], bool]] = field(default_factory=list)

    @property
    def lead(self) -> Box | None:
        return self.lead_parts[0] if self.lead_parts else None


# Text at the top of a column counts as the end of a lesson from this many lines. Running
# heads and page numbers are taken out first (`_page_furniture`), so one line is enough.
MIN_HEAD_LINES = 1

# A run of diagrams with this many lines of text over and under them is a column of its own.
CAPTION_LINES = 3

# Move numbers as books print them: "1 Ne2", "12.Kf3", "1...Ke7", "5…h5", and in old books
# "1 P-K4", "19. ...... QxKt" (notation/descriptive.py).
MOVE_NUMBER = re.compile(r"(?<![\w.])\d{1,3}\s*(?:(?:\s*\.){1,12}|…)?\s*[KQRBNOP♔-♟a-h]")


def _ink(gray: NDArray[np.uint8]) -> NDArray[np.uint8]:
    _, binary = cv2.threshold(gray, 0, 1, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    ink = np.asarray(binary, dtype=np.uint8)
    # A scan often has the page edge or the binding's shadow along a side. That ink reaches
    # (almost) the image border, which printed text never does; left in, it joins every
    # line of the column beside it into one.
    _, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    h, w = ink.shape
    x, y, bw, bh = (stats[:, i] for i in range(4))
    mx, my = max(1, int(0.008 * w)), max(1, int(0.008 * h))
    edge = (x < mx) | (y < my) | (x + bw > w - mx) | (y + bh > h - my)
    # Specks of a few pixels are scanner noise or a halftone shadow, never a whole letter.
    dot = 0.002 * h
    edge |= (stats[:, cv2.CC_STAT_AREA] < 4) | ((bw <= dot) & (bh <= dot))
    edge[0] = False  # the background
    if edge.any():
        ink[edge[labels]] = 0
    return ink


def _runs(mask: NDArray[np.bool_], max_gap: int = 0) -> list[tuple[int, int]]:
    """Runs of True as (start, end) pairs, joining runs split by gaps up to `max_gap`."""
    runs: list[tuple[int, int]] = []
    start = None
    for i, on in enumerate(mask.tolist()):
        if on and start is None:
            start = i
        elif not on and start is not None:
            runs.append((start, i))
            start = None
    if start is not None:
        runs.append((start, len(mask)))
    joined: list[tuple[int, int]] = []
    for r in runs:
        if joined and r[0] - joined[-1][1] <= max_gap:
            joined[-1] = (joined[-1][0], r[1])
        else:
            joined.append(r)
    return joined


def find_columns(ink: NDArray[np.uint8], boards: list[BoardHit]) -> list[tuple[int, int]]:
    """Text columns from the vertical white space between them."""
    h, w = ink.shape
    filled = ink.copy()
    for b in boards:  # a board counts as ink, so blank squares don't open a gap
        x0, y0, x1, y1 = b.box
        filled[y0:y1, x0:x1] = 1
    profile = filled.sum(axis=0)
    # A gutter is not always blank: a heading, a running head or a long line can cross it.
    # It still has far less ink than the columns beside it.
    inked = profile[profile > 0]
    floor = 0.05 * float(np.median(inked)) if inked.size else 0.0
    has_ink = profile > max(1, int(0.002 * h), floor)
    # Gutters can be narrow (about 1% of the page in two-column books).
    runs = _runs(has_ink, max_gap=int(0.006 * w))
    # Text with the diagrams left out: a column holds text, not only diagrams.
    text = ink.copy()
    for b in boards:
        x0, y0, x1, y1 = b.box
        text[y0:y1, x0:x1] = 0
    text_profile = text.sum(axis=0)

    def has_text(x0: int, x1: int) -> bool:
        part = text_profile[x0:x1]
        if float(part.sum()) > 0.1 * float(profile[x0:x1].sum()) and float(part.mean()) > floor:
            return True
        # A column of exercises is nearly all diagrams. Its text stands over and under them; the
        # text of a diagram beside a column (its rank numbers, "White") is only next to it.
        clear = text[:, x0:x1].copy()
        for b in boards:
            if x0 <= (b.box[0] + b.box[2]) / 2 < x1:
                clear[b.box[1] : b.box[3]] = 0
        lines = [
            (y0, y1)
            for y0, y1 in _runs(clear.any(axis=1), max_gap=1)
            if y1 - y0 >= 3 and np.count_nonzero(clear[y0:y1].any(axis=0)) > 0.1 * (x1 - x0)
        ]
        return len(lines) >= CAPTION_LINES

    # Narrow runs (a diagram label beside the board, a page number) and runs that are only a
    # diagram (short lines of text beside a wide one) join their neighbour.
    min_w = 0.15 * w
    cols: list[list[int]] = []
    for x0, x1 in runs:
        if cols and (
            x1 - x0 < min_w
            or cols[-1][1] - cols[-1][0] < min_w
            or not has_text(x0, x1)
            or not has_text(cols[-1][0], cols[-1][1])
        ):
            cols[-1][1] = x1
        else:
            cols.append([x0, x1])
    # One wide column, or a narrow one (White's moves) split off beside it: look closer.
    if cols and max(b - a for a, b in cols) > 0.6 * (cols[-1][1] - cols[0][0]):
        gutter = _crossed_gutter(filled, cols[0][0], cols[-1][1]) or _crossed_gutter(
            _without_centred(filled, cols[0][0], cols[-1][1], boards),
            cols[0][0],
            cols[-1][1],
            text=0.25,
        )
        if gutter:
            cols = [[cols[0][0], gutter[0]], [gutter[1], cols[-1][1]]]
    return [(c[0], c[1]) for c in cols]


def _drop_rules(ink: NDArray[np.uint8], columns: list[tuple[int, int]]) -> None:
    """Take the line printed between two columns out of `ink`. It stands in the edge of one of
    them, where it joins all the lines of text beside it into one."""
    h, w = ink.shape
    reach = int(0.02 * w)
    for (_, x1), (x0, _) in zip(columns, columns[1:], strict=False):
        a, b = max(x1 - reach, 0), min(x0 + reach, w)
        _, labels, stats, _ = cv2.connectedComponentsWithStats(ink[:, a:b].copy(), connectivity=8)
        # In a scan it is often broken up, and leans a little.
        thin = (stats[:, 3] > 3 * stats[:, 2]) & (stats[:, 3] > 0.008 * h)
        thin[0] = False  # the background
        if stats[thin, 3].sum() > 0.15 * h:  # and not a few letters "l"
            ink[:, a:b][thin[labels]] = 0


def _without_centred(
    ink: NDArray[np.uint8], x0: int, x1: int, boards: list[BoardHit]
) -> NDArray[np.uint8]:
    """The page without its centred lines. A game's title can take four lines or more over both
    columns ("Game 12", the players, the place, the opening), which is too much for a gutter that
    only a few lines may cross. Lines of text in columns reach the page's sides."""
    out = ink.copy()
    rows = ink[:, x0:x1].any(axis=1)
    for y0, y1 in _runs(rows):
        if any(b.box[1] < y1 and y0 < b.box[3] for b in boards):
            continue
        xs = np.flatnonzero(ink[y0:y1, x0:x1].any(axis=0))
        lm, rm = xs[0] / (x1 - x0), 1 - (xs[-1] + 1) / (x1 - x0)
        if min(lm, rm) > 0.08 and abs(lm - rm) < 0.06:
            out[y0:y1] = 0
    return out


def _crossed_gutter(
    ink: NDArray[np.uint8], x0: int, x1: int, text: float = 0.35
) -> tuple[int, int] | None:
    """The gutter of a two-column page that looks like one column because titles and rules stand
    across it: a strip near the middle that is blank beside nearly every line of text. Letters
    run through any such strip of a real one-column page. `text`: the least text on both sides
    of it, as a share of the page's height."""
    h, w = ink.shape
    if x1 - x0 < 0.5 * w:
        return None
    strip = max(4, int(0.008 * w))
    lo, hi = x0 + int(0.35 * (x1 - x0)), x0 + int(0.65 * (x1 - x0))
    crossed = np.array([np.count_nonzero(ink[:, x : x + strip].any(axis=1)) for x in range(lo, hi)])
    best = int(crossed.min())
    middle = lo + int(np.median(np.flatnonzero(crossed == best)))
    beside = min(
        np.count_nonzero(ink[:, x0:middle].any(axis=1)),
        np.count_nonzero(ink[:, middle + strip : x1].any(axis=1)),
    )
    # A page with little text says too little: a few lines can leave a blank strip by chance.
    if beside < text * h or best > 0.045 * beside:
        return None
    clear = crossed <= 0.045 * beside
    a = b = middle - lo
    while a > 0 and clear[a - 1]:
        a -= 1
    while b + 1 < len(clear) and clear[b + 1]:
        b += 1
    return lo + a, lo + b + strip


def find_lines(ink: NDArray[np.uint8], x0: int, x1: int, boards: list[BoardHit]) -> list[Line]:
    """Text lines in one column (boards masked out), from the horizontal ink profile."""
    part = ink[:, x0:x1].copy()
    for b in boards:
        bx0, by0, bx1, by1 = b.box
        part[by0:by1, max(bx0 - x0, 0) : max(bx1 - x0, 0)] = 0
    profile = part.sum(axis=1)
    runs = [r for r in _runs(profile > 0, max_gap=1) if r[1] - r[0] >= 3]  # no specks
    if runs:
        usual = float(median([b - a for a, b in runs]))
        runs = [piece for r in runs for piece in _split_touching(profile, r, usual)]
    lines = []
    for y0, y1 in runs:
        xs = np.flatnonzero(part[y0:y1].any(axis=0))
        if xs.size:
            gap = int(np.diff(xs).max()) - 1 if xs.size > 1 else 0
            lines.append(Line(y0, y1, x0 + int(xs[0]), x0 + int(xs[-1]) + 1, gap=gap))
    return lines


def _split_touching(
    profile: NDArray[np.int64], run: tuple[int, int], usual: float
) -> list[tuple[int, int]]:
    """Lines set close together touch where a descender meets the ascender below it, and
    read as one tall line (which would then pass for a heading). Cut such a run where its
    ink is thinnest, if that is far thinner than the text around it."""
    y0, y1 = run
    if y1 - y0 < 1.6 * usual:
        return [run]
    lo, hi = y0 + int(0.4 * usual), y1 - int(0.4 * usual)
    if hi <= lo:
        return [run]
    cut = lo + int(np.argmin(profile[lo:hi]))
    body = float(np.median(profile[y0:y1]))
    if profile[cut] > 0.25 * body:
        return [run]  # one line in a large font
    return _split_touching(profile, (y0, cut), usual) + _split_touching(
        profile, (cut + 1, y1), usual
    )


def _mark_titles(col: Column, boards: list[BoardHit], body_h: float) -> None:
    """Game titles inside a column ("Tal-Portisch" over "Candidates Final, Bled 1965"):
    a short centred line after a blank line (or at the top of the column) with text right
    below it. They start a new game, so they stop a lesson's text like a heading. A
    diagram's caption is centred too, but sits right under the diagram; a table of moves is
    centred but has wide gaps between its columns."""
    if not col.lines or body_h <= 0:
        return
    # Measured against the text, not the column, which may take in some of the margin.
    left = min(ln.x0 for ln in col.lines)
    right = max(ln.x1 for ln in col.lines)
    width = right - left
    if width <= 0:
        return
    lines = col.lines
    for i, ln in enumerate(lines[:-1]):
        lm, rm = (ln.x0 - left) / width, (right - ln.x1) / width
        centred = lm > 0.15 and rm > 0.15 and abs(lm - rm) < 0.08
        after_gap = i == 0 or ln.y0 - lines[i - 1].y1 > 0.8 * body_h
        caption = any(0 <= ln.y0 - b.box[3] < 2.5 * body_h for b in boards)
        close_below = lines[i + 1].y0 - ln.y1 < 0.8 * body_h
        if centred and after_gap and close_below and not caption and ln.gap < body_h:
            ln.heading = True


def _captions(col: Column, boards: list[BoardHit], body_h: float) -> dict[int, int]:
    """The labels printed over diagrams ("No.2"): centred lines after a blank line, close above
    the diagram. They go with it, not with the text before it. Gives the top of the label by
    `id` of the board. When nothing but centred lines stands above the column's first diagram
    ("What would you have played?"), those are headings, not the end of an earlier lesson."""
    tops: dict[int, int] = {}
    if not col.lines or body_h <= 0:
        return tops
    left, right = min(ln.x0 for ln in col.lines), max(ln.x1 for ln in col.lines)
    width = max(1, right - left)

    def centred(ln: Line) -> bool:
        lm, rm = (ln.x0 - left) / width, (right - ln.x1) / width
        return min(lm, rm) > 0.05 and abs(lm - rm) < 0.08 and ln.gap < 1.5 * body_h

    for k, b in enumerate(sorted(boards, key=lambda b: b.box[1])):
        above = [ln for ln in col.lines if ln.y1 <= b.box[1]]
        over = [o.box[3] for o in boards if o.box[3] <= b.box[1]]
        since = max(over, default=0)  # the diagram before this one
        above = [ln for ln in above if ln.y0 >= since]
        if not above or b.box[1] - above[-1].y1 > 2.5 * body_h or not centred(above[-1]):
            continue
        i = len(above) - 1
        while i and above[i].y0 - above[i - 1].y1 < 0.8 * body_h:
            i -= 1
        if not all(centred(ln) for ln in above[i:]):
            continue  # the last line of a paragraph
        # Alone between two diagrams it goes with the nearer one.
        if i == 0 and over and above[0].y0 - since < b.box[1] - above[-1].y1:
            continue
        tops[id(b)] = above[i].y0
        if k == 0 and all(centred(ln) for ln in above[:i]):
            for ln in above[:i]:
                ln.heading = True
    return tops


def _mark_across(columns: list[Column], ink: NDArray[np.uint8]) -> None:
    """A centred line that runs over the gutter is a title over both columns: the text of each
    column stops there. (Without a text layer nothing else tells it from the text around it.)"""
    lined = [c for c in columns if c.lines]
    if len(lined) < 2:
        return
    x0 = min(ln.x0 for c in lined for ln in c.lines)
    x1 = max(ln.x1 for c in lined for ln in c.lines)
    for left, right in zip(columns, columns[1:], strict=False):
        for ln in [*left.lines, *right.lines]:
            row = np.flatnonzero(ink[ln.y0 : ln.y1, x0:x1].any(axis=0))
            lm, rm = row[0] / (x1 - x0), 1 - (row[-1] + 1) / (x1 - x0)
            over = ink[ln.y0 : ln.y1, left.x1 : max(right.x0, left.x1 + 1)].any()
            if over and min(lm, rm) > 0.12 and abs(lm - rm) < 0.06:
                ln.heading = True


def _page_furniture(columns: list[Column], body_h: float, height: int) -> None:
    """Take out running heads and page numbers, so they don't join a lesson's text.

    A running head is the page's first line, set apart from the text below it by a blank
    line, in every column that has a line at that height. A page number at the foot is the
    page's last line, set apart the same way and short. One limit: on a one-column page, a
    single line at the top followed by a gap can't be told from a running head, so it is
    dropped too.
    """
    lined = [c for c in columns if c.lines]
    if not lined or body_h <= 0:
        return
    gap = 1.2 * body_h
    for _ in range(2):  # dirt over the running head can pass for it
        lined = [c for c in columns if c.lines]
        if not lined:
            return
        top = min(c.lines[0].y0 for c in lined)
        firsts = [c for c in lined if c.lines[0].y0 < top + 0.5 * body_h]
        if any(
            c.lines[0].heading or (len(c.lines) > 1 and c.lines[1].y0 - c.lines[0].y1 <= gap)
            for c in firsts
        ):
            break
        for c in firsts:
            c.lines.pop(0)
        if top > 0.03 * height:
            break
    lined = [c for c in columns if c.lines]
    if not lined:
        return
    bottom = max(c.lines[-1].y1 for c in lined)
    for c in lined:
        last = c.lines[-1]
        short = last.x1 - last.x0 < 0.4 * (c.x1 - c.x0)
        apart = len(c.lines) == 1 or last.y0 - c.lines[-2].y1 > gap
        if last.y1 > bottom - 0.5 * body_h and short and apart:
            c.lines.pop()


def _mark_headings(lines: list[Line], items: list[TextItem] | None, body_h: float) -> None:
    """Headings: lines set clearly larger than the body text (sizes from the text layer when
    there is one, else line heights)."""
    if not items:
        for line in lines:
            line.heading = line.y1 - line.y0 > 1.5 * body_h
        return
    body = median(i.size for i in items)
    for line in lines:
        sizes = [
            i.size
            for i in items
            if line.y0 <= (i.box[1] + i.box[3]) / 2 < line.y1
            and i.box[0] < line.x1
            and i.box[2] > line.x0
        ]
        line.heading = bool(sizes) and max(sizes) > 1.3 * body


def _settle_headings(columns: list[Column], lines: list[TextLine], boards: list[BoardHit]) -> None:
    """With the page's own text, lines that only look like headings are told apart: "Notes by
    E. Lasker", "And wins.", a table's "White   Black" and the "Black" over a diagram are part of
    the game around them, and so are moves and full lines whose height was measured wrong."""
    if not lines:
        return
    body = median(t.size for t in lines)
    kept = {id(t) for t in without_running_head(lines)}
    head = [t for t in lines if id(t) not in kept]  # "French Defence   175" at the top
    for col in columns:
        while head and col.lines and col.lines[0].y1 <= max(t.y1 for t in head) + 0.3 * body:
            col.lines.pop(0)
        for i, ln in enumerate(col.lines):
            if not ln.heading:
                continue
            words = [
                t
                for t in lines
                if ln.y0 <= (t.y0 + t.y1) / 2 < ln.y1 and t.x0 < col.x1 and t.x1 > col.x0
            ]
            over_board = any(
                0 <= b.box[1] - ln.y1 < 1.5 * body and b.box[0] < ln.x1 and ln.x0 < b.box[2]
                for b in boards
            )
            label = len(words) < 2 and not any(" " in t.text for t in words)
            if (label and over_board) or ln.y1 - ln.y0 > 5 * body:  # or the frame of a picture
                ln.heading = False
                continue
            if not words:
                continue
            large = max(words, key=lambda t: len(t.text)).size >= 1.25 * body
            lm, rm = (ln.x0 - col.x0) / (col.x1 - col.x0), (col.x1 - ln.x1) / (col.x1 - col.x0)
            centred = lm > 0.1 and rm > 0.1 and abs(lm - rm) < 0.12
            above = ln.y0 - col.lines[i - 1].y1 if i else body
            below = col.lines[i + 1].y0 - ln.y1 if i + 1 < len(col.lines) else body
            no_words = not any(has_words(t.text) for t in words)
            first = min(words, key=lambda t: t.x0).text
            # "8 . . . PxBP", as a scan's own text has it: a number and one word beside it.
            row = len(words) == 2 and re.fullmatch(r"\d+\.?", first) and below < 0.8 * body
            if (
                any(not_a_title(t.text) for t in words)
                or not (large or centred)
                or len(words) > 2
                or (row and not any(" " in t.text for t in words))
                or all(t.text[:1].islower() for t in words)  # the end of a paragraph
                or (no_words and min(above, below) < 0.8 * body)
                or (no_words and any(re.search(r"[-–—x×]", t.text) for t in words))  # moves
            ):
                ln.heading = False


def _text_in(items: list[TextItem] | None, box: Box) -> str:
    if not items:
        return ""
    x0, y0, x1, y1 = box
    return " ".join(
        i.text
        for i in items
        if x0 <= (i.box[0] + i.box[2]) / 2 < x1 and y0 <= (i.box[1] + i.box[3]) / 2 < y1
    )


def detect_regions(img: Image.Image, items: list[TextItem] | None = None) -> PageRegions:
    gray = to_gray(img)
    h, w = gray.shape
    ink = _ink(gray)
    boards = find_boards(gray, PAGE_MIN_AREA)
    found = find_columns(ink, boards)
    _drop_rules(ink, found)
    columns = [Column(x0, x1) for x0, x1 in found]
    for col in columns:
        col.lines = find_lines(ink, col.x0, col.x1, boards)
    all_lines = [ln for c in columns for ln in c.lines]
    body_h = median([ln.y1 - ln.y0 for ln in all_lines]) if all_lines else 0.0
    for col in columns:
        # Dirt or a thin rule is not a line of text (and would pass for the page's first).
        col.lines = [ln for ln in col.lines if ln.y1 - ln.y0 >= 0.3 * body_h]
        _mark_headings(col.lines, items, body_h)
    _page_furniture(columns, body_h, h)
    _mark_across(columns, ink)
    for col in columns:
        _mark_titles(
            col, [b for b in boards if col.x0 <= (b.box[0] + b.box[2]) / 2 < col.x1], body_h
        )
    label_top: dict[int, int] = {}
    for col in columns:
        mine = [b for b in boards if col.x0 <= (b.box[0] + b.box[2]) / 2 < col.x1]
        label_top |= _captions(col, mine, body_h)
    # Games that start at their title, from the page's own text (pipeline/titles.py).
    words = text_lines(items, [b.box for b in boards]) if items else []
    starts = game_starts(words, [(c.x0, c.x1) for c in columns])
    _settle_headings(columns, words, boards)
    spans = {id(s): _span(s, columns, body_h) for s in starts}
    for s in starts:
        if len(spans[id(s)]) > 1:
            s.under = _title_end(s, columns[spans[id(s)][0]], columns[spans[id(s)][1]], ink)
    # Text that reaches this far down fills its column, so the lesson may go on elsewhere.
    # Pages have about the same margin at the top and the bottom.
    top_margin = min(
        [c.lines[0].y0 for c in columns if c.lines] + [b.box[1] for b in boards], default=0
    )
    content_end = h - top_margin - 3 * body_h

    def column_of(b: BoardHit) -> int:
        cx = (b.box[0] + b.box[2]) / 2
        return min(
            range(len(columns)),
            key=lambda i: 0 if columns[i].x0 <= cx < columns[i].x1 else abs(cx - columns[i].x0),
        )

    by_col: dict[int, list[BoardHit]] = {}
    for b in boards:
        by_col.setdefault(column_of(b), []).append(b)

    def stop_after(ci: int, y: int) -> int:
        """Where text that starts at `y` in column `ci` ends: the next diagram or heading."""
        col = columns[ci]
        stops = [label_top.get(id(b), b.box[1]) for b in by_col.get(ci, []) if b.box[1] > y]
        stops += [ln.y0 for ln in col.lines if ln.heading and ln.y0 > y]
        stops += [s.y0 for s in starts if ci in spans[id(s)] and s.y0 > y]
        return min(stops, default=h)

    pad = max(2, int(0.004 * h))
    across = [s.y0 for s in starts if len(spans[id(s)]) > 1]

    def fills(stop: int, bottom: int) -> bool:
        """Whether text that ends at `bottom`, before a stop, goes on in the next column: it
        reaches the foot of the page, or a title that stands over several columns."""
        if stop == h:
            return bool(bottom >= content_end)
        return any(abs(stop - y) < 2 * pad for y in across) and bool(stop - bottom <= 6 * body_h)

    def head_of(ci: int) -> tuple[Box, bool, bool] | None:
        """The text at the top of column `ci`, before its first diagram or heading, whether it
        fills the column, and whether that is down to the foot of the page."""
        col = columns[ci]
        end = stop_after(ci, -1)
        lines = [ln for ln in col.lines if ln.y1 <= end]
        if len(lines) < MIN_HEAD_LINES:
            return None
        box = (col.x0, lines[0].y0, col.x1, lines[-1].y1)
        return box, fills(end, lines[-1].y1), end == h

    def run_on(ci: int, foot: bool) -> tuple[list[Box], bool]:
        """Text that goes on after column `ci` is full: the heads of the next columns, as
        long as each fills its column, and whether it then goes on to the next page. `foot`:
        column `ci` is full down to the foot of the page, not to a title over the columns."""
        boxes: list[Box] = []
        for nxt in range(ci + 1, len(columns)):
            head = head_of(nxt)
            if head is None:
                return boxes, False
            box, full, to_foot = head
            boxes.append(grow(box))
            foot = foot and to_foot
            if not full:
                return boxes, False
        return boxes, foot

    regions: list[LessonRegion] = []
    xpad = max(2, int(0.008 * w))

    def grow(b: Box) -> Box:
        """A border just outside the text and the diagram, not on them."""
        return (max(b[0] - xpad, 0), max(b[1] - pad, 0), min(b[2] + xpad, w), min(b[3] + pad, h))

    def lines_in(box: Box) -> int:
        return sum(
            1
            for c in columns
            for ln in c.lines
            if box[0] <= (ln.x0 + ln.x1) / 2 < box[2] and box[1] <= ln.y0 and ln.y1 <= box[3]
        )

    for ci, col in enumerate(columns):
        col_boards = sorted(by_col.get(ci, []), key=lambda b: (b.box[1], b.box[0]))
        for b in col_boards:
            bx0, by0, bx1, by1 = b.box
            # Diagrams side by side share the column: split it half-way between them.
            row = [o for o in col_boards if abs(o.box[1] - by0) < 0.5 * (by1 - by0)]
            row.sort(key=lambda o: o.box[0])
            k = row.index(b)
            x0 = col.x0 if k == 0 else (row[k - 1].box[2] + bx0) // 2
            x1 = col.x1 if k == len(row) - 1 else (bx1 + row[k + 1].box[0]) // 2
            # Text below the diagram, up to the next diagram (in any row below) or heading.
            stop = stop_after(ci, by1 - 1)
            below = [ln for ln in col.lines if ln.y0 >= by1 - pad and ln.y1 <= stop]
            if len(row) > 1:
                below = [ln for ln in below if x0 <= (ln.x0 + ln.x1) / 2 < x1]
            bottom = below[-1].y1 if below else by1
            # The label and side marker beside the diagram may start a little above it.
            beside = [ln for ln in col.lines if ln.y1 > by0 and ln.y0 < by1]
            top = min([label_top.get(id(b), by0)] + [ln.y0 for ln in beside])
            boxes: list[Box] = [grow((x0, top, x1, bottom))]
            # A diagram at the foot of a column (with or without text under it) goes on in
            # the next column, or on the next page after the last one.
            reaches_end = len(row) == 1 and fills(stop, bottom)
            continues = False
            # (A diagram alone, as in a photo of just the board, goes on nowhere.)
            text_elsewhere = any(ln.y1 <= by0 or ln.y0 >= by1 for c in columns for ln in c.lines)
            if reaches_end and text_elsewhere:
                more, continues = run_on(ci, stop == h)
                boxes += more

            text = " ".join(_text_in(items, box) for box in boxes)
            n_lines = len(below) + sum(lines_in(box) for box in boxes[1:])
            # A lesson has move numbers in its text (or, without a text layer, a few lines).
            # Text that goes on to the next page may have them there.
            lesson = (bool(MOVE_NUMBER.search(text)) if items else n_lines >= 3) or continues
            kind: Literal["lesson", "position"] = "lesson" if lesson else "position"
            regions.append(
                LessonRegion(
                    id=f"r{len(regions) + 1}",
                    boxes=boxes,
                    board_box=b.box,
                    kind=kind,
                    score=round(min(1.0, b.score * 1.6), 2),
                    continues=continues,
                )
            )

    flow = _Flow(columns, by_col, starts, spans, words, body_h, content_end, h)
    ids = {id(b): r.id for b, r in zip(_in_columns(by_col), regions, strict=True)}
    for s in starts:
        walked = flow.game(s)
        if walked is None:
            continue
        regions.append(
            LessonRegion(
                id=f"t{spans[id(s)][0] + 1}-{round(1000 * s.y0 / h)}",
                boxes=[grow(b) for b in walked.parts],
                board_box=None,
                kind="lesson",
                score=1.0,
                continues=walked.continues,
                boards=[b.box for b in walked.boards],
                holds=[ids[id(b)] for b in walked.boards],
                title=grow((s.x0, s.y0, s.x1, s.under)) if len(spans[id(s)]) > 1 else None,
            )
        )
    game_lead = None
    if items:
        walked = flow.lead()
        if walked.boards or len(walked.parts) > 1:
            game_lead = GameLead(
                [grow(b) for b in walked.parts],
                walked.continues,
                [b.box for b in walked.boards],
                [ids[id(b)] for b in walked.boards],
            )
    rest = [([grow(b) for b in w.parts], w.continues) for w in flow.rest()]

    lead_parts: list[Box] = []
    lead_continues = False
    head = head_of(0) if columns else None
    if head:
        box, full, to_foot = head
        lead_parts.append(grow(box))
        if full:
            more, lead_continues = run_on(0, to_foot)
            lead_parts += more
    # Borders grown around text in neighbouring columns can run into each other in a narrow
    # gutter: pull them apart so no border overlaps another (and no crop takes in the
    # neighbouring column's edge). A diagram inside a game is drawn only without that game, so
    # its border and the game's don't push each other away.
    held = {i for r in regions for i in r.holds} | set(game_lead.holds if game_lead else [])

    def pull_apart(groups: list[list[Box]]) -> list[list[Box]]:
        flat = separate_boxes(
            [b for g in groups for b in g],
            gap=max(2, int(0.004 * w)),
            most=max(4, int(0.03 * w)),
        )
        out = []
        for g in groups:
            out.append(flat[: len(g)])
            flat = flat[len(g) :]
        return out

    *boxes_of, lead_parts = pull_apart(
        [r.boxes for r in regions if r.id not in held] + [lead_parts]
    )
    for r, own in zip([r for r in regions if r.id not in held], boxes_of, strict=True):
        r.boxes = own
    if held:
        *boxes_of, _ = pull_apart([r.boxes for r in regions if not r.holds] + [lead_parts])
        for r, own in zip([r for r in regions if not r.holds], boxes_of, strict=True):
            if r.id in held:
                r.boxes = own
    if game_lead:
        game_lead.parts = pull_apart(
            [game_lead.parts] + [r.boxes for r in regions if r.id not in held]
        )[0]
    return PageRegions(
        w,
        h,
        regions,
        [(c.x0, c.x1) for c in columns],
        lead_parts,
        lead_continues,
        game_lead,
        rest,
    )


def _span(start: Start, columns: list[Column], body_h: float) -> list[int]:
    """The columns a title stands over: one, or several for a title across the page."""
    over = [
        i
        for i, c in enumerate(columns)
        if min(c.x1, start.x1) - max(c.x0, start.x0)
        > min(1.5 * body_h, 0.3 * (start.x1 - start.x0))
    ]
    if over:
        return list(range(over[0], over[-1] + 1))
    cx = (start.x0 + start.x1) / 2
    return [min(range(len(columns)), key=lambda i: abs((columns[i].x0 + columns[i].x1) / 2 - cx))]


def _title_end(s: Start, left: Column, right: Column, ink: NDArray[np.uint8]) -> int:
    """Where a title over two columns ends, with the lines right under it that also run over the
    gutter (the place and the date can be a line as wide as the page)."""
    end = s.under or s.y1
    for ln in [ln for ln in left.lines if ln.y0 >= end - 2][:3]:
        if not ink[ln.y0 : ln.y1, left.x1 : max(right.x0, left.x1 + 1)].any():
            break
        end = ln.y1
    return end


def _in_columns(by_col: dict[int, list[BoardHit]]) -> list[BoardHit]:
    """The page's boards in the order their regions get their ids: column by column."""
    return [
        b for ci in sorted(by_col) for b in sorted(by_col[ci], key=lambda b: (b.box[1], b.box[0]))
    ]


@dataclass
class _Walked:
    parts: list[Box]
    boards: list[BoardHit]  # diagrams on the way that belong to the same game
    continues: bool
    moves: bool = False  # there are moves in the text


class _Flow:
    """The page in reading order, to follow a game over its diagrams.

    A title across both columns splits the page into bands: the text above it is read column
    by column, then the text below it. Within a band the text goes down a column and on at the
    top of the next one.
    """

    def __init__(
        self,
        columns: list[Column],
        by_col: dict[int, list[BoardHit]],
        starts: list[Start],
        spans: dict[int, list[int]],
        text: list[TextLine],
        body_h: float,
        content_end: float,
        height: int,
    ) -> None:
        self.columns, self.by_col, self.starts, self.spans = columns, by_col, starts, spans
        self.body_h, self.content_end = body_h, content_end
        self.text = text
        cuts = sorted(s.y0 for s in starts if len(spans[id(s)]) > 1)
        self.bands = list(zip([0, *cuts], [*cuts, height], strict=True))
        # (column, top, bottom) in reading order
        self.stretches = [(ci, a, b) for a, b in self.bands for ci in range(len(columns))]
        # Diagrams with no moves under them: with several on a page, it is a page of exercises.
        self.bare = sum(self._number_after(b) is None for b in _in_columns(by_col))

    def _words(self, ci: int, y0: float, y1: float) -> list[str]:
        """The text lines of column `ci` between two heights."""
        c = self.columns[ci]
        return [
            t.text
            for t in self.text
            if y0 <= (t.y0 + t.y1) / 2 < y1 and c.x0 - 2 <= (t.x0 + t.x1) / 2 < c.x1 + 2
        ]

    def _where(self, b: BoardHit) -> int:
        """The stretch a diagram is in."""
        ci = next(i for i, boards in self.by_col.items() if any(o is b for o in boards))
        return next(
            k for k, (c, top, end) in enumerate(self.stretches) if c == ci and top <= b.box[1] < end
        )

    def _number_after(self, b: BoardHit) -> int | None:
        """The first move number after a diagram, up to the next diagram or title."""
        k = self._where(b)
        y = float(b.box[3])
        for ci, top, end in self.stretches[k:]:
            y = max(y, top)
            stops = [o.box[1] for o in self.by_col.get(ci, []) if y <= o.box[1] < end]
            stops += [s.y0 for s in self.starts if ci in self.spans[id(s)] and y <= s.y0 < end]
            for words in self._words(ci, y, min(stops, default=end)):
                n = move_number(words)
                if n is not None:
                    return n
            if stops:
                return None
            y = 0.0
        return None

    def _joins(self, b: BoardHit, before: list[str], beside: list[str], titled: bool) -> bool:
        """Whether a diagram belongs to the game that runs above it, whose lines so far on this
        page are `before`: the move numbers go on after it. Numbers that start again, a game that
        has ended, or a page of exercises make it a lesson of its own. So does a title right over
        a diagram (`titled`: "Game 12", then the position after move 22)."""
        if titled and not any(shows_moves(t) for t in before + beside):
            return False
        after = self._number_after(b)
        if after is None:  # the final position, or a diagram at the foot of the page
            return self.bare < 2
        if after == 1:
            return False
        last = next((n for t in reversed(before) if (n := move_number(t)) is not None), None)
        if last is not None and abs(after - last) <= 3:
            return True
        ended = any(is_result(t) for t in before)
        return not ended and (last is None or after > last)

    def walk(
        self,
        k: int,
        y: int,
        *,
        title_end: int | None = None,
        under: int | None = None,
        join: bool = True,
    ) -> _Walked:
        """Follow the text from height `y` in stretch `k` until something else starts.
        `title_end`: the text starts with a title that ends there, whose own lines are no stop.
        `under`: that title stands over several columns, which all start at this height."""
        out = _Walked([], [], False)
        before: list[str] = []
        quiet = y if title_end is None else title_end + 8 * self.body_h
        for j in range(k, len(self.stretches)):
            ci, top, bottom = self.stretches[j]
            first = j == k or (under is not None and top == self.stretches[k][1])
            if first:  # right under the title
                top = max(top, y if under is None else under)
            col = self.columns[ci]
            stops = [bottom]
            stops += [
                s.y0
                for s in self.starts
                if ci in self.spans[id(s)] and top <= s.y0 < bottom and not (j == k and s.y0 <= y)
            ]
            stops += [
                ln.y0
                for ln in col.lines
                if ln.heading and top <= ln.y0 < bottom and not (first and ln.y0 <= quiet)
            ]
            end = min(stops)
            boards = [b for b in self.by_col.get(ci, []) if top <= b.box[1] < end]
            inside: list[BoardHit] = []
            at: float = top
            for b in sorted(boards, key=lambda b: b.box[1]):
                before += self._words(ci, at, b.box[1])
                at = b.box[3]
                beside = self._words(ci, b.box[1], b.box[3])  # a column of moves next to it
                if not (join and self._joins(b, before, beside, title_end is not None)):
                    end = b.box[1]
                    break
                before += beside
                inside.append(b)
            before += self._words(ci, at, end)
            out.moves = out.moves or any(shows_moves(t) for t in before)
            held = [ln for ln in col.lines if ln.y0 >= top - 1 and ln.y1 <= end + 1]
            tops = [ln.y0 for ln in held] + [b.box[1] for b in inside]
            if j == k and title_end is not None and under is None:
                tops.append(top)
            if tops:
                foot = max([ln.y1 for ln in held] + [b.box[3] for b in inside], default=top + 1)
                x0 = min([col.x0] + [b.box[0] for b in inside])
                x1 = max([col.x1] + [b.box[2] for b in inside])
                out.parts.append((x0, min(tops), x1, foot))
                out.boards += inside
            if end < bottom:
                return out
            # Every column under a title over them all is that game's, also when they are short.
            following = self.stretches[j + 1][1] if j + 1 < len(self.stretches) else None
            goes_on = under is not None and following == self.stretches[k][1]
            last_band = bottom == self.stretches[-1][2]
            if last_band and not goes_on and (not tops or out.parts[-1][3] < self.content_end):
                return out
        out.continues = bool(out.parts)
        return out

    def game(self, s: Start) -> _Walked | None:
        """The game that starts at a title, or None for a title without moves under it: the one
        over a diagram is the diagram's caption."""
        span = self.spans[id(s)]
        k = next(
            k
            for k, (ci, top, bottom) in enumerate(self.stretches)
            if ci == span[0] and top <= s.y0 < bottom
        )
        under = s.under if len(span) > 1 else None
        walked = self.walk(k, s.y0, title_end=s.y1, under=under)
        return walked if walked.parts and (walked.moves or walked.continues) else None

    def lead(self) -> _Walked:
        return self.walk(0, 0)

    def rest(self) -> list[_Walked]:
        """Text under headings that start no game."""
        found = []
        for k, (ci, top, bottom) in enumerate(self.stretches):
            heads = [ln for ln in self.columns[ci].lines if ln.heading and top <= ln.y0 < bottom]
            last = -1e9
            for ln in heads:
                near = ln.y0 - last < 3 * self.body_h
                last = ln.y1
                if near or any(
                    ci in self.spans[id(s)] and s.y0 - 2 <= ln.y0 <= s.y1 + 8 * self.body_h
                    for s in self.starts
                ):
                    continue
                walked = self.walk(k, ln.y0, title_end=ln.y1, join=False)
                if walked.parts:
                    found.append(walked)
        return found


def separate_boxes(boxes: list[Box], gap: int, most: int) -> list[Box]:
    """The boxes with small overlaps taken out: two boxes that overlap (or come closer than
    `gap`) by at most `most` on one side are cut back to `gap` apart, half-way between them.
    Bigger overlaps (a box inside another) are left as they are. The rule is the same in the
    browser (lib/books.ts separateBoxes), for books scanned before it."""
    out = [list(b) for b in boxes]
    for i in range(len(out)):
        for j in range(i + 1, len(out)):
            a, b = out[i], out[j]
            ox = min(a[2], b[2]) - max(a[0], b[0]) + gap
            oy = min(a[3], b[3]) - max(a[1], b[1]) + gap
            if ox <= 0 or oy <= 0:
                continue
            axis = 0 if ox <= oy else 1
            over = ox if axis == 0 else oy
            if over > most + gap:
                continue
            first, second = (a, b) if a[axis] + a[axis + 2] <= b[axis] + b[axis + 2] else (b, a)
            mid = (first[axis + 2] + second[axis]) / 2
            first[axis + 2] = int(mid - gap / 2)
            second[axis] = int(mid + gap / 2 + 0.5)
    return [(b[0], b[1], b[2], b[3]) for b in out]


def crop_region(img: Image.Image, region: LessonRegion) -> Image.Image:
    """The region as one image: its boxes stacked top to bottom."""
    return stack([img.crop(box) for box in region.boxes])


def split_lesson(img: Image.Image) -> Layout:
    """A photo or crop of one lesson → diagram, side marker and text (PRD §7.1).

    When the photo holds several diagrams, only the largest one's region is read, so the
    text of the other lessons on the page doesn't end up in this one.
    """
    if len(find_boards(to_gray(img))) <= 1:
        return split_page(img)
    regions = [r for r in detect_regions(img).regions if r.board_box]
    if not regions:
        return split_page(img)

    def area(r: LessonRegion) -> int:
        x0, y0, x1, y1 = r.board_box or (0, 0, 0, 0)
        return (x1 - x0) * (y1 - y0)

    return split_page(crop_region(img, max(regions, key=area)))
