# SPDX-License-Identifier: GPL-3.0-or-later
"""Step 2: board crop -> piece placement (PRD §7.2)."""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

import chess
import numpy as np
from numpy.typing import NDArray
from PIL import Image

from app.pipeline.errors import PipelineError

PIECES = ".KQRBNPkqrbnp"  # class order of the chessimg2pos board model ("." = empty)
LOW_CONFIDENCE = 0.6


@dataclass
class BoardResult:
    placement: str  # FEN piece placement field
    confidence: list[float] = field(default_factory=list)  # per square, a8..h1
    low_confidence: list[str] = field(default_factory=list)  # square names

    @staticmethod
    def from_probs(probs: NDArray[np.floating[Any]]) -> "BoardResult":
        """probs: [64, 13] softmax over PIECES, squares in FEN order a8..h1."""
        labels = probs.argmax(axis=1)
        conf = probs.max(axis=1)
        rows = []
        for r in range(8):
            row = "".join(PIECES[i] for i in labels[r * 8 : r * 8 + 8])
            rows.append(_compress(row))
        low = [
            chess.square_name(chess.square(i % 8, 7 - i // 8))
            for i in range(64)
            if conf[i] < LOW_CONFIDENCE
        ]
        return BoardResult("/".join(rows), [float(c) for c in conf], low)


def _compress(row: str) -> str:
    out, empty = "", 0
    for ch in row:
        if ch == ".":
            empty += 1
            continue
        if empty:
            out += str(empty)
            empty = 0
        out += ch
    return out + (str(empty) if empty else "")


class BoardReader(Protocol):
    def read(self, board_crop: Image.Image) -> BoardResult: ...


class BoardModelReader:
    """The chessimg2pos v2 board model (MIT, github.com/mdicio/chessimg2pos) via ONNX Runtime.

    It reads a cropped board as drawn: 64 squares, top-left first, each over PIECES. Our own
    board finder (layout.py) gives it the crop; its locator model is not used. Benchmark:
    docs/benchmarks/board-reading.md. Download: `uv run python -m scripts.fetch_models`.
    """

    MEAN = np.array([0.485, 0.456, 0.406], np.float32).reshape(3, 1, 1)
    STD = np.array([0.229, 0.224, 0.225], np.float32).reshape(3, 1, 1)

    def __init__(self, model_path: str | Path) -> None:
        import onnxruntime as ort

        path = Path(model_path)
        if not path.exists():
            raise PipelineError(
                "MODEL_MISSING",
                f"Board model not found at {path}. Run: uv run python -m scripts.fetch_models",
            )
        self.session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        inp = self.session.get_inputs()[0]
        outputs = [o.name for o in self.session.get_outputs()]
        if (
            inp.name != "board"
            or len(inp.shape) != 4
            or inp.shape[2] != inp.shape[3]
            or "squares" not in outputs
        ):
            raise PipelineError("MODEL_MISSING", "Unsupported board model signature.")
        self.size = int(inp.shape[2])

    def preprocess(self, img: Image.Image) -> NDArray[np.float32]:
        rgb = img.convert("RGB").resize((self.size, self.size), Image.Resampling.BILINEAR)
        x = np.asarray(rgb, np.float32).transpose(2, 0, 1) / 255.0
        return ((x - self.MEAN) / self.STD)[None].astype(np.float32)

    def read(self, board_crop: Image.Image) -> BoardResult:
        (logits,) = self.session.run(["squares"], {"board": self.preprocess(board_crop)})
        logits = np.asarray(logits, np.float32).reshape(64, len(PIECES))
        e = np.exp(logits - logits.max(axis=1, keepdims=True))
        return BoardResult.from_probs(e / e.sum(axis=1, keepdims=True))


def validate_placement(placement: str) -> None:
    """Sanity checks from PRD §7.2. Raises BOARD_INVALID."""
    try:
        board = chess.Board(f"{placement} w - - 0 1")
    except ValueError as e:
        raise PipelineError("BOARD_INVALID", "The diagram could not be read.") from e
    problems = []
    for color, name in ((chess.WHITE, "White"), (chess.BLACK, "Black")):
        kings = len(board.pieces(chess.KING, color))
        if kings != 1:
            problems.append(f"{name} has {kings} kings")
        if len(board.pieces(chess.PAWN, color)) > 8:
            problems.append(f"{name} has more than 8 pawns")
        if bin(board.occupied_co[color]).count("1") > 16:
            problems.append(f"{name} has more than 16 pieces")
    back_ranks = chess.BB_RANK_1 | chess.BB_RANK_8
    if board.pawns & back_ranks:
        problems.append("a pawn is on the first or last rank")
    if problems:
        raise PipelineError(
            "BOARD_INVALID",
            "The diagram doesn't look like a legal position: " + "; ".join(problems),
        )


def looks_flipped(placement: str) -> bool:
    """Books print White at the bottom. Pawns moving the wrong way suggest a flipped scan."""
    board = chess.Board(f"{placement} w - - 0 1")
    w = [chess.square_rank(s) for s in board.pieces(chess.PAWN, chess.WHITE)]
    b = [chess.square_rank(s) for s in board.pieces(chess.PAWN, chess.BLACK)]
    if len(w) < 3 or len(b) < 3:
        return False
    return float(np.mean(w)) > float(np.mean(b)) + 2


def castling_rights(placement: str) -> str:
    """Grant castling only where king and rook stand on their home squares."""
    board = chess.Board(f"{placement} w - - 0 1")
    rights = ""
    for color, king_sq, rooks in (
        (chess.WHITE, chess.E1, ((chess.H1, "K"), (chess.A1, "Q"))),
        (chess.BLACK, chess.E8, ((chess.H8, "k"), (chess.A8, "q"))),
    ):
        if board.piece_at(king_sq) != chess.Piece(chess.KING, color):
            continue
        for sq, flag in rooks:
            if board.piece_at(sq) == chess.Piece(chess.ROOK, color):
                rights += flag
    return rights or "-"


def full_fen(placement: str, side: str) -> str:
    """Complete FEN; the side not to move must not be in check."""
    fen = f"{placement} {side} {castling_rights(placement)} - 0 1"
    board = chess.Board(fen)
    if board.was_into_check():
        raise PipelineError(
            "BOARD_INVALID",
            "The side that is not to move is in check, "
            "so the diagram or the side to move is wrong.",
        )
    return fen


_STATUS_MESSAGES = [
    (chess.STATUS_PAWNS_ON_BACKRANK, "A pawn is on the first or last rank."),
    (chess.STATUS_TOO_MUCH_MATERIAL, "There are more pieces than missing pawns allow."),
    (chess.STATUS_INVALID_CASTLING_RIGHTS, "Castling rights don't match the kings and rooks."),
    (chess.STATUS_INVALID_EP_SQUARE, "The en passant square is not possible."),
    (chess.STATUS_OPPOSITE_CHECK, "The side that is not to move is in check."),
    (chess.STATUS_IMPOSSIBLE_CHECK, "The check on the side to move is impossible."),
]


def fen_problems(fen: str) -> list[str]:
    """Why a FEN is not a legal position (PRD §22.2), in plain words; [] when legal."""
    try:
        board = chess.Board(fen)
    except ValueError:
        return ["This is not a valid FEN."]
    problems = []
    for color, name in ((chess.WHITE, "White"), (chess.BLACK, "Black")):
        kings = len(board.pieces(chess.KING, color))
        if kings == 0:
            problems.append(f"{name} has no king.")
        elif kings > 1:
            problems.append(f"{name} has more than one king.")
        if len(board.pieces(chess.PAWN, color)) > 8:
            problems.append(f"{name} has more than 8 pawns.")
        if chess.popcount(board.occupied_co[color]) > 16:
            problems.append(f"{name} has more than 16 pieces.")
    status = board.status()
    problems += [msg for flag, msg in _STATUS_MESSAGES if status & flag]
    return problems


def checked_start_fen(fen: str) -> str:
    """A position confirmed by the user in the review step. Raises BOARD_INVALID."""
    problems = fen_problems(fen)
    if problems:
        raise PipelineError("BOARD_INVALID", " ".join(problems), fen=fen)
    return chess.Board(fen).fen()
