# SPDX-License-Identifier: GPL-3.0-or-later
"""Where a game starts on a book page, from the page's own text (PRD §24.3).

A game has a title ("Game 12", "Tal-Larsen", "J. Mason v. Dr. Tarrasch") with move 1 under it,
and often no diagram near it. These rules find such titles without any model: they look for a
first move, then walk up to the short, centred lines above it. The words are only a help, so
books in other languages and with other headings ("Table No. 5") are found too.

They need text: a scan without a text layer gives no starts here, and the reader marks one by
hand (frontend lib/lessonStarts.ts).
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from statistics import median
from typing import Protocol

Box = tuple[int, int, int, int]  # x0, y0, x1, y1 in page pixels


class Item(Protocol):
    """A run of text on the page (regions.TextItem)."""

    text: str
    box: Box
    size: float
    bold: bool


@dataclass
class TextLine:
    y0: int
    y1: int
    x0: int
    x1: int
    text: str
    size: float
    bold: bool = False


@dataclass
class Start:
    """A game's title: its first line, and the lines the title takes up."""

    y0: int
    y1: int
    x0: int
    x1: int
    text: str
    # Where the lines that stand over the whole page's text end. The players' names over the moves
    # in one column can be a part of the title too, further down.
    under: int = 0


# A piece and where it goes, as books print it: "Nf3", "Kt—KB3", "P to Q 4", "♘f3", "Castles".
_MOVE = (
    r"(?:[KQRBNSTLDCAFP♔-♟]\b|[KQRBNSTLDCAF♔-♟]?[a-h1-8]?[x×:]?[a-h][1-8]|[KQ]?\.? ?Kt"
    r"|[0O]\s?[-–—]\s?[0O]|Castles)"
)
# White's first move from the starting position: a pawn or a knight, in any notation. Scanned
# text often has "I" or "l" for the number.
_FIRST_MOVE = re.compile(
    r"^\W{0,3}[1Il]\W{0,3}\s*(?:[a-h]\s?[234]\b|P\b|[KQ]?\.? ?K\s?t\b|[KQ]?\.? ?Kt"
    r"|[NSCK♘♞♙♟]\s?[acfh]3\b)"
)
_MOVE_1 = re.compile(rf"(?<!\w)1\s?\.?\s?{_MOVE}")
_NUMBER = re.compile(rf"^\W{{0,3}}(\d{{1,3}})\W{{0,3}}\s*(?:{_MOVE}|[.…]{{2,}}|(?:\. ){{2,}})")
_WORDS = r"games?|partien?|partidas?|partita|partite|partija|партия|jogo|parti"
_LABEL = re.compile(rf"^\W*(?:{_WORDS})\W+(?:n\W?[ro0°º]?\W*|№\s*)?(?:\d{{1,3}}|[IVXLC]+)\b", re.I)
_SIDES = re.compile(
    r"\b(?:white|wei(?:ss|ß)|blanc(?:as|os|s)?|bianco)\b.*\b(?:black|schwarz|negr[ao]s|noirs?|nero)\b",
    re.I,
)
# Short centred lines inside a game that are not its title: who wins, whose notes, a variation.
_NOT_TITLE = re.compile(
    r"^\W*(?:notes?\b|(?:and |und )?(?:white|black|weiss|weiß|schwarz)\b"
    r"|(?:and|und|or|if|oder|for)\b"
    r"|position\b|diagram|stellung|adjourned|\(?[a-dA-D]\W{0,2}$|variation|continued|\d+[hm]\b)",
    re.I,
)
_RESULT = re.compile(
    r"\b(?:1\s?[-–—:]\s?0|0\s?[-–—:]\s?1|1/2|resign(?:s|ed)?|drawn|draw|surrender(?:s|ed)?"
    r"|abandoned|(?:and|must) wins?|aufgegeben|gibt auf|remis|tablas|abandonan?|abandonnent"
    r"|nulle|patta)\b|½",
    re.I,
)
# Moves in the middle of a line: "R(Kt6)toKt2", "29 RxKt", "exd5".
_MOVES_IN = re.compile(
    r"[x×][KQRBNP]|[a-h][x×][a-h][1-8]|to ?(?:[KQRB]|Kt) ?\d|^\W*\d{1,3}\W? ?[KQRBNP]"
)
_LETTERS = re.compile(r"[^\W\d_]")


def text_lines(items: Sequence[Item], boards: Sequence[Box] = ()) -> list[TextLine]:
    """The page's text in lines, top to bottom. Runs at one height that stand well apart (the
    two columns of a page, or of a table of moves) are lines of their own. Text on a diagram
    (coordinates, a board set in a chess font) is left out."""

    def on_board(i: Item) -> bool:
        cx, cy = (i.box[0] + i.box[2]) / 2, (i.box[1] + i.box[3]) / 2
        return any(b[0] <= cx < b[2] and b[1] <= cy < b[3] for b in boards)

    runs = [i for i in items if i.text.strip() and not on_board(i)]
    if not runs:
        return []
    size = median(i.size for i in runs)
    rows: list[tuple[float, list[Item]]] = []
    for i in sorted(runs, key=lambda i: i.box[1] + i.box[3]):
        cy = (i.box[1] + i.box[3]) / 2
        if rows and cy - rows[-1][0] < 0.5 * size:
            rows[-1][1].append(i)
        else:
            rows.append((cy, [i]))
    lines: list[TextLine] = []
    for _, row in rows:
        row.sort(key=lambda i: i.box[0])
        group = [row[0]]
        for i in row[1:]:
            if i.box[0] - max(g.box[2] for g in group) > 3 * size:
                lines.append(_line(group))
                group = [i]
            else:
                group.append(i)
        lines.append(_line(group))
    return sorted(lines, key=lambda ln: (ln.y0, ln.x0))


def _line(runs: list[Item]) -> TextLine:
    return TextLine(
        min(i.box[1] for i in runs),
        max(i.box[3] for i in runs),
        min(i.box[0] for i in runs),
        max(i.box[2] for i in runs),
        re.sub(r"\s+", " ", " ".join(i.text for i in runs)).strip(),
        median(i.size for i in runs),
        all(i.bold for i in runs),
    )


def is_first_move(text: str) -> bool:
    return bool(_FIRST_MOVE.match(text))


def move_number(text: str) -> int | None:
    """The move number a line starts with ("23. Kt—R4", "23 .... Kf7"), or None."""
    m = _NUMBER.match(text)
    return int(m[1]) if m and int(m[1]) > 0 else None


def shows_moves(text: str) -> bool:
    """Whether a line shows that a game's moves are here: it starts with one, has move 1 in it,
    or is the "White   Black" over them (which stays readable where a scan garbled the moves)."""
    return (
        move_number(text) is not None
        or is_first_move(text)
        or bool(_MOVE_1.search(text) or _SIDES.search(text) or _SIDE.match(text))
    )


def is_result(text: str) -> bool:
    """A short line that ends a game: "1-0", "White resigns.", "Drawn"."""
    return len(text) < 40 and bool(_RESULT.search(text))


def has_words(text: str) -> bool:
    """Whether there is a real word in the line, not only moves ("Kt—QKtsq") and numbers."""
    return bool(re.search(r"(?<!\w)(?!\w*Kt)[^\W\d_]{4,}", text))


def not_a_title(text: str) -> bool:
    """A line that belongs to the game around it, however it is set."""
    return (
        bool(_NOT_TITLE.match(text))
        or is_result(text)
        or bool(_SIDES.search(text))
        or move_number(text) is not None
        or is_first_move(text)
        or bool(_MOVES_IN.search(text))
    )


def without_running_head(lines: list[TextLine]) -> list[TextLine]:
    """The lines without the page's running head: a first row that holds a page number."""
    if not lines:
        return lines
    size = median(ln.size for ln in lines)
    row = [ln for ln in lines if ln.y0 < lines[0].y1 - 0.2 * size]
    number = re.compile(r"^\W*(?:\d{1,4}|[ivxlc]+)\W*$|^\d{1,4}\s+\S|\S\s+\d{1,4}$")
    if len(row) < len(lines) and any(number.search(ln.text) for ln in row):
        return [ln for ln in lines if ln not in row]
    return lines


def game_starts(lines: list[TextLine], columns: list[tuple[int, int]]) -> list[Start]:
    """The titles of the games that start on this page, in the order of the lines."""
    every = lines
    lines = without_running_head(lines)
    topmost = lines[0] if len(lines) == len(every) and lines else None  # may be a running head
    if len(lines) < 2 or not columns:
        return []
    size = median(ln.size for ln in lines)
    body = [ln for ln in lines if len(ln.text) > 25] or lines
    left, right = min(ln.x0 for ln in body), max(ln.x1 for ln in body)

    def frame(ln: TextLine) -> tuple[int, int]:
        """The column a line is in, or the whole text for one that crosses columns."""
        for x0, x1 in columns:
            if ln.x0 >= x0 - size and ln.x1 <= x1 + size:
                return x0, x1
        return left, right

    def centred_in(ln: TextLine | Start, x0: int, x1: int) -> bool:
        w = max(x1 - x0, 1)
        lm, rm = (ln.x0 - x0) / w, (x1 - ln.x1) / w
        return lm > 0.04 and rm > 0.04 and abs(lm - rm) < 0.16

    def centred(ln: TextLine) -> bool:
        return centred_in(ln, *frame(ln)) or centred_in(ln, left, right)

    def titleish(ln: TextLine, *, over_moves: bool = False) -> bool:
        letters = len(_LETTERS.findall(ln.text))
        return (
            letters >= 3
            and len(ln.text) < 75
            and letters > 0.5 * len(ln.text.replace(" ", ""))
            and not not_a_title(ln.text)
            and (centred(ln) or (over_moves and bool(_LABEL.match(ln.text))))
        )

    def above(i: int) -> list[TextLine]:
        """The title lines right above line `i`, nearest first."""
        got: list[TextLine] = []
        at = lines[i]
        x0, x1 = frame(at)
        y = at.y0
        for ln in reversed(lines[:i]):
            if ln.y1 > y + 0.5 * size:
                continue  # beside it
            if (ln.x1 < x0 or ln.x0 > x1) and not centred_in(ln, left, right):
                continue  # in another column (a title may stand across both)
            if y - ln.y1 > (3.5 if not got else 2.2) * size or at.y0 - ln.y0 > 12 * size:
                break
            if titleish(ln, over_moves=True):
                got.append(ln)
            elif got or not (_SIDES.search(ln.text) or _SIDE.match(ln.text)):
                break
            y = min(y, ln.y0)
        return got

    found: list[Start] = []

    def add(title: list[TextLine]) -> None:
        top = min(title, key=lambda ln: ln.y0)
        for s in found:
            # The players' names under a title found already are the same start, also when the
            # title stands across both columns and the names in one of them.
            if abs(s.y0 - top.y0) < 8 * size and (
                _overlap(s, top) or centred_in(s, left, right) or centred_in(top, left, right)
            ):
                s.y1 = max(s.y1, *(ln.y1 for ln in title))
                over_page(s, title)
                return
        s = Start(
            top.y0,
            max(ln.y1 for ln in title),
            min(ln.x0 for ln in title),
            max(ln.x1 for ln in title),
            top.text,
        )
        over_page(s, title)
        found.append(s)

    def over_page(s: Start, title: list[TextLine]) -> None:
        """A title in the middle of the page is as wide as its longest line there: "Game 2" alone
        can miss a column it stands over."""
        if not centred_in(s, left, right):
            return
        for ln in title:
            if centred_in(ln, left, right):
                s.x0, s.x1 = min(s.x0, ln.x0), max(s.x1, ln.x1)
                s.under = max(s.under, ln.y1)

    for i, ln in enumerate(lines):
        # "White" and "Black" over the moves say the same as a first move, which old scans often
        # garble.
        first = is_first_move(ln.text)
        if first or _SIDES.search(ln.text) or _SIDE.match(ln.text):
            title = above(i)
            if not first and title and title[-1] is topmost and not _LABEL.match(title[-1].text):
                continue  # a running head over a table of moves that goes on from the last page
            if title:
                add(title)
        elif _LABEL.match(ln.text) and titleish(ln) and len(ln.text) < 60:
            add([ln])
    return sorted(found, key=lambda s: (s.y0, s.x0))


_SIDE = re.compile(
    r"^\W*(?:white|black|wei(?:ss|ß)|schwarz|blanc(?:as|os|s)?|negr[ao]s|noirs?|bianco|nero)\b\W*"
    r"(?:\(.*\)\W*)?$",
    re.I,
)


def _overlap(s: Start, ln: TextLine) -> bool:
    return s.x0 < ln.x1 and ln.x0 < s.x1
