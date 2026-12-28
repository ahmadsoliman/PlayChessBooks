# SPDX-License-Identifier: GPL-3.0-or-later
"""English descriptive notation ("P-K4", "Kt x B ch", "R. to K. B's 6th"), PRD §7.5.

Books printed before about 1970 in English name a square by the piece that starts on its
file and count the rank from the mover's side: White's K4 is e4, Black's K4 is e5. A move
like "Kt-B3" can mean c3 or f3, and "PxP" any pawn capture; the board settles most of them
and the moves after the rest (`tree.resolve_lookalikes` searches the readings in the order
`moves` gives them).

The tokenizer reads a page this way only when the page is written so (`notation_of`), so a
page in algebraic notation reads exactly as before. A move keeps the text printed on the
page; `canonical` gives the short form the tree builder parses ("KtxP ch" -> "NxP+"). The
lesson's move tree is always in modern notation.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

import chess

if TYPE_CHECKING:
    from app.text.normalized import NormalizedText

Notation = Literal["algebraic", "descriptive"]

# --- what a move looks like on the page --------------------------------------------------

_SP = r"[ \t]{0,2}"  # around a dash or "x"; more spaces part the columns of a move table
_SP1 = r"[ \t]?"  # inside a name: "Q Kt", "K. B's"
_DOT = r"(?:\.|'s|\.'s|’s)?"  # "K.", "K's", "Kt.'s"
_KIND = r"(?:Kt|N|B|R)"
_WING = r"(?:K|Q)"
# A word may follow a piece only when it is a check ("R×Ktch", "B-B5doublech").
_END = r"(?!(?!ch|check|dbl|double|dis|mate|e\.?p)[a-z])"
# A piece: "P", "Kt", "QR", "Q R", "K. Kt.", "KBP", "Q Kt P", "KP".
_PIECE = (
    rf"(?:{_WING}\.?{_SP1})?{_KIND}\.?{_SP1}P\.?{_END}"
    rf"|(?:{_WING}\.?{_SP1})?{_KIND}\.?{_END}"
    rf"|{_WING}\.?{_SP1}P\.?{_END}"
    rf"|[KQP]\.?{_END}"
)
_RANK = r"(?:[1-8](?:st|nd|rd|th)?|sq\b\.?)"
# A square: "K4", "K 4", "Q Kt 5", "KB3", "K. B's 6th", "Q's sq", "Kt5", "B4"; a rank may be
# left out for the first ("QR-Q" is QR-Q1).
_SQUARE = (
    rf"(?:{_WING}{_DOT}{_SP1})?{_KIND}{_DOT}{_SP1}{_RANK}"
    rf"|{_WING}{_DOT}{_SP1}{_RANK}"
)
_SQUARE_NO_RANK = rf"(?:{_WING}{_DOT}{_SP1})?{_KIND}(?![\w])|{_WING}(?![\w'])"
_TO = rf"{_SP}(?:[-–—]|\bto\b){_SP}"
_TAKES = rf"{_SP}(?:[x×:X]|\btakes\b){_SP}"
_PROMOTION = rf"(?:{_SP}(?:=|\(){_SP}(?:Q|R|B|Kt|N)\)?|{_SP}\((?:Q|R|B|Kt|N)\.?\))"
_CHECK = (
    rf"(?:{_SP}\(?(?:dis(?:\.|covered)?{_SP}|dbl\.?{_SP}|double{_SP})?"
    rf"(?:ch|check)\b\.?\)?(?:{_SP}mate\b)?|{_SP}(?:check)?mates?\b|{_SP}\+|{_SP}[#])"
)
_EP = rf"(?:{_SP}e\.?{_SP}p\.?)"
# "Castles", "Castles (Q R)", "Castles K R", "O - O".
_CASTLES = (
    rf"O{_SP}-{_SP}O(?:{_SP}-{_SP}O)?"
    rf"|[Cc]astles(?:{_SP1}\({_SP1}{_WING}\.?{_SP1}(?:R\.?)?{_SP1}\)|{_SP1}{_WING}\.?{_SP1}R\.?"
    rf"(?![\w]))?"
)

# The square a piece stands on, when two of them could go: "R (Q 2) - K 2", "Kt (B 3) x Q".
_FROM = rf"(?:{_SP}\({_SP1}(?:{_SQUARE}){_SP1}\))?"

DESC_RE = (
    rf"(?:{_CASTLES}"
    rf"|(?:{_PIECE}){_FROM}{_TO}(?:{_SQUARE}|{_SQUARE_NO_RANK})"
    rf"|(?:{_PIECE}){_FROM}{_TAKES}(?:{_PIECE})(?:{_SP}\({_SP}(?:{_SQUARE}){_SP}\))?{_EP}?"
    rf"){_PROMOTION}?(?:{_CHECK})?"
)
_DESC = re.compile(rf"(?<![\w'’-])(?:{DESC_RE})(?![A-Za-z])")
# Algebraic moves, to tell which notation a page is in (`tokens.SAN_RE`, unknown piece left
# out so "X" stays a letter).
_ALGEBRAIC = re.compile(
    r"(?<![\w-])(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8](?:=?[QRBN])?)"
    r"[+#]?(?![\w])"
)


def notation_of(doc: NormalizedText) -> Notation:
    """The notation the page is written in. Descriptive only when its moves outnumber the
    algebraic ones, so a page in today's notation never reads otherwise."""
    if doc.notation is None:
        doc.notation = detect("\n".join("".join(r.text for r in p) for p in doc.paragraphs))
    return doc.notation


def detect(text: str) -> Notation:
    descriptive = sum(1 for m in _DESC.finditer(text) if not m.group(0).startswith(("O-O", "c")))
    algebraic = len(_ALGEBRAIC.findall(text))
    if descriptive >= 2 and descriptive > algebraic or (descriptive and not algebraic):
        return "descriptive"
    return "algebraic"


def find(text: str, pos: int) -> re.Match[str] | None:
    return _DESC.search(text, pos)


# --- the short form ------------------------------------------------------------------------

_ORDINAL = re.compile(r"(?<=[1-8])(?:st|nd|rd|th)")
_CHECK_END = re.compile(rf"(?:{_CHECK})$")


def canonical(printed: str) -> str:
    """ "Kt.—Q. B's 3rd (ch.)" -> "N-QB3+"; "R×Ktch" -> "RxN+"; "Castles Q R" -> "O-O-O"."""
    s = printed.strip()
    suffix = _CHECK_END.search(s)
    mate = check = False
    if suffix:
        mate = bool(re.search(r"mate|#", suffix.group(0)))
        check = True
        s = s[: suffix.start()]
    s = re.sub(r"\s*e\.?\s*p\.?$", "", s)
    end = "#" if mate else "+" if check else ""
    if re.match(r"Castles|castles|O\s*-\s*O", s):
        s = re.sub(r"\s", "", s)
        if s.startswith("O-O-O") or (not s.startswith("O-O") and "Q" in s):
            return "O-O-O" + end
        if s.startswith("O-O") or "K" in s:
            return "O-O" + end
        return "Castles" + end  # either side: the board decides
    s = re.sub(r"\btakes\b|[×:X]", "x", s)
    s = re.sub(r"\bto\b|[–—]", "-", s)
    s = _ORDINAL.sub("", s)
    s = re.sub(r"\bsq\b\.?", "1", s)
    s = s.replace("Kt", "N").replace("’s", "").replace("'s", "")
    s = re.sub(r"[\s.]", "", s)
    s = re.sub(r"\((Q|R|B|N)\)$", r"=\1", s)
    if "-" in s and not re.search(r"[1-8](?:=[QRBN])?$", s):
        s = re.sub(r"(?=(?:=[QRBN])?$)", "1", s, count=1)  # "QR-Q": the first rank
    return s + end


def is_descriptive(move: str) -> bool:
    """Whether `move` is a short form made by `canonical` (algebraic SAN never is)."""
    return move.startswith("Castles") or bool(_FORM.fullmatch(move))


_PIECE_FORM = r"[KQ]?[NBR]?P|[KQ]?[NBR]|[KQ]"
_FORM = re.compile(
    rf"(?P<piece>{_PIECE_FORM})(?:\((?P<frm>[KQ]?[NBR]?[1-8])\))?(?:-(?P<square>[KQ]?[NBR]?[1-8])|x(?P<target>{_PIECE_FORM})"
    r"(?:\((?P<at>[KQ]?[NBR]?[1-8])\))?)(?:=(?P<promo>[QRBN]))?(?P<check>[+#])?"
)

# --- from the short form to moves on the board --------------------------------------------

_TYPES = {"P": chess.PAWN, "N": chess.KNIGHT, "B": chess.BISHOP, "R": chess.ROOK}
_FILES = {"QR": 0, "QN": 1, "QB": 2, "Q": 3, "K": 4, "KB": 5, "KN": 6, "KR": 7}


@dataclass
class _Piece:
    kind: chess.PieceType
    wing: str | None  # "K" or "Q": the side of the board it stands on
    pawn_of: str | None  # a pawn named by its file: "KB" for "KBP", "B" for "BP"


def _piece(spec: str) -> _Piece:
    if spec in ("K", "Q"):
        return _Piece(chess.KING if spec == "K" else chess.QUEEN, None, None)
    if spec.endswith("P") and spec != "P":
        return _Piece(chess.PAWN, None, spec[:-1])
    if spec == "P":
        return _Piece(chess.PAWN, None, None)
    wing = spec[0] if len(spec) == 2 else None
    return _Piece(_TYPES[spec[-1]], wing, None)


def _files(name: str) -> list[int]:
    """Files a square or pawn name can mean: "KB" -> [f], "B" -> [c, f], "K" -> [e]."""
    if name in _FILES:
        return [_FILES[name]]
    return [_FILES["Q" + name], _FILES["K" + name]]


def _squares(spec: str, color: chess.Color) -> list[chess.Square]:
    rank = int(spec[-1])
    rank = rank - 1 if color == chess.WHITE else 8 - rank
    return [chess.square(f, rank) for f in _files(spec[:-1])]


def _wing_of(square: chess.Square) -> str:
    return "Q" if chess.square_file(square) < 4 else "K"


def _fits(board: chess.Board, square: chess.Square, piece: _Piece) -> bool:
    if board.piece_type_at(square) != piece.kind:
        return False
    return piece.pawn_of is None or chess.square_file(square) in _files(piece.pawn_of)


def origins(board: chess.Board) -> dict[chess.Square, chess.Square]:
    """Where each piece on the board stood at the start (of the game, or of the position the
    moves were played from): "QR" is the rook that started on the queen's side."""
    start = board.root()
    where = {sq: sq for sq in chess.SQUARES if start.piece_at(sq)}
    for move in board.move_stack:
        if start.is_castling(move):
            kingside = start.is_kingside_castling(move)
            rank = chess.square_rank(move.from_square)
            rook_from = chess.square(7 if kingside else 0, rank)
            king = where.pop(move.from_square, move.from_square)
            rook = where.pop(rook_from, rook_from)
            where[chess.square(6 if kingside else 2, rank)] = king
            where[chess.square(5 if kingside else 3, rank)] = rook
        else:
            if start.is_en_passant(move):
                where.pop(_taken(start, move), None)
            where[move.to_square] = where.pop(move.from_square, move.from_square)
        start.push(move)
    return where


def _on_wing(
    found: list[chess.Move],
    wing: str | None,
    square_of: Callable[[chess.Move], chess.Square],
    board: chess.Board,
) -> list[chess.Move]:
    """The moves of the piece on `wing` ("QR-Q1": the rook that started on the queen's side,
    else the one standing there); all of them when that tells none apart."""
    if wing is None or len(found) < 2:
        return found
    started = origins(board)
    by_origin = [m for m in found if _wing_of(started.get(square_of(m), square_of(m))) == wing]
    if by_origin:
        return by_origin
    standing = [m for m in found if _wing_of(square_of(m)) == wing]
    return standing or found


def moves(board: chess.Board, move: str) -> list[chess.Move]:
    """The legal moves `move` (a short form) can mean, the likeliest first. Empty when none."""
    check = move.endswith(("+", "#"))
    bare = move.rstrip("+#")
    if bare.startswith(("O-O", "Castles")):
        sides = {"O-O-O": ["O-O-O"], "O-O": ["O-O"]}.get(bare, ["O-O", "O-O-O"])
        return [mv for san in sides if (mv := _san(board, san)) is not None]
    m = _FORM.fullmatch(bare)
    if m is None:
        return []
    mover = _piece(m["piece"])
    target = _piece(m["target"]) if m["target"] else None
    to_squares = _squares(m["square"], board.turn) if m["square"] else None
    at = _squares(m["at"], board.turn) if m["at"] else None
    frm = _squares(m["frm"], board.turn) if m["frm"] else None
    promo = {"Q": chess.QUEEN, **_TYPES}.get(m["promo"] or "")

    found = []
    for mv in board.legal_moves:
        if not _fits(board, mv.from_square, mover):
            continue
        if frm is not None and mv.from_square not in frm:
            continue
        if mv.promotion and promo and mv.promotion != promo:
            continue
        if to_squares is not None:
            if mv.to_square in to_squares:
                found.append(mv)
            continue
        assert target is not None
        if not board.is_capture(mv):
            continue
        if _fits(board, _taken(board, mv), target) and (at is None or mv.to_square in at):
            found.append(mv)
    found = _on_wing(found, mover.wing, lambda mv: mv.from_square, board)
    if target is not None:
        found = _on_wing(found, target.wing, lambda mv: _taken(board, mv), board)
    if check:
        checks = [mv for mv in found if board.gives_check(mv)]
        found = checks or found

    def likely(mv: chess.Move) -> tuple[int, int, int, int]:
        # "B-K3" is not printed for a capture, so a quiet move comes first; then a queen
        # for a promotion that names no piece, then a piece staying on its own wing.
        capture = to_squares is not None and board.is_capture(mv)
        same_wing = _wing_of(mv.from_square) == _wing_of(mv.to_square)
        distance = chess.square_distance(mv.from_square, mv.to_square)
        queen = mv.promotion in (None, chess.QUEEN)
        return (int(capture), int(not queen), int(not same_wing), distance)

    return sorted(found, key=likely)


def parse_move(board: chess.Board, move: str) -> chess.Move | None:
    """The move `move` names in either notation (the likeliest reading of a descriptive one),
    or None when it names no legal move."""
    if is_descriptive(move):
        found = moves(board, move)
        return found[0] if found else None
    return _san(board, move)


def _taken(board: chess.Board, mv: chess.Move) -> chess.Square:
    """The square of the piece a capture takes (not the one moved to, en passant)."""
    if board.is_en_passant(mv):
        return chess.square(chess.square_file(mv.to_square), chess.square_rank(mv.from_square))
    return mv.to_square


def _san(board: chess.Board, san: str) -> chess.Move | None:
    try:
        return board.parse_san(san)
    except ValueError:
        return None
