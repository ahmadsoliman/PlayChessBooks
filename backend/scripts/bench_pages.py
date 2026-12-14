# SPDX-License-Identifier: GPL-3.0-or-later
"""Benchmark the whole reading of real pages: board, side to move, main line, whole tree.

Usage:
    uv run python -m scripts.bench_pages DIR [--reader local_ocr|gemini|llamaparse|saved|truth]
                                             [--board model|answers] [--json OUT]

DIR holds, per page, ``name.png`` (a scan or a phone photo), ``name.pgn`` (the hand-checked
move tree) and ``name.md`` (the hand transcription), plus ``answers.json`` mapping
``name.png`` to its starting FEN. Phone photos go in the same folder; give them names that
say so (``photo-...``) and the report counts them apart.

Readers: ``local_ocr``, ``gemini`` and ``llamaparse`` read the page; ``saved`` uses
``ocr-out/name.md`` (a saved OCR run); ``truth`` uses ``name.md``, which measures everything
but the text reader.
``--board answers`` takes the board from answers.json instead of the board model, to check the text
side without the model.

Prints one row per page and a summary: exact board, side to move, main line, whole tree,
reading notes and seconds per page. Book pages are copyrighted: keep DIR outside the
repository (fixtures-private/).
"""

from __future__ import annotations

import argparse
import asyncio
import io
import json
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import chess.pgn
from PIL import Image

from app.pipeline.board import BoardModelReader, BoardResult
from app.pipeline.errors import PipelineError
from app.pipeline.run import LessonSource, Readers, analyze
from app.providers.prompts import TRANSCRIBE_PAGE
from app.providers.text_readers import TextReader
from app.settings import get_settings
from app.styles import STYLES


@dataclass
class Row:
    page: str
    photo: bool
    board: bool
    side: bool
    main_line: bool
    tree: bool
    notes: int
    seconds: float
    error: str = ""


class FileReader:
    """A text reader that returns a saved transcription instead of reading the image."""

    def __init__(self, name: str, folder: Path, suffix: str = ".md") -> None:
        self.name = name
        self.folder = folder
        self.suffix = suffix
        self.page = ""

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if prompt != TRANSCRIBE_PAGE:
            return ""  # the W/B marker: leave it to the letter's shape and the moves
        return (self.folder / f"{self.page}{self.suffix}").read_text(encoding="utf-8")


class AnswerBoard:
    """The board from answers.json, to measure the text side alone."""

    def __init__(self) -> None:
        self.placement = ""

    def read(self, board_crop: Image.Image) -> BoardResult:
        return BoardResult(placement=self.placement, low_confidence=[])


def _tree(node: chess.pgn.GameNode) -> list[object]:
    return [[child.move.uci(), _tree(child)] for child in node.variations]


def _game(pgn: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        raise ValueError("no game in PGN")
    return game


async def bench(directory: Path, reader_kind: str, board_kind: str) -> list[Row]:
    answers: dict[str, str] = json.loads((directory / "answers.json").read_text())
    settings = get_settings()
    style = STYLES["figurine-wb"]
    answer_board = AnswerBoard()
    board = answer_board if board_kind == "answers" else BoardModelReader(settings.board_model_path)
    file_reader: FileReader | None = None
    text: TextReader
    if reader_kind == "truth":
        text = file_reader = FileReader("truth", directory)
    elif reader_kind == "saved":
        text = file_reader = FileReader("saved", directory / "ocr-out")
    else:
        from scripts.bench_text import make_reader

        text = make_reader(reader_kind)
    readers = Readers(board, text)

    rows = []
    for png_name, fen in sorted(answers.items()):
        page = Path(png_name).stem
        if file_reader:
            file_reader.page = page
        answer_board.placement = fen.split()[0]
        expected = _game((directory / f"{page}.pgn").read_text(encoding="utf-8"))
        start = time.perf_counter()
        row = Row(page, page.startswith("photo"), False, False, False, False, 0, 0.0)
        try:
            result = await analyze(
                LessonSource((directory / png_name).read_bytes()), readers, style
            )
            got = _game(result.pgn)
            got_fen = got.headers.get("FEN", "").split()
            row.board = got_fen[:1] == fen.split()[:1]
            row.side = got_fen[1:2] == fen.split()[1:2]
            row.main_line = [m.uci() for m in got.mainline_moves()] == [
                m.uci() for m in expected.mainline_moves()
            ]
            row.tree = _tree(got) == _tree(expected)
            row.notes = len(result.lesson.reading_notes)
        except PipelineError as e:
            row.error = e.code
        row.seconds = round(time.perf_counter() - start, 1)
        rows.append(row)
        flags = " ".join(
            f"{k}={'yes' if getattr(row, k) else 'NO '}"
            for k in ("board", "side", "main_line", "tree")
        )
        print(f"{page:32} {flags} notes={row.notes} {row.seconds:5.1f}s {row.error}")
    return rows


def summary(rows: list[Row]) -> None:
    for label, group in (
        ("scans", [r for r in rows if not r.photo]),
        ("photos", [r for r in rows if r.photo]),
        ("all", rows),
    ):
        if not group:
            continue
        n = len(group)

        def pct(key: str, group: list[Row] = group, n: int = n) -> str:
            return f"{sum(bool(getattr(r, key)) for r in group) / n:.0%}"

        print(
            f"{label:7} pages={n} board={pct('board')} side={pct('side')} "
            f"main_line={pct('main_line')} tree={pct('tree')} "
            f"notes/page={sum(r.notes for r in group) / n:.1f} "
            f"s/page={sum(r.seconds for r in group) / n:.1f}"
        )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("directory", type=Path)
    ap.add_argument(
        "--reader", choices=["local_ocr", "gemini", "llamaparse", "saved", "truth"], default="truth"
    )
    ap.add_argument("--board", choices=["model", "answers"], default="model")
    ap.add_argument("--json", type=Path, help="also write the rows as JSON")
    args = ap.parse_args()
    rows = asyncio.run(bench(args.directory, args.reader, args.board))
    print()
    summary(rows)
    if args.json:
        args.json.write_text(json.dumps([asdict(r) for r in rows], indent=2))


if __name__ == "__main__":
    main()
