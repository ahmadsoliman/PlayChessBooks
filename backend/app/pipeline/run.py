# SPDX-License-Identifier: GPL-3.0-or-later
"""The whole extraction: image → lesson (PRD §7). CPU steps run in worker threads."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal, Protocol

import chess
import chess.pgn
from PIL import Image, ImageOps

from app.annotate.resolver import add_threat_arrows, annotate_lesson
from app.lesson.pgn import game_to_lesson, lesson_to_pgn
from app.metrics import METRICS
from app.models.lesson import (
    BookMove,
    Lesson,
    MoveSpan,
    PageReading,
    ReadingNote,
    TextRun,
    TextSpan,
    TurnCheck,
)
from app.notation.bold import score_bold, settle_main_line
from app.notation.last_move import claimed_san
from app.notation.merge import UNREADABLE, Score, merge_readings
from app.notation.tree import LOOKALIKES_ON, parse_notation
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
from app.pipeline.marker import read_marker_glyph, read_square_beside
from app.pipeline.side import Side, side_from_marker
from app.pipeline.turn import check_turn, first_bold_move
from app.providers.prompts import READ_MARKER
from app.providers.text_readers import PAID_READERS, TextReader, read_page
from app.styles import BookStyle
from app.text.caption import take_caption
from app.text.figurines import has_groups, resolve_icons, without_groups
from app.text.normalized import NormalizedText, parse_markdown
from app.text.parts import join_parts
from app.text.text_layer import LayerItem, read_text_layer

log = logging.getLogger(__name__)

Step = Literal["layout", "board", "text", "tree"]
# Parse failures that a better text reading can fix (PRD §7.4: one retry with Gemini).


@dataclass
class Readers:
    board: BoardReader
    text: TextReader
    fallback: TextReader | None = None
    # Read every page with the fallback too and take its moves where the two differ
    # (TEXT_CROSS_CHECK): catches misreads that are still legal moves.
    cross_check: bool = False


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


MARKER_TIMEOUT_S = 20


async def _read_marker(readers: Readers, layout: Layout, img: Image.Image) -> str | None:
    square = await asyncio.to_thread(read_square_beside, img, layout.board_box)
    if square is not None:
        METRICS.count("pcb_marker_total", via="shape")
        return "W" if square == "w" else "B"
    if layout.side_marker is None:
        return None
    # A lone W or B is read from its shape, so this rarely waits for the OCR server.
    side = await asyncio.to_thread(read_marker_glyph, layout.side_marker)
    if side is not None:
        METRICS.count("pcb_marker_total", via="shape")
        return "W" if side == "w" else "B"
    if readers.text.name in PAID_READERS:
        # A paid reader (LlamaParse: 10 credits a call) for one letter isn't worth it, and it
        # would spend the account's daily budget for reading pages. The first move and
        # legality decide instead, and the review lets the user fix the side.
        METRICS.count("pcb_marker_total", via="none")
        return None
    try:
        text = await asyncio.wait_for(
            readers.text.read_markdown(layout.side_marker, READ_MARKER), MARKER_TIMEOUT_S
        )
    except (PipelineError, TimeoutError):
        METRICS.count("pcb_marker_total", via="none")
        return None  # the first move and legality can still decide
    METRICS.count("pcb_marker_total", via=readers.text.name)
    return text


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
    marker = await _read_marker(readers, layout, img)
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


@dataclass
class LessonSource:
    """What one lesson is read from: a photo or a PDF region crop (PRD §24.4)."""

    image: bytes
    start_fen: str | None = None  # confirmed in the review step
    text_layer: list[LayerItem] | None = None  # the PDF's own text for the region
    # Where the lesson's text goes on: crops of the next column or page, or more photos,
    # holding text only (docs/split-lessons.md). Each is read on its own, at full size.
    continuations: list[bytes] = field(default_factory=list)
    # A second reading of the same page ("Read the text again"): see `second_look`.
    again: bool = False


class TextSource(Protocol):
    @property
    def name(self) -> str: ...

    async def read(self, texts: list[Image.Image]) -> NormalizedText: ...


@dataclass
class ReaderSource:
    """OCR of the text images (the text part of the lesson image, then its continuations)
    with a text reader. Each image is read on its own; the readings are joined."""

    reader: TextReader

    @property
    def name(self) -> str:
        return self.reader.name

    async def read(self, texts: list[Image.Image]) -> NormalizedText:
        if not texts:
            return NormalizedText()
        # The first part alone, then a few at once, so that a lesson with 20 parts is read in
        # time (JOB_TIMEOUT_S). A local reader takes one page at a time. A part that fails stops
        # the reading before more parts cost a paid call.
        parts = [await read_page(self.reader, texts[0])]
        at_once = getattr(self.reader, "at_once", 1)
        for n in range(1, len(texts), at_once):
            some = texts[n : n + at_once]
            parts += await asyncio.gather(*(read_page(self.reader, t) for t in some))
        md = join_parts([p.markdown for p in parts])
        if not has_groups(md):
            doc = parse_markdown(md)
            doc.main_line = [move for p in parts for move in p.main_line]
            doc.last_move = claimed_san(parts[0].last_move_played)
            return doc
        doc = parse_markdown(without_groups(md))
        doc.icon_markdown = md
        return doc


@dataclass
class TextLayerSource:
    items: list[LayerItem]
    name: str = "text_layer"

    async def read(self, texts: list[Image.Image]) -> NormalizedText:
        return read_text_layer(self.items)


def text_images(
    layout: Layout | None, img: Image.Image, continuations: list[Image.Image]
) -> list[Image.Image]:
    """What a reader reads: the text around the diagram (the whole image when it has none),
    then every continuation."""
    text = layout.text if layout is not None else img
    return ([text] if text is not None else []) + continuations


MAX_SECOND_LOOK = 3000  # px on the long side
# The browser sends parts of 2500 px at most. A lesson can have 20 of them, all in memory.
MAX_PART_SIDE = 3000


def load_part(data: bytes) -> Image.Image:
    """An image where the text goes on, no larger than reading it needs."""
    img = load_image(data)
    img.thumbnail((MAX_PART_SIDE, MAX_PART_SIDE), Image.Resampling.LANCZOS)
    return img


def second_look(img: Image.Image) -> Image.Image:
    """The image larger and with full contrast. The readers answer the same image the same
    way (temperature 0), so a second reading needs a somewhat different, clearer one."""
    scale = max(1.0, min(1.4, MAX_SECOND_LOOK / max(img.size)))
    size = (round(img.width * scale), round(img.height * scale))
    grey = ImageOps.autocontrast(img.convert("L"), cutoff=1)
    return grey.resize(size, Image.Resampling.LANCZOS).convert("RGB")


def text_sources(
    source: LessonSource, readers: Readers, texts: list[Image.Image]
) -> list[TextSource]:
    """In order: the PDF's own text (free and exact), the local reader, the fallback."""
    sources: list[TextSource] = []
    if source.text_layer:
        sources.append(TextLayerSource(source.text_layer))
    if texts or not sources:
        sources.append(ReaderSource(readers.text))
        if readers.fallback is not None and texts:
            sources.append(ReaderSource(readers.fallback))
    return sources


async def analyze(
    source: LessonSource,
    readers: Readers,
    style: BookStyle,
    progress: Callable[[Step], None] = lambda _step: None,
) -> Analysis:
    """The whole reading. With `source.start_fen` (confirmed in the review step) the board is
    not read again and the position is trusted; the side to move is checked against the
    book's moves (pipeline/turn.py). The image may then have no diagram at all: the user
    chose the position, and the whole image is text."""
    confirmed = checked_start_fen(source.start_fen) if source.start_fen else None
    progress("layout")
    img = await asyncio.to_thread(load_image, source.image)
    layout: Layout | None = None
    try:
        layout = await asyncio.to_thread(style.locate_regions, img)
    except PipelineError as e:
        if confirmed is None or e.code != "BOARD_NOT_FOUND":
            raise
    more = [await asyncio.to_thread(load_part, data) for data in source.continuations]
    texts = text_images(layout, img, more)
    if source.again:
        texts = [await asyncio.to_thread(second_look, t) for t in texts]

    if confirmed:
        placement = confirmed.split()[0]
    else:
        assert layout is not None  # only a confirmed position goes on without a diagram
        progress("board")
        placement, _low, _flipped = await _read_placement(readers, layout)

    partial_fen = confirmed or f"{placement} w - - 0 1"
    try:
        progress("text")
        marker = None if layout is None or confirmed else await _read_marker(readers, layout, img)

        caption_side: Side | None = None  # in words under the diagram: "Black to move"

        def fen_of(doc: NormalizedText) -> str:
            if confirmed:
                if caption_side == confirmed.split()[1]:
                    return confirmed  # the user and the book agree
                turn = check_turn(confirmed, doc)
                if turn.verdict == "switch" and turn.other_fen:
                    return turn.other_fen
                return confirmed
            if caption_side is not None:
                return full_fen(placement, caption_side)
            first_move, first_san = first_bold_move(doc)
            side = style.side_to_move(placement, marker, first_move, first_san)
            return full_fen(placement, side)

        def name_icons(md: str) -> NormalizedText:
            """The page with the piece icons the OCR dropped named (text/figurines.py)."""

            def score(doc: NormalizedText) -> tuple[int, int]:
                token = LOOKALIKES_ON.set(False)
                try:
                    parsed = parse_notation(fen_of(doc), doc, strict=False)
                finally:
                    LOOKALIKES_ON.reset(token)
                return -len(parsed.notes), _count_moves(parsed.game)

            return resolve_icons(md, lambda m: style.normalize(parse_markdown(m)), score)

        def settle(raw: NormalizedText) -> NormalizedText:
            """The page with its main line in bold, whatever the reader made of the bold."""

            def score(doc: NormalizedText) -> Score:
                try:
                    return score_bold(fen_of(doc), doc)
                except PipelineError:  # whose move it is can't be told from this bold
                    return UNREADABLE

            return settle_main_line(raw, style.normalize, score)

        last_move: str | None = None  # claimed by a reader; checked in the tree builder

        def build(doc: NormalizedText) -> tuple[Lesson, str]:
            fen = fen_of(doc)
            doc.last_move = last_move
            nonlocal partial_fen
            partial_fen = fen
            lesson = build_lesson(fen, doc)
            add_turn_check(lesson, doc, switched=confirmed is not None and fen != confirmed)
            return lesson, lesson_to_pgn(lesson)

        # Each source in turn until one reads cleanly; the best reading is kept. When none
        # is clean, the readings are combined move by move (notation/merge.py).
        best: tuple[Lesson, str, str] | None = None
        readings: list[tuple[str, NormalizedText]] = []
        sources = text_sources(source, readers, texts)
        checking = False
        for n, src in enumerate(sources):
            progress("text")
            try:
                raw = await src.read(texts)
                last_move = raw.last_move or last_move
                if raw.icon_markdown:
                    doc = await asyncio.to_thread(name_icons, raw.icon_markdown)
                else:
                    side, caption = take_caption(raw)
                    caption_side = side or caption_side
                    doc = await asyncio.to_thread(settle, raw)
                    if caption:
                        doc.paragraphs.insert(0, caption)
            except PipelineError as e:
                # A reader that fails (down, timed out, out of credits) hands over to the next.
                # No access (free lessons used), signed out or already read again: every
                # other reader answers the same, so say so straight away.
                last = n == len(sources) - 1
                if e.code in ("NO_ACCESS", "AUTH_REQUIRED", "REREAD_USED"):
                    raise
                if best is None and isinstance(src, ReaderSource) and last:
                    raise
                log.warning("text source %s failed (%s)", src.name, e.code)
                continue
            if best is not None and not doc.paragraphs:
                continue
            progress("tree")
            if checking and best is not None:
                # The first reading was clean; this one only corrects its moves.
                checked = await asyncio.to_thread(
                    _cross_check, best, readings[0], src.name, doc, build
                )
                best = checked or best
                break
            lesson, pgn = await asyncio.to_thread(build, doc)
            readings.append((src.name, doc))
            if best is None or _worse(best[0], lesson):
                best = (lesson, pgn, src.name)
            if not best[0].reading_notes:
                # Clean. With cross-checking on, the fallback still reads the page: a
                # misread piece that is still a legal move gives no note (PRD §7.4).
                nxt = sources[n + 1] if n + 1 < len(sources) else None
                checking = (
                    readers.cross_check
                    and len(readings) == 1
                    and isinstance(src, ReaderSource)
                    and isinstance(nxt, ReaderSource)
                )
                if checking:
                    continue
                break
            log.info("%d reading notes with %s", len(lesson.reading_notes), src.name)
            if len(readings) > 1:
                merged = await asyncio.to_thread(_merge, best[0].start_fen, readings, build)
                if merged and _worse(best[0], merged[0]):
                    best = merged
                if not best[0].reading_notes:
                    break
        if best is None:  # every source failed: a lesson on the position, with a note
            lesson, pgn = await asyncio.to_thread(build, NormalizedText())
            best = (lesson, pgn, "none")
    except PipelineError as e:
        e.partial = {"startFen": partial_fen}
        raise
    return Analysis(*best)


def build_lesson(fen: str, doc: NormalizedText) -> Lesson:
    """The lesson read from `doc`, starting at `fen`, with the page text and where each
    move is printed in it (`Lesson.reading`), so the user can fix a misread move."""
    # Lenient: a move that can't be read is noted and its text kept, so the user
    # gets a lesson with the problem flagged instead of an error (reading_notes).
    parsed = parse_notation(fen, doc, strict=False)
    node_ids: dict[int, str] = {}
    lesson = game_to_lesson(parsed.game, diagram_label=parsed.diagram_label, node_ids=node_ids)

    def span(at: tuple[int, int, int, int] | None) -> TextSpan | None:
        if at is None:
            return None
        return TextSpan(paragraph=at[0], run=at[1], start=at[2], end=at[3])

    lesson.reading_notes = [
        ReadingNote(
            kind=n.kind,
            node_id=node_ids[id(n.node)],
            message=n.message,
            move=n.move,
            sentence=n.sentence,
            span=span(n.span),
        )
        for n in parsed.notes
    ]
    if not doc.paragraphs:
        lesson.reading_notes = [
            ReadingNote(
                kind="noMainLine",
                node_id=lesson.root.id,
                message="No text was found next to the diagram.",
            )
        ]
    if parsed.last_move is not None:
        last = parsed.last_move
        lesson.last_move = BookMove(
            number=last.number,
            side="b" if last.black else "w",
            san=last.san,
            from_=None if last.from_square is None else chess.square_name(last.from_square),
            to=chess.square_name(last.to_square),
        )
    before_main = {node_ids[key] for key in parsed.before_main}
    for child in lesson.root.children:
        child.before_main = child.id in before_main
    lesson = annotate_lesson(lesson)
    add_threat_arrows(lesson, [(node_ids[id(t.node)], t.move) for t in parsed.threats])
    if doc.paragraphs:
        lesson.reading = PageReading(
            paragraphs=[[TextRun(text=r.text, bold=r.bold) for r in p] for p in doc.paragraphs],
            moves=[
                MoveSpan(node_id=node_ids[key], span=TextSpan(paragraph=a, run=b, start=c, end=d))
                for key, (a, b, c, d) in parsed.spans.items()
                if key in node_ids
            ],
        )
    return lesson


def add_turn_check(lesson: Lesson, doc: NormalizedText, switched: bool = False) -> None:
    """Note on the lesson whether the book's moves fit the side to move it was read with."""
    if lesson.reading is None:
        return
    suggested: Side | None = None
    if not switched and check_turn(lesson.start_fen, doc).verdict != "keep":
        suggested = "w" if lesson.start_fen.split()[1] == "b" else "b"
    lesson.reading.turn = TurnCheck(
        first_move=first_bold_move(doc)[0], switched=switched, suggested=suggested
    )


def _count_moves(game: chess.pgn.GameNode) -> int:
    return sum(1 + _count_moves(v) for v in game.variations)


def _cross_check(
    best: tuple[Lesson, str, str],
    first: tuple[str, NormalizedText],
    other_name: str,
    other: NormalizedText,
    build: Callable[[NormalizedText], tuple[Lesson, str]],
) -> tuple[Lesson, str, str] | None:
    """A clean first reading with the other reader's moves wherever they differ and the page
    still reads as well (merge_readings with trust_other_moves). None when nothing changes."""
    name, doc = first
    merged = merge_readings(best[0].start_fen, doc, other, trust_other_moves=True)
    if merged is doc:
        return None
    lesson, pgn = build(merged)
    if _worse(lesson, best[0]):
        return None
    return lesson, pgn, f"{name}+{other_name}"


def _merge(
    fen: str,
    readings: list[tuple[str, NormalizedText]],
    build: Callable[[NormalizedText], tuple[Lesson, str]],
) -> tuple[Lesson, str, str] | None:
    """The newest reading combined with each earlier one, both ways round; the best result.
    None when combining fixes nothing."""
    best: tuple[Lesson, str, str] | None = None
    new_name, new = readings[-1]
    for old_name, old in readings[:-1]:
        for (base_name, base), (other_name, other) in (
            ((old_name, old), (new_name, new)),
            ((new_name, new), (old_name, old)),
        ):
            doc = merge_readings(fen, base, other)
            if doc is base:
                continue
            lesson, pgn = build(doc)
            if best is None or _worse(best[0], lesson):
                best = (lesson, pgn, f"{base_name}+{other_name}")
    return best


def _worse(a: Lesson, b: Lesson) -> bool:
    """Whether reading `a` is worse than `b`: no main line at all, then more notes."""

    def badness(lesson: Lesson) -> tuple[bool, int]:
        notes = lesson.reading_notes
        return any(n.kind == "noMainLine" for n in notes), len(notes)

    return badness(b) < badness(a)
