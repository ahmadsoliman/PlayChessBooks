# SPDX-License-Identifier: GPL-3.0-or-later
"""Benchmark combining two saved readings of each page (app/notation/merge.py). Offline.

Usage:
    uv run python -m scripts.bench_merge DIR A B
    uv run python -m scripts.bench_merge DIR --simulate 200 [--errors 2]

DIR is fixtures-private/pages (``name.pgn`` hand-checked trees, ``answers.json`` start
FENs). A and B are folders of saved raw readings under DIR, written by
``scripts.bench_text --save`` (e.g. ``llamaparse-out`` and ``gemini-out``).

For each page: reading notes, exact main line and exact tree for A alone, B alone, and the
two combined both ways round, as the server does when neither reading is clean.

``--simulate N`` makes N pairs of misread copies of each hand transcription (``name.md``):
each copy gets ``--errors`` random misreads of its own (a wrong piece letter, file or rank
in a move, or a move's bold lost), like two readers that err in different places. It prints
how often one copy alone, and the two combined, give the book's exact tree.
"""

from __future__ import annotations

import argparse
import io
import json
import random
import re
from pathlib import Path

import chess.pgn

from app.notation.merge import Word, from_words, merge_readings, to_words
from app.notation.tree import parse_notation
from app.styles import STYLES
from app.text.normalized import NormalizedText, parse_markdown

STYLE = STYLES["figurine-wb"]


def _tree(node: chess.pgn.GameNode) -> list[object]:
    return [[c.move.uci(), _tree(c)] for c in node.variations]


def _row(fen: str, doc: NormalizedText, expected: chess.pgn.Game) -> str:
    got = parse_notation(fen, doc, strict=False)
    main = [m.uci() for m in got.game.mainline_moves()]
    main_ok = main == [m.uci() for m in expected.mainline_moves()]
    tree_ok = _tree(got.game) == _tree(expected)
    yes = {True: "yes", False: "NO "}
    return f"notes={len(got.notes)} main={yes[main_ok]} tree={yes[tree_ok]}"


_MOVE = re.compile(r"^(\d+\.*)?([KQRBN]?)([a-h]?)(x?)([a-h])([1-8])(.*)$")


def misread(words: list[Word], rng: random.Random) -> list[Word]:
    """One random reader mistake on one move."""
    moves = [i for i, (w, _b) in enumerate(words) if _MOVE.match(w)]
    i = rng.choice(moves)
    text, bold = words[i]
    m = _MOVE.match(text)
    assert m
    num, piece, frm, cap, file, rank, rest = m.groups()
    kind = rng.choice(["piece", "file", "rank", "bold"])
    if kind == "piece" and piece:
        piece = rng.choice([p for p in "KQRBN" if p != piece])
    elif kind == "file":
        file = rng.choice([f for f in "abcdefgh" if f != file])
    elif kind == "rank":
        rank = rng.choice([r for r in "12345678" if r != rank])
    elif kind == "bold" or not piece:
        bold = not bold
    out = list(words)
    out[i] = (f"{num or ''}{piece}{frm}{cap}{file}{rank}{rest}", bold)
    return out


def simulate(d: Path, answers: dict[str, str], n: int, errors: int) -> None:
    rng = random.Random(0)
    total = {"one": 0, "merged": 0, "runs": 0}
    for png, fen in sorted(answers.items()):
        page = Path(png).stem
        expected = chess.pgn.read_game(io.StringIO((d / f"{page}.pgn").read_text()))
        assert expected is not None
        truth = to_words(STYLE.normalize(parse_markdown((d / f"{page}.md").read_text())))
        one = merged = 0
        for _ in range(n):
            a, b = truth, truth
            for _ in range(errors):
                a, b = misread(a, rng), misread(b, rng)
            got_a = parse_notation(fen, from_words(a), strict=False).game
            one += _tree(got_a) == _tree(expected)
            doc = merge_readings(fen, from_words(a), from_words(b))
            merged += _tree(parse_notation(fen, doc, strict=False).game) == _tree(expected)
        print(f"{page:28} exact tree: one reading {one}/{n}, combined {merged}/{n}")
        total["one"] += one
        total["merged"] += merged
        total["runs"] += n
    r = total["runs"]
    print(f"\nall pages: one reading {total['one'] / r:.0%}, combined {total['merged'] / r:.0%}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("directory", type=Path)
    ap.add_argument("a", nargs="?")
    ap.add_argument("b", nargs="?")
    ap.add_argument("--simulate", type=int, default=0)
    ap.add_argument("--errors", type=int, default=2)
    args = ap.parse_args()
    d: Path = args.directory
    answers: dict[str, str] = json.loads((d / "answers.json").read_text())
    if args.simulate:
        simulate(d, answers, args.simulate, args.errors)
        return
    for png, fen in sorted(answers.items()):
        page = Path(png).stem
        pa, pb = d / args.a / f"{page}.md", d / args.b / f"{page}.md"
        if not (pa.exists() and pb.exists()):
            continue
        expected = chess.pgn.read_game(io.StringIO((d / f"{page}.pgn").read_text()))
        assert expected is not None
        a = STYLE.normalize(parse_markdown(pa.read_text()))
        b = STYLE.normalize(parse_markdown(pb.read_text()))
        print(page)
        print(f"  {args.a:28} {_row(fen, a, expected)}")
        print(f"  {args.b:28} {_row(fen, b, expected)}")
        print(f"  {args.a + '+' + args.b:28} {_row(fen, merge_readings(fen, a, b), expected)}")
        print(f"  {args.b + '+' + args.a:28} {_row(fen, merge_readings(fen, b, a), expected)}")
        checked = merge_readings(fen, a, b, trust_other_moves=True)
        print(f"  {args.a + ' moves from ' + args.b:28} {_row(fen, checked, expected)}")


if __name__ == "__main__":
    main()
