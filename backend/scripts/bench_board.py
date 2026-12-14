# SPDX-License-Identifier: GPL-3.0-or-later
"""Benchmark a board reader on real or synthetic diagrams (task M3-12).

    uv run python -m scripts.bench_board fixtures-private/diagrams
    uv run python -m scripts.bench_board --synthetic 50
    uv run python -m scripts.bench_board fixtures-private/diagrams --degrade photo

`--degrade` spoils each board crop the same way before it is read (low resolution, blur, heavy
JPEG, a crop off by up to 3%, a 2 degree turn, uneven light, or all of these as a simulated
phone photo), to compare how readers hold up on worse images than the clean set.

A folder holds page or diagram images plus `answers.json`: {"file.png": "<FEN placement>"}.
Prints exact-board accuracy, per-square accuracy and seconds per image.
"""

import argparse
import io
import json
import random
import time
from collections.abc import Callable
from pathlib import Path

import chess
import numpy as np
from PIL import Image, ImageFilter

from app.pipeline.board import BoardModelReader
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


def _jpeg(img: Image.Image, quality: int) -> Image.Image:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=quality)
    return Image.open(io.BytesIO(buf.getvalue())).convert("RGB")


def _crop_off(img: Image.Image, rng: random.Random, frac: float) -> Image.Image:
    """Move each edge of the crop by up to `frac` of the board, in or out."""
    w, h = img.size
    pad = int(0.1 * w)
    big = Image.new("RGB", (w + 2 * pad, h + 2 * pad), "white")
    big.paste(img, (pad, pad))
    d = [rng.uniform(-frac, frac) * w for _ in range(4)]
    box = (pad + d[0], pad + d[1], pad + w + d[2], pad + h + d[3])
    return big.crop(box).resize((w, h))


def _uneven_light(img: Image.Image, rng: random.Random) -> Image.Image:
    a = np.asarray(img.convert("RGB"), np.float32)
    h, w, _ = a.shape
    shade = np.linspace(0.55, 1.05, w)[None, :, None] * np.linspace(0.8, 1.0, h)[:, None, None]
    return Image.fromarray(np.clip(a * shade + rng.uniform(-8, 8), 0, 255).astype(np.uint8))


def _turn(img: Image.Image, degrees: float) -> Image.Image:
    return img.convert("RGB").rotate(degrees, Image.Resampling.BICUBIC, fillcolor="white")


def _photo(img: Image.Image, rng: random.Random) -> Image.Image:
    img = _uneven_light(_turn(_crop_off(img, rng, 0.02), rng.uniform(-2, 2)), rng)
    small = img.resize((200, 200), Image.Resampling.BILINEAR)
    return _jpeg(small.filter(ImageFilter.GaussianBlur(0.8)).resize(img.size), 45)


DEGRADE: dict[str, Callable[[Image.Image, random.Random], Image.Image]] = {
    "none": lambda im, _: im,
    "lowres": lambda im, _: im.resize((96, 96), Image.Resampling.BOX).resize(im.size),
    "blur": lambda im, _: im.filter(ImageFilter.GaussianBlur(3)),
    "jpeg20": lambda im, _: _jpeg(im, 20),
    "crop3pct": lambda im, rng: _crop_off(im, rng, 0.03),
    "rot2deg": lambda im, _: _turn(im, 2.0),
    "lighting": _uneven_light,
    "photo": _photo,
}


def squares_correct(a: str, b: str) -> int:
    ba, bb = chess.BaseBoard(a), chess.BaseBoard(b)
    return sum(ba.piece_at(s) == bb.piece_at(s) for s in chess.SQUARES)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", nargs="?")
    ap.add_argument("--synthetic", type=int, default=0)
    ap.add_argument("--degrade", choices=sorted(DEGRADE), default="none")
    ap.add_argument("--model", default=get_settings().board_model_path)
    args = ap.parse_args()
    reader = BoardModelReader(args.model)

    cases: list[tuple[str, object, str]] = []
    if args.folder:
        folder = Path(args.folder)
        answers = json.loads((folder / "answers.json").read_text())
        cases += [(name, folder / name, fen) for name, fen in answers.items()]
    rng = random.Random(1)
    for i in range(args.synthetic):
        fen = random_position(rng)
        cases.append((f"synthetic-{i}", render_page(f"{fen} w - - 0 1", marker="W"), fen))

    spoil = DEGRADE[args.degrade]
    spoil_rng = random.Random(7)
    exact = squares = 0
    t0 = time.perf_counter()
    for name, src, truth in cases:
        img = load_image(src.read_bytes()) if isinstance(src, Path) else src
        try:
            board = split_page(img).board  # type: ignore[arg-type]
        except Exception as e:  # noqa: BLE001
            print(f"{name}: layout failed ({e})")
            continue
        got = reader.read(spoil(board, spoil_rng)).placement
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
