# SPDX-License-Identifier: GPL-3.0-or-later
"""The whole extraction: image → lesson (PRD §7). CPU steps run in worker threads."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

import chess

from app.annotate.resolver import annotate_lesson
from app.lesson.pgn import game_to_lesson, lesson_to_pgn
from app.models.lesson import Lesson
from app.notation.tokens import tokenize
from app.notation.tree import parse_notation
from app.pipeline.board import (
    BoardReader,
    checked_start_fen,
    full_fen,
    looks_flipped,
    validate_placement,
)
from app.pipeline.errors import PipelineError
from app.pipeline.image import load_image
from app.pipeline.layout import Layout
from app.pipeline.side import side_from_marker
from app.providers.prompts import READ_MARKER
from app.providers.text_readers import TextReader
from app.styles import BookStyle
from app.text.normalized import NormalizedText, parse_markdown

log = logging.getLogger(__name__)

Step = Literal["layout", "board", "text", "tree"]
# Parse failures that a better text reading can fix (PRD §7.4: one retry with Gemini).
RETRYABLE = {"ILLEGAL_MOVE", "VARIATION_UNANCHORED", "TEXT_UNREADABLE"}


@dataclass
class Readers:
    board: BoardReader
    text: TextReader
    fallback: TextReader | None = None


@dataclass
class BoardRead:
    fen: str
    low_confidence: list[str]
    flipped: bool
    side_known: bool  # False when the side to move is only a guess
    # Where the diagram is in the photo, as fractions of its width and height (x0, y0, x1, y1),
    # so the review can show just that part of the photo.
    board_box: tuple[float, float, float, float] | None = None


@dataclass
class Analysis:
    lesson: Lesson
    pgn: str
    text_reader: str  # which reader produced the text; job metadata only


def rotate_placement(placement: str) -> str:
    board = chess.Board(f"{placement} w - - 0 1")
    return board.transform(chess.flip_vertical).transform(chess.flip_horizontal).board_fen()


def first_bold_move(doc: NormalizedText) -> tuple[str | None, str | None]:
    """The first bold move as printed ("1...Ke7") and its SAN ("Ke7")."""
    tokens = tokenize(doc)
    for i, t in enumerate(tokens):
        if t.kind == "SAN" and t.bold:
            prefix = tokens[i - 1].text if i and tokens[i - 1].kind == "NUMBER" else ""
            return prefix + t.text, t.text
    return None, None


MARKER_TIMEOUT_S = 20


async def _read_marker(readers: Readers, layout: Layout) -> str | None:
    if layout.side_marker is None:
        return None
    try:
        return await asyncio.wait_for(
            readers.text.read_markdown(layout.side_marker, READ_MARKER), MARKER_TIMEOUT_S
        )
    except (PipelineError, TimeoutError):
        return None  # the first move and legality can still decide


async def _read_placement(readers: Readers, layout: Layout) -> tuple[str, list[str], bool]:
    result = await asyncio.to_thread(readers.board.read, layout.board)
    placement = result.placement
    validate_placement(placement)
    flipped = looks_flipped(placement)
    low = result.low_confidence
    if flipped:
        placement = rotate_placement(placement)
        low = [chess.square_name(63 - chess.parse_square(sq)) for sq in low]  # 180° turn
    return placement, low, flipped


async def read_board(data: bytes, readers: Readers, style: BookStyle) -> BoardRead:
    """Board only, for the position review step (PRD §22.3)."""
    img = await asyncio.to_thread(load_image, data)
    layout = await asyncio.to_thread(style.locate_regions, img)
    placement, low, flipped = await _read_placement(readers, layout)
    marker = await _read_marker(readers, layout)
    side = side_from_marker(marker)
    w, h = img.size
    x0, y0, x1, y1 = layout.board_box
    box = (round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4))
    candidates = [side] if side else ["w", "b"]
    for s in candidates:
        try:
            return BoardRead(full_fen(placement, s), low, flipped, side is not None, box)
        except PipelineError:
            continue
    # Not legal for either side: return it anyway so the user can fix it in the editor.
    return BoardRead(f"{placement} {side or 'w'} - - 0 1", low, flipped, False, box)


async def analyze(
    data: bytes,
    readers: Readers,
    style: BookStyle,
    progress: Callable[[Step], None] = lambda _step: None,
    start_fen: str | None = None,
) -> Analysis:
    """The whole reading. With `start_fen` (confirmed in the review step) the board is
    not read again and the position, side to move included, is trusted."""
    confirmed = checked_start_fen(start_fen) if start_fen else None
    progress("layout")
    img = await asyncio.to_thread(load_image, data)
    layout = await asyncio.to_thread(style.locate_regions, img)

    if confirmed:
        placement = confirmed.split()[0]
    else:
        progress("board")
        placement, _low, _flipped = await _read_placement(readers, layout)

    partial_fen = confirmed or f"{placement} w - - 0 1"
    try:
        progress("text")
        if layout.text is None:
            raise PipelineError("TEXT_UNREADABLE", "No text was found next to the diagram.")
        marker = None if confirmed else await _read_marker(readers, layout)
        reader = readers.text
        doc = style.normalize(parse_markdown(await reader.read_markdown(layout.text)))

        def build(doc: NormalizedText) -> tuple[Lesson, str]:
            if confirmed:
                fen = confirmed
            else:
                first_move, first_san = first_bold_move(doc)
                side = style.side_to_move(placement, marker, first_move, first_san)
                fen = full_fen(placement, side)
            nonlocal partial_fen
            partial_fen = fen
            parsed = parse_notation(fen, doc)
            lesson = annotate_lesson(
                game_to_lesson(parsed.game, diagram_label=parsed.diagram_label)
            )
            return lesson, lesson_to_pgn(lesson)

        progress("tree")
        try:
            lesson, pgn = await asyncio.to_thread(build, doc)
        except PipelineError as e:
            if e.code not in RETRYABLE or readers.fallback is None:
                raise
            log.info(
                "parse failed with %s (%s); retrying with %s",
                reader.name,
                e.code,
                readers.fallback.name,
            )
            progress("text")
            reader = readers.fallback
            doc = style.normalize(parse_markdown(await reader.read_markdown(layout.text)))
            progress("tree")
            lesson, pgn = await asyncio.to_thread(build, doc)
    except PipelineError as e:
        e.partial = {"startFen": partial_fen}
        raise
    return Analysis(lesson, pgn, reader.name)
