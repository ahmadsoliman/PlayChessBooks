# SPDX-License-Identifier: GPL-3.0-or-later
"""The move played just before the diagram, when the text names it: "White, who had just
played 12.Qe1". It is not a move of the lesson's tree, which starts at the diagram.

A move counts only when the board agrees: the side that is not to move has that piece on
that square, and it could have come from somewhere. A move the text merely mentions, or one
an AI reader made up, fails that test.
"""

import re
from dataclasses import dataclass

import chess

from app.notation.tokens import SAN_RE, Token
from app.text.normalized import normalize_text

_CLAIM = re.compile(rf"(?:\d{{1,3}}\s*(?:\.\.\.|\.)?\s*)?({SAN_RE})\s*[!?]*")

# "has just played Qe1", "White's last move, Qe1", "the last move was Qe1".
_JUST_PLAYED = re.compile(
    r"\b(?:just|previously)\s+(?:been\s+)?(?:played|moved|captured|taken|retreated|castled)"
    r"(?:\s+with)?\s*[,:]?\s*$"
    r"|\b(?:last|previous)\s+move(?:\s+(?:was|had been|has been|being))?\s*[,:(]?\s*$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class LastMove:
    number: int
    black: bool
    san: str
    to_square: chess.Square
    from_square: chess.Square | None = None  # None: more than one square is possible


def played_before(board: chess.Board, san: str) -> LastMove | None:
    """`san` as the move that led to `board`, or None when it can't have been."""
    mover = not board.turn
    number = board.fullmove_number - (1 if board.turn == chess.WHITE else 0)
    bare = san.rstrip("+#")
    if bare in ("O-O", "O-O-O"):
        rank = 0 if mover == chess.WHITE else 7
        king, rook = (6, 5) if bare == "O-O" else (2, 3)
        if board.piece_at(chess.square(king, rank)) != chess.Piece(chess.KING, mover):
            return None
        if board.piece_at(chess.square(rook, rank)) != chess.Piece(chess.ROOK, mover):
            return None
        return LastMove(number, not mover, san, chess.square(king, rank), chess.square(4, rank))
    m = re.fullmatch(r"([KQRBN]?)[a-h]?[1-8]?(x?)([a-h][1-8])(?:=?([QRBN]))?", bare)
    if not m:
        return None
    letter, takes, square, promoted = m.groups()
    to = chess.parse_square(square)
    kind = chess.PIECE_SYMBOLS.index((promoted or letter or "P").lower())
    if board.piece_at(to) != chess.Piece(kind, mover):
        return None
    before = board.copy(stack=False)
    before.turn = mover
    before.ep_square = None
    before.clear_board()
    origins = []
    for origin in chess.SQUARES:
        if board.piece_at(origin) is not None:
            continue
        before.set_piece_map(board.piece_map())
        before.set_piece_at(origin, chess.Piece(chess.PAWN if promoted else kind, mover))
        before.remove_piece_at(to)
        if takes:
            before.set_piece_at(to, chess.Piece(chess.KNIGHT, board.turn))
        try:
            move = before.parse_san(bare)
        except ValueError:
            continue
        if move.from_square == origin:
            origins.append(origin)
    if not origins:
        return None
    return LastMove(number, not mover, san, to, origins[0] if len(origins) == 1 else None)


def claimed_san(claim: str | None) -> str | None:
    """The SAN in a reader's "12.♕e1!", or None."""
    m = _CLAIM.fullmatch(normalize_text(claim or "").strip())
    return m[1].rstrip("+#") if m else None


def find_last_move(
    board: chess.Board, tokens: list[Token], claimed: str | None = None
) -> tuple[LastMove, int] | None:
    """The move played before `board`, from the text before the main line, and the index of
    its SAN token: one with the number and side of the move before the diagram, one that
    "has just been played", or the one the AI reader named (`claimed`, a SAN)."""
    due = board.fullmove_number - (1 if board.turn == chess.WHITE else 0)
    text = ""  # the paragraph so far
    for i, t in enumerate(tokens):
        if t.kind == "PARA":
            text = ""
        if t.kind == "SAN":
            before = tokens[i - 1] if i else None
            if before is not None and before.kind == "NUMBER":
                named = before.number == due and before.black == (board.turn == chess.WHITE)
            else:
                named = bool(_JUST_PLAYED.search(text)) or t.text.rstrip("+#") == claimed
            if named and (move := played_before(board, t.text)):
                return move, i
        text += t.text
    return None
