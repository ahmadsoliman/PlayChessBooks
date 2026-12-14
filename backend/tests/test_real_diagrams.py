# SPDX-License-Identifier: GPL-3.0-or-later
"""Board reading on real book diagrams (fixtures-private/diagrams, not in the public repo).

The folder holds diagram images plus answers.json ({"file.png": "<FEN placement>"}), checked
by hand. Book images are copyrighted, so these tests skip where the folder is missing (CI).
The model test also needs the model (`uv run python -m scripts.fetch_models`).
"""

import json
from pathlib import Path

import chess
import numpy as np
import pytest
from PIL import Image

from app.pipeline.board import BoardModelReader, fen_problems, full_fen
from app.pipeline.layout import split_page
from app.settings import get_settings

DIAGRAMS = Path(__file__).parents[2] / "fixtures-private" / "diagrams"
ANSWERS: dict[str, str] = (
    json.loads((DIAGRAMS / "answers.json").read_text())
    if (DIAGRAMS / "answers.json").exists()
    else {}
)
MODEL = Path(get_settings().board_model_path)

needs_fixtures = pytest.mark.skipif(not ANSWERS, reason="fixtures-private/diagrams missing")
cases = pytest.mark.parametrize("name", sorted(ANSWERS))


@needs_fixtures
@cases
def test_answer_is_a_legal_position(name: str) -> None:  # pragma: no cover - private fixtures
    placement = ANSWERS[name]
    assert any(not fen_problems(full_fen(placement, side)) for side in "wb"), placement


@needs_fixtures
@cases
def test_board_is_found_and_squares_line_up(name: str) -> None:  # pragma: no cover
    """The crop is the board, and every light square has ink only where the answer has a piece.

    (Dark squares are hatched, so ink there says nothing; light squares are a model-free check
    of both the crop and the answer.)
    """
    layout = split_page(Image.open(DIAGRAMS / name))
    gray = np.asarray(layout.board.convert("L"), dtype=float)
    n = gray.shape[0] // 8
    board = chess.BaseBoard(ANSWERS[name])
    wrong = []
    for row in range(8):
        for file in range(8):
            if (row + file) % 2:
                continue  # dark square
            centre = gray[row * n : (row + 1) * n, file * n : (file + 1) * n][
                n // 5 : -n // 5, n // 5 : -n // 5
            ]
            square = chess.square(file, 7 - row)
            has_ink = bool((centre < 128).mean() > 0.04)
            if has_ink != (board.piece_at(square) is not None):
                wrong.append(chess.square_name(square))
    assert not wrong, f"light squares that disagree with the answer: {wrong}"


@needs_fixtures
@pytest.mark.skipif(not MODEL.exists(), reason="board model not downloaded")
@cases
def test_model_reads_the_diagram(name: str) -> None:  # pragma: no cover - needs the model
    reader = BoardModelReader(MODEL)
    got = reader.read(split_page(Image.open(DIAGRAMS / name)).board).placement
    assert got == ANSWERS[name]
