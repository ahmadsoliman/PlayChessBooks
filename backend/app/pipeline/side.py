# SPDX-License-Identifier: GPL-3.0-or-later
"""Step 3: who is to move (PRD §7.3)."""

import re
from typing import Literal

import chess

from app.notation.descriptive import parse_move
from app.pipeline.errors import PipelineError

Side = Literal["w", "b"]

_MARKER_RE = re.compile(
    r"^\s*(?:(?P<letter>[WB])|(?P<word>white|black)(?:\s+to\s+(?:move|play))?)\s*$",
    re.IGNORECASE,
)


def side_from_marker(text: str | None) -> Side | None:
    """Read "W", "B", "White to move", "Black to play" from the marker beside the diagram."""
    if not text:
        return None
    for line in text.splitlines():
        m = _MARKER_RE.match(line)
        if m:
            token = (m.group("letter") or m.group("word"))[0].lower()
            return "w" if token == "w" else "b"
    return None


def side_from_first_move(first_move: str | None) -> Side | None:
    """A first move written as "1...Nf3" (or "..Nf3", "…Nf3") means Black moves first."""
    if not first_move:
        return None
    # "19. ...... QxKt": old books print a row of dots.
    if re.match(r"^\s*(\d+\s*)?(\.?\s*(\.\s*){2,}|…)", first_move):
        return "b"
    if re.match(r"^\s*\d+\s*\.?\s*[A-Za-z]", first_move):
        return "w"
    return None


def _legal_for(placement: str, side: Side, san: str | None) -> bool:
    if not san:
        return False
    board = chess.Board(f"{placement} {side} - - 0 1")
    return parse_move(board, san) is not None


def side_to_move(
    placement: str, marker: str | None, first_move: str | None, first_san: str | None
) -> Side:
    """Combine the marker, the first-move rule and legality, in that order of trust."""
    by_marker = side_from_marker(marker)
    by_move = side_from_first_move(first_move)
    legal_w = _legal_for(placement, "w", first_san)
    legal_b = _legal_for(placement, "b", first_san)

    if by_marker and by_move and by_marker != by_move:
        # Trust the text when its first move is legal only for its side.
        if (by_move == "w" and legal_w and not legal_b) or (
            by_move == "b" and legal_b and not legal_w
        ):
            return by_move
        raise PipelineError(
            "SIDE_TO_MOVE_UNKNOWN",
            "The marker next to the diagram and the first move disagree about who is to move.",
        )
    if by_marker:
        return by_marker
    if by_move:
        return by_move
    if legal_w != legal_b:
        return "w" if legal_w else "b"
    raise PipelineError("SIDE_TO_MOVE_UNKNOWN", "Could not tell who is to move.")
