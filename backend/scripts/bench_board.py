# SPDX-License-Identifier: GPL-3.0-or-later
"""Benchmark a board reader on real or synthetic diagrams (task M3-12).

    uv run python -m scripts.bench_board fixtures-private/diagrams
    uv run python -m scripts.bench_board --synthetic 50

A folder holds page or diagram images plus `answers.json`: {"file.png": "<FEN placement>"}.
Prints exact-board accuracy, per-square accuracy and seconds per image.
"""

import argparse
import json
import random
import time
from pathlib import Path

import chess

from app.pipeline.board import ChessQReader
from app.pipeline.image import load_image
from app.pipeline.layout import split_page
from app.pipeline.synth import render_page
from app.settings import get_settings


def random_position(rng: random.Random) -> str:
    board = chess.Board()
    for _ in range(rng.randint(10, 80)):
        moves = list(board.legal_moves)
        if not moves:
            break
        board.push(rng.choice(moves))
    return board.board_fen()


def squares_correct(a: str, b: str) -> int:
    ba, bb = chess.BaseBoard(a), chess.BaseBoard(b)
    return sum(ba.piece_at(s) == bb.piece_at(s) for s in chess.SQUARES)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", nargs="?")
    ap.add_argument("--synthetic", type=int, default=0)
    ap.add_argument("--model", default=get_settings().chessq_model_path)
    args = ap.parse_args()
    reader = ChessQReader(args.model)

    cases: list[tuple[str, object, str]] = []
    if args.folder:
        folder = Path(args.folder)
        answers = json.loads((folder / "answers.json").read_text())
        cases += [(name, folder / name, fen) for name, fen in answers.items()]
    rng = random.Random(1)
    for i in range(args.synthetic):
        fen = random_position(rng)
        cases.append((f"synthetic-{i}", render_page(f"{fen} w - - 0 1", marker="W"), fen))

    exact = squares = 0
    t0 = time.perf_counter()
    for name, src, truth in cases:
        img = load_image(src.read_bytes()) if isinstance(src, Path) else src
        try:
            board = split_page(img).board  # type: ignore[arg-type]
        except Exception as e:  # noqa: BLE001
            print(f"{name}: layout failed ({e})")
            continue
        got = reader.read(board).placement
        ok = squares_correct(got, truth)
        squares += ok
        exact += got == truth
        if got != truth:
            print(f"{name}: {64 - ok} wrong squares\n  got  {got}\n  want {truth}")
    n = len(cases)
    secs = (time.perf_counter() - t0) / max(n, 1)
    print(
        f"\n{n} boards: exact {exact / n:.1%}, squares {squares / (64 * n):.2%}, {secs:.2f} s/board"
    )


if __name__ == "__main__":
    main()
