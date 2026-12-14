# SPDX-License-Identifier: GPL-3.0-or-later
"""The facts behind a coach answer, re-checked with python-chess (docs/ai-coach.md).

The browser sends positions and Stockfish's lines. Here every FEN and move is checked again,
engine lines are cut at their first illegal move, and each position is described in words
the model can't get wrong: who is to move, the pieces, the material, the legal moves.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import chess

from app.coach.models import CoachRequest, MoveIn
from app.pipeline.board import fen_problems

PIECE_VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}
MAX_LEGAL_LISTED = 60
MATE_PAWNS = 100.0  # a mate counts as this many pawns when evals are compared


class FactsError(ValueError):
    """The request's facts don't hold: a bad FEN, an unknown position or an illegal move."""


@dataclass
class EngineFact:
    uci: list[str]
    san: list[str]
    pawns: float | None  # from White's point of view
    mate: int | None
    depth: int

    @property
    def score_text(self) -> str:
        if self.mate is not None:
            return f"mate in {abs(self.mate)} for {'White' if self.mate > 0 else 'Black'}"
        assert self.pawns is not None
        return f"{self.pawns:+.2f}"


@dataclass
class PositionFacts:
    id: str
    label: str
    board: chess.Board
    engine: list[EngineFact] = field(default_factory=list)

    @property
    def fen(self) -> str:
        return self.board.fen()

    def best_uci(self) -> str | None:
        return self.engine[0].uci[0] if self.engine and self.engine[0].uci else None


@dataclass
class Facts:
    positions: dict[str, PositionFacts]
    focus: str
    move: tuple[str, chess.Move] | None = None
    guess: tuple[str, chess.Move] | None = None
    book_move: tuple[str, chess.Move] | None = None

    def evals(self) -> list[float]:
        """Every eval the answer may quote, in pawns, from either side's point of view."""
        out: list[float] = []
        for p in self.positions.values():
            for line in p.engine:
                if line.pawns is not None:
                    out += [line.pawns, -line.pawns]
        return out

    def game_moves(self) -> dict[str, set[str]]:
        """Moves that lead from one listed position to another, by the position they start
        from (a game review lists the position before and after each move)."""
        by_fen: dict[str, str] = {
            p.board.board_fen() + (" w" if p.board.turn else " b"): p.id
            for p in self.positions.values()
        }
        out: dict[str, set[str]] = {}
        for p in self.positions.values():
            for mv in p.board.legal_moves:
                p.board.push(mv)
                key = p.board.board_fen() + (" w" if p.board.turn else " b")
                p.board.pop()
                if key in by_fen and by_fen[key] != p.id:
                    out.setdefault(p.id, set()).add(mv.uci())
        return out


def _engine_line(
    board: chess.Board, uci: list[str], cp: int | None, mate: int | None, depth: int
) -> EngineFact | None:
    b = board.copy(stack=False)
    good_uci: list[str] = []
    san: list[str] = []
    for u in uci:
        try:
            mv = chess.Move.from_uci(u)
        except ValueError:
            break
        if mv not in b.legal_moves:
            break
        san.append(b.san(mv))
        good_uci.append(u)
        b.push(mv)
    if not good_uci:
        return None
    if mate is not None:
        return EngineFact(good_uci, san, None, mate, depth)
    if cp is None:
        return None
    return EngineFact(good_uci, san, round(cp / 100, 2), None, depth)


def _move(
    req_move: MoveIn | None, positions: dict[str, PositionFacts], what: str
) -> tuple[str, chess.Move] | None:
    if req_move is None:
        return None
    pos = positions.get(req_move.from_)
    if pos is None:
        raise FactsError(f"The {what} starts from a position that isn't listed.")
    mv = chess.Move.from_uci(req_move.uci)
    if mv not in pos.board.legal_moves:
        raise FactsError(f"The {what} is not legal in its position.")
    return req_move.from_, mv


def check_request(req: CoachRequest) -> Facts:
    """The request's facts, checked. Raises FactsError."""
    positions: dict[str, PositionFacts] = {}
    for p in req.positions:
        problems = fen_problems(p.fen)
        if problems:
            raise FactsError(f"Position {p.id}: {' '.join(problems)}")
        board = chess.Board(p.fen)
        lines = [_engine_line(board, e.pv, e.cp, e.mate, e.depth) for e in p.engine]
        positions[p.id] = PositionFacts(p.id, p.label, board, [x for x in lines if x])
    focus = req.focus if req.focus in positions else req.positions[0].id
    return Facts(
        positions=positions,
        focus=focus,
        move=_move(req.move, positions, "move"),
        guess=_move(req.guess, positions, "guess"),
        book_move=_move(req.book_move, positions, "book move"),
    )


def material(board: chess.Board, color: chess.Color) -> int:
    return sum(len(board.pieces(t, color)) * v for t, v in PIECE_VALUES.items())


def _pieces(board: chess.Board, color: chess.Color) -> str:
    order = [chess.KING, chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT, chess.PAWN]
    parts: list[str] = []
    for t in order:
        squares = sorted(chess.square_name(s) for s in board.pieces(t, color))
        if squares:
            name = chess.piece_name(t)
            parts.append(f"{name}{'s' if len(squares) > 1 else ''} on {', '.join(squares)}")
    return "; ".join(parts)


def san_line(board: chess.Board, san: list[str]) -> str:
    """'14. Nf3 Nc6 15. d4' or '14... Nc6 15. Nf3', from `board`."""
    out: list[str] = []
    num = board.fullmove_number
    white = board.turn == chess.WHITE
    for i, s in enumerate(san):
        if white:
            out.append(f"{num}. {s}")
        elif i == 0:
            out.append(f"{num}... {s}")
        else:
            out.append(s)
        if not white:
            num += 1
        white = not white
    return " ".join(out)


def describe(p: PositionFacts) -> str:
    """One position in words, for the prompt."""
    b = p.board
    side = "White" if b.turn == chess.WHITE else "Black"
    w, bl = material(b, chess.WHITE), material(b, chess.BLACK)
    diff = w - bl
    balance = "equal" if diff == 0 else f"{'White' if diff > 0 else 'Black'} is up {abs(diff)}"
    lines = [
        f"Position `{p.id}`" + (f" ({p.label})" if p.label else "") + ":",
        f"- FEN: {b.fen()}",
        f"- {side} to move, move {b.fullmove_number}.",
        f"- White: {_pieces(b, chess.WHITE)}",
        f"- Black: {_pieces(b, chess.BLACK)}",
        f"- Material (pawn = 1): White {w}, Black {bl}; {balance}.",
    ]
    if b.is_checkmate():
        lines.append(f"- {side} is checkmated.")
    elif b.is_stalemate():
        lines.append("- Stalemate.")
    elif b.is_check():
        lines.append(f"- {side} is in check.")
    legal = [b.san(m) for m in b.legal_moves]
    if legal:
        shown = legal[:MAX_LEGAL_LISTED]
        more = f" (and {len(legal) - len(shown)} more)" if len(legal) > len(shown) else ""
        lines.append(f"- Legal moves ({len(legal)}): {' '.join(shown)}{more}")
    if p.engine:
        lines.append("- Stockfish's best lines (eval from White's point of view, in pawns):")
        for i, e in enumerate(p.engine, 1):
            lines.append(f"  {i}. {san_line(b, e.san)}  [{e.score_text}, depth {e.depth}]")
    else:
        lines.append("- No engine lines for this position.")
    return "\n".join(lines)
