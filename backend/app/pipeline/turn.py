# SPDX-License-Identifier: GPL-3.0-or-later
"""Whose move it is, checked against the book's own moves.

The side to move is chosen before the text is read: from the marker beside the diagram, or by
the user, who may leave it as it was guessed. The book settles it: "12...Bf3" is Black's move,
and with the wrong side to move the game soon can't be played. The first move being legal is
not enough to go by (with a bishop on g2, "Bf3" is legal for White too), so the main line is
read from both sides and the side it can be played further from wins.
"""

from dataclasses import dataclass
from typing import Literal

import chess.pgn

from app.notation.tokens import tokenize
from app.notation.tree import ParseResult, parse_notation
from app.pipeline.board import fen_problems
from app.pipeline.side import Side, side_from_first_move
from app.text.normalized import NormalizedText


@dataclass
class Turn:
    """`switch`: the book clearly says the other side moves. `suggest`: the other side fits
    better, but the page may also just be misread, so the user decides."""

    verdict: Literal["keep", "suggest", "switch"]
    other_fen: str | None = None


def other_side_fen(fen: str) -> str | None:
    """The same position with the other side to move; None when that isn't legal."""
    fields = fen.split()
    fields[1] = "b" if fields[1] == "w" else "w"
    fields[3] = "-"  # en passant was the other side's
    flipped = " ".join(fields)
    return None if fen_problems(flipped) else flipped


def first_bold_move(doc: NormalizedText) -> tuple[str | None, str | None]:
    """The first bold move as printed ("1...Ke7") and its SAN ("Ke7"; for a descriptive
    move, its short form "K-K2", see `notation.descriptive`)."""
    tokens = tokenize(doc)
    for i, t in enumerate(tokens):
        if t.kind == "SAN" and t.bold:
            prefix = tokens[i - 1].text if i and tokens[i - 1].kind == "NUMBER" else ""
            return prefix + t.text, t.san
    return None, None


def printed_side(doc: NormalizedText) -> Side | None:
    """The side of the book's first main move, from how its number is printed."""
    return side_from_first_move(first_bold_move(doc)[0])


def _bold(doc: NormalizedText, span: tuple[int, int, int, int] | None) -> bool:
    return span is not None and doc.paragraphs[span[0]][span[1]].bold


def _main_moves(parsed: ParseResult, doc: NormalizedText) -> int:
    """How many moves of the game (in bold) could be played, from the first one on."""
    count = 0
    node: chess.pgn.GameNode = parsed.game
    while node.variations:
        node = node.variations[0]
        if not _bold(doc, parsed.spans.get(id(node))):
            break
        count += 1
    return count


def check_turn(fen: str, doc: NormalizedText) -> Turn:
    """Whether the book's moves fit the side to move in `fen`."""
    side: Side = "b" if fen.split()[1] == "b" else "w"
    printed = printed_side(doc)
    parsed = parse_notation(fen, doc, strict=False)
    here = _main_moves(parsed, doc)
    says_other = printed is not None and printed != side
    stopped = here == 0 or any(_bold(doc, n.span) for n in parsed.notes)
    if not says_other and not stopped:
        return Turn("keep")
    other = other_side_fen(fen)
    if other is None:
        return Turn("keep")
    there = _main_moves(parse_notation(other, doc, strict=False), doc)
    if there == 0 or there < here:
        return Turn("keep")
    if there == here:
        # One move, say, that both sides can play. "12...Bf3" can only be Black's; a number
        # without dots may be a reader that lost them.
        if not says_other:
            return Turn("keep")
        return Turn("switch" if printed == "b" else "suggest", other)
    if says_other or (printed is None and here == 0):
        return Turn("switch", other)
    # The number says the side is right, so the first move itself is probably misread.
    return Turn("suggest", other) if here == 0 else Turn("keep")
