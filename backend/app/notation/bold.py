# SPDX-License-Identifier: GPL-3.0-or-later
"""Settle which moves are the main line when the bold in a reading can't be right.

The book prints the game's moves in bold, and a reader sometimes misses the bold of one move
or adds it to a move in a sentence. Either breaks the game: with "19.♖f6!!" not bold, the main
line starts at Black's reply, and nothing after it can be played.

So a reading has up to three versions: the bold as read, the moves the AI reader named as the
main line (`NormalizedText.main_line`), and the paragraphs that open with the next move of the
game (notation/main_line.py). All three only move the bold between moves that are printed on the
page: no move is ever added, so a move the reader made up changes nothing. Whichever plays
best on the board is kept, and the bold as read wins a tie.
"""

import re
from collections.abc import Callable

from app.notation.merge import UNREADABLE, Score, score
from app.notation.tokens import SAN_RE, Token, is_gap, tokenize
from app.text.normalized import NormalizedText, Run, normalize_text

_CLAIM = re.compile(rf"(\d{{1,3}})\s*(\.\.\.|\.)?\s*({SAN_RE})")

Label = tuple[int, bool]  # move number, Black's move


def settle_main_line(
    read: NormalizedText,
    normalize: Callable[[NormalizedText], NormalizedText],
    rate: Callable[[NormalizedText], Score],
) -> NormalizedText:
    """`read` with the bold that plays best (see the module docstring). `normalize` is the
    book style's, which finds the main line of a text without bold."""
    had_bold = _bold_moves(read) > 0
    best = normalize(read)
    best_score = rate(best)
    claimed = claimed_main_line(read, read.main_line)
    # Bold moves left off the main line are a sign too: with "19.e5" of the introduction in
    # bold, the game's own 19.Rf6 becomes a side line, and the page still reads cleanly.
    doubtful = (
        best_score.no_main_line or best_score.notes > 0 or _bold_moves(best) > best_score.main
    )
    if not doubtful and (had_bold or claimed is None):
        return best
    if claimed is not None:
        s = rate(claimed)
        # Without any bold the main line was a guess from the layout: the AI reader, which
        # saw the page, knows better unless its version plays worse.
        trusted = not had_bold and not s.no_main_line and s.notes <= best_score.notes
        if trusted or _plays_better(s, best_score):
            best, best_score = claimed, s
    if had_bold and doubtful:
        by_paragraph = normalize(_with_bold(tokenize(read), set()))
        s = rate(by_paragraph)
        if _plays_better(s, best_score):
            best, best_score = by_paragraph, s
    return best


def score_bold(fen: str, doc: NormalizedText) -> Score:
    """How well `doc` plays from `fen`. A main line that opens with the other side's move
    ("19...f5" with White to move) doesn't, even if some reading of it is legal."""
    tokens = tokenize(doc)
    first = next((i for i, t in enumerate(tokens) if t.kind == "SAN" and t.bold), 0)
    number = tokens[first - 1] if first else None
    if number is not None and number.kind == "NUMBER" and number.black != (fen.split()[1] == "b"):
        return UNREADABLE
    return score(fen, doc)


def _bold_moves(doc: NormalizedText) -> int:
    return sum(t.kind == "SAN" and t.bold for t in tokenize(doc))


def _plays_better(a: Score, b: Score) -> bool:
    """Fewer problems, or as few with as many moves read and more of them in the game."""
    longer = a.notes <= b.notes and a.moves >= b.moves and a.main > b.main
    return a.better_than(b) or (longer and not a.no_main_line)


def claimed_main_line(doc: NormalizedText, claims: list[str]) -> NormalizedText | None:
    """`doc` with exactly the claimed moves ("19.Rf6", "19...Kg8") in bold, in page order.
    A claimed move that isn't printed there is dropped; None when the first one isn't."""
    tokens = tokenize(doc)
    labels = _labels(tokens)
    found: set[int] = set()
    at = -1
    for n, claim in enumerate(claims):
        m = _CLAIM.match(normalize_text(claim).strip())
        want = (int(m[1]), m[2] == "...") if m else None
        places = [
            i
            for i in range(at + 1, len(tokens))
            if m and labels.get(i) == want and tokens[i].text.rstrip("+#") == m[3].rstrip("+#")
        ]
        if not places:
            if n == 0:
                return None
            continue
        # Commentary can name a move of the game before it is played: the bold one, or the
        # one that opens a paragraph, is the move itself.
        at = next(
            (i for i in places if tokens[i].bold),
            next((i for i in places if _opens_paragraph(tokens, i)), places[0]),
        )
        found.add(at)
    return _with_bold(tokens, found) if found else None


def _opens_paragraph(tokens: list[Token], i: int) -> bool:
    j = i - 1
    while j >= 0 and tokens[j].kind == "NUMBER":
        j -= 1
    return j < 0 or tokens[j].kind == "PARA"


def _labels(tokens: list[Token]) -> dict[int, Label]:
    """The move number and side of each SAN token that has one: printed before it, or
    following from the move right before it."""
    labels: dict[int, Label] = {}
    due: Label | None = None
    for i, t in enumerate(tokens):
        if t.kind == "NUMBER":
            assert t.number is not None
            due = (t.number, t.black)
        elif t.kind == "SAN":
            if due is not None:
                labels[i] = due
                due = (due[0] + 1, False) if due[1] else (due[0], True)
        elif t.kind != "NAG" and not is_gap(tokens, i):
            due = None
    return labels


def _with_bold(tokens: list[Token], moves: set[int]) -> NormalizedText:
    """The text of `tokens` with the SANs at `moves` bold, with their numbers and symbols,
    and every other move plain. Other text (names, headings) keeps its bold."""
    bold = [t.bold for t in tokens]
    for i, t in enumerate(tokens):
        if t.kind == "SAN":
            bold[i] = i in moves
        elif t.kind == "NUMBER":
            bold[i] = i + 1 in moves
        elif t.kind == "NAG":
            bold[i] = i > 0 and bold[i - 1]
    for i, t in enumerate(tokens):
        if t.kind == "TEXT" and 0 < i < len(tokens) - 1 and (not t.text.strip() or t.text == ","):
            bold[i] = bold[i - 1] and bold[i + 1]
    doc = NormalizedText([[]])
    for t, is_bold in zip(tokens, bold, strict=True):
        paragraph = doc.paragraphs[-1]
        if t.kind == "PARA":
            doc.paragraphs.append([])
        elif paragraph and paragraph[-1].bold == is_bold:
            paragraph[-1].text += t.text
        else:
            paragraph.append(Run(t.text, is_bold))
    return doc
