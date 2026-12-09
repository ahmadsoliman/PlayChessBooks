# SPDX-License-Identifier: GPL-3.0-or-later
"""Tiny ONNX models with the ChessQ signature, for tests without the real weights."""

from pathlib import Path

import chess
import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

from app.pipeline.board import PIECES


def logits_for(fen: str, uncertain: list[str] | None = None) -> np.ndarray:
    """Logits that decode to `fen`; squares in `uncertain` get a near-even split."""
    board = chess.Board(fen)
    logits = np.full((64, len(PIECES)), -5.0, np.float32)
    for i in range(64):
        sq = chess.square(i % 8, 7 - i // 8)
        piece = board.piece_at(sq)
        cls = PIECES.index(piece.symbol()) if piece else 0
        logits[i, cls] = 5.0
        if uncertain and chess.square_name(sq) in uncertain:
            logits[i, :] = 0.0
            logits[i, cls] = 0.3
    return logits.reshape(1, 64, len(PIECES))


def write_fake_chessq(path: Path, fen: str, size: int = 384, **kw: list[str]) -> Path:
    image = helper.make_tensor_value_info("image", TensorProto.FLOAT, [1, 3, size, size])
    out = helper.make_tensor_value_info("logits", TensorProto.FLOAT, [1, 64, len(PIECES)])
    const = numpy_helper.from_array(logits_for(fen, **kw), name="const_logits")
    node = helper.make_node("Identity", ["const_logits"], ["logits"])
    graph = helper.make_graph([node], "fake_chessq", [image], [out], initializer=[const])
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)])
    model.ir_version = 9
    onnx.save(model, path)
    return path
