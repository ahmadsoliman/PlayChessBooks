# SPDX-License-Identifier: GPL-3.0-or-later
"""Benchmark the whole reading of real pages: board, side to move, main line, whole tree.

Usage:
    uv run python -m scripts.bench_pages DIR [--reader local_ocr|gemini|llamaparse|google_docai|
                                                       google_vision|saved|truth]
                                             [--board model|answers] [--cross-check]
                                             [--save OUT_DIR] [--json OUT]

DIR holds, per page, ``name.png`` (a scan or a phone photo), ``name.pgn`` (the hand-checked
move tree) and ``name.md`` (the hand transcription), plus ``answers.json`` mapping
``name.png`` to its starting FEN. Phone photos go in the same folder; give them names that
say so (``photo-...``) and the report counts them apart.

DIR can also be fixtures-private/lessons: lessons over several photos, one folder each
(part-N.png, lesson.pgn, answer.json); the start position is given there.

Readers: ``local_ocr``, ``gemini`` and ``llamaparse`` read the page; ``saved`` uses
``ocr-out/name.md`` (a saved OCR run); ``truth`` uses ``name.md``, which measures everything
but the text reader.
``google_docai`` and ``google_vision`` are Google Cloud OCR (app/providers/google_ocr.py).
``--cross-check`` adds Gemini as the second reader that checks every page's moves, as in
production. ``--save OUT_DIR`` writes every reading (markdown, and Google's raw JSON) there,
named after the page and the reader, so it can be studied without paying again;
``json_docai`` / ``json_vision`` with ``--from OUT_DIR`` read those saved Google answers again
with today's code.

``--board answers`` takes the board from answers.json instead of the board model, to check the
text side without the model.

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
from app.providers.text_readers import PageReadout, TextReader, read_page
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


class SavingReader:
    """Wraps a reader and writes each reading to a folder (Google: its raw JSON too)."""

    def __init__(self, inner: TextReader, folder: Path) -> None:
        self.inner = inner
        self.name = inner.name
        self.folder = folder
        self.page = ""
        self.count = 0
        folder.mkdir(parents=True, exist_ok=True)

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if prompt != TRANSCRIBE_PAGE:
            return await self.inner.read_markdown(image, prompt)
        self.count += 1
        stem = f"{self.page}.{self.name}.{self.count}"
        read_raw = getattr(self.inner, "read_raw", None)
        if read_raw is not None:
            data = await read_raw(image)
            (self.folder / f"{stem}.json").write_text(json.dumps(data), encoding="utf-8")
            md = str(self.inner.markdown(data, image))  # type: ignore[attr-defined]
        else:
            md = await self.inner.read_markdown(image, prompt)
        (self.folder / f"{stem}.md").write_text(md, encoding="utf-8")
        return md

    async def read_page(self, image: Image.Image) -> PageReadout:
        if getattr(self.inner, "read_page", None) is None:
            return PageReadout(markdown=await self.read_markdown(image))
        self.count += 1
        stem = f"{self.page}.{self.name}.{self.count}"
        readout = await read_page(self.inner, image)
        (self.folder / f"{stem}.json").write_text(readout.model_dump_json(indent=1), "utf-8")
        (self.folder / f"{stem}.md").write_text(readout.markdown, encoding="utf-8")
        return readout


class JsonReader:
    """Google OCR answers saved by ``--save``, turned into markdown again with today's code:
    tune google_ocr.py without paying for new readings."""

    def __init__(self, mode: str, folder: Path) -> None:
        from app.providers.google_ocr import docai_markdown, vision_markdown

        self.name = "google_ocr"
        self.folder = folder
        self.page = ""
        self.count = 0
        self.convert = docai_markdown if mode == "docai" else vision_markdown
        self.mode = mode

    async def read_markdown(self, image: Image.Image, prompt: str = TRANSCRIBE_PAGE) -> str:
        if prompt != TRANSCRIBE_PAGE:
            return ""
        self.count += 1
        found = sorted(self.folder.glob(f"{self.page}.*.{self.count}.json"))
        if not found:
            raise PipelineError("TEXT_UNREADABLE", f"no saved reading for {self.page}")
        data = json.loads(found[0].read_text(encoding="utf-8"))
        if self.mode == "docai":
            return self.convert(data.get("document") or {}, image)
        answer = (data.get("responses") or [{}])[0]
        return self.convert(answer.get("fullTextAnnotation") or {}, image)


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


async def bench(
    directory: Path,
    reader_kind: str,
    board_kind: str,
    cross_check: bool = False,
    save: Path | None = None,
    saved_json: Path | None = None,
) -> list[Row]:
    settings = get_settings()
    style = STYLES["figurine-wb"]
    answer_board = AnswerBoard()
    board = answer_board if board_kind == "answers" else BoardModelReader(settings.board_model_path)
    file_reader: FileReader | None = None
    json_reader: JsonReader | None = None
    text: TextReader
    if reader_kind == "truth":
        text = file_reader = FileReader("truth", directory)
    elif reader_kind == "saved":
        text = file_reader = FileReader("saved", directory / "ocr-out")
    elif reader_kind in ("json_docai", "json_vision"):
        if saved_json is None:
            raise SystemExit("--from DIR is needed with json_docai / json_vision")
        json_reader = JsonReader(reader_kind.removeprefix("json_"), saved_json)
        text = json_reader
    else:
        from scripts.bench_text import make_reader

        text = make_reader(reader_kind)
    fallback: TextReader | None = None
    if cross_check:
        from scripts.bench_text import make_reader

        fallback = make_reader("gemini")
    saving = [SavingReader(r, save) for r in (text, fallback) if r and save]
    if saving:
        text = saving[0]
        fallback = saving[1] if len(saving) > 1 else fallback
    readers = Readers(board, text, fallback, cross_check)
    if not (directory / "answers.json").exists():
        return await bench_lessons(directory, readers, saving)
    answers: dict[str, str] = json.loads((directory / "answers.json").read_text())

    rows = []
    for png_name, fen in sorted(answers.items()):
        page = Path(png_name).stem
        if file_reader:
            file_reader.page = page
        if json_reader:
            json_reader.page, json_reader.count = page, 0
        for saver in saving:
            saver.page, saver.count = page, 0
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


async def bench_lessons(directory: Path, readers: Readers, savers: list[SavingReader]) -> list[Row]:
    """Lessons over several photos (fixtures-private/lessons): each folder holds part-N.png,
    lesson.pgn and answer.json (the start FEN). The board is given, so only the text counts."""
    style = STYLES["figurine-wb"]
    rows = []
    for folder in sorted(p for p in directory.iterdir() if (p / "answer.json").exists()):
        fen = json.loads((folder / "answer.json").read_text())["fen"]
        images = [p.read_bytes() for p in sorted(folder.glob("part-*.png"))]
        for saver in savers:
            saver.page, saver.count = folder.name, 0
        expected = _game((folder / "lesson.pgn").read_text(encoding="utf-8"))
        row = Row(folder.name, True, True, True, False, False, 0, 0.0)
        start = time.perf_counter()
        try:
            source = LessonSource(images[0], start_fen=fen, continuations=images[1:])
            result = await analyze(source, readers, style)
            got = _game(result.pgn)
            row.main_line = [m.uci() for m in got.mainline_moves()] == [
                m.uci() for m in expected.mainline_moves()
            ]
            row.tree = _tree(got) == _tree(expected)
            row.notes = len(result.lesson.reading_notes)
        except PipelineError as e:
            row.error = e.code
        row.seconds = round(time.perf_counter() - start, 1)
        rows.append(row)
        print(
            f"{folder.name:32} main_line={'yes' if row.main_line else 'NO '} "
            f"tree={'yes' if row.tree else 'NO '} notes={row.notes} {row.seconds:5.1f}s {row.error}"
        )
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
        "--reader",
        choices=[
            "local_ocr",
            "gemini",
            "llamaparse",
            "google_docai",
            "google_vision",
            "json_docai",
            "json_vision",
            "saved",
            "truth",
        ],
        default="truth",
    )
    ap.add_argument("--board", choices=["model", "answers"], default="model")
    ap.add_argument("--cross-check", action="store_true", help="Gemini checks every page too")
    ap.add_argument("--save", type=Path, help="write every reading to this folder")
    ap.add_argument("--from", dest="saved_json", type=Path, help="saved JSON for json_* readers")
    ap.add_argument("--json", type=Path, help="also write the rows as JSON")
    args = ap.parse_args()
    rows = asyncio.run(
        bench(args.directory, args.reader, args.board, args.cross_check, args.save, args.saved_json)
    )
    print()
    summary(rows)
    if args.json:
        args.json.write_text(json.dumps([asdict(r) for r in rows], indent=2))


if __name__ == "__main__":
    main()
