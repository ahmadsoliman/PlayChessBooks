# SPDX-License-Identifier: GPL-3.0-or-later
"""Convert between PGN and the Lesson schema.

The extraction pipeline (M5) builds a python-chess game tree, then uses `game_to_lesson`.
`lesson_to_pgn` is the reference for the frontend's "Copy PGN".
"""

from __future__ import annotations

import io
import itertools
import re
from collections.abc import Iterator
from datetime import UTC, datetime
from uuid import uuid4

import chess
import chess.pgn

from app.models.lesson import (
    Lesson,
    LessonSource,
    MoveNode,
    MoveRefSegment,
    Segment,
    SquareRefSegment,
    TextBlock,
    TextSegment,
)

# Headers that describe the setup rather than the game; they are rebuilt from start_fen.
_SETUP_HEADERS = {"SetUp", "FEN"}
_UNKNOWN_VALUES = {"", "?", "????.??.??", "*"}

# A move or square mentioned in prose: "...Kf7", "g5", "Bxf7+", "e8=Q".
_REF_RE = re.compile(
    r"(?<![\w.])(?P<dots>\.\.\.)?"
    r"(?P<san>(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])"
    r"(?:=[QRBN])?[+#]?)"
    r"(?![\w])"
)
_SQUARE_RE = re.compile(r"^[a-h][1-8]$")


class PgnError(ValueError):
    pass


def pgn_to_lesson(
    pgn: str,
    *,
    lesson_id: str | None = None,
    created_at: str | None = None,
    diagram_label: str | None = None,
) -> Lesson:
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        raise PgnError("No game found in PGN")
    if game.errors:
        raise PgnError(f"Invalid PGN: {game.errors[0]}")
    return game_to_lesson(
        game, lesson_id=lesson_id, created_at=created_at, diagram_label=diagram_label
    )


def game_to_lesson(
    game: chess.pgn.Game,
    *,
    lesson_id: str | None = None,
    created_at: str | None = None,
    diagram_label: str | None = None,
    node_ids: dict[int, str] | None = None,
) -> Lesson:
    """`node_ids`, if given, is filled with the lesson node id of each game node
    (keyed by `id(game_node)`)."""
    ids = (f"n{i}" for i in itertools.count())
    start_board = game.board()
    root = MoveNode(
        id=next(ids),
        ply=0,
        san="",
        uci="",
        fen_after=start_board.fen(),
        is_main_line=True,
    )
    node_ids = node_ids if node_ids is not None else {}
    node_ids[id(game)] = root.id
    _add_children(game, root, ids, node_ids)

    headers = {
        k: v
        for k, v in game.headers.items()
        if k not in _SETUP_HEADERS and v not in _UNKNOWN_VALUES
    }
    white, black = headers.get("White"), headers.get("Black")
    # A study has only its composer (White).
    title = f"{white} – {black}" if white and black else white or diagram_label or "Untitled lesson"

    return Lesson(
        id=lesson_id or str(uuid4()),
        title=title,
        created_at=created_at or datetime.now(UTC).isoformat(timespec="seconds"),
        source=LessonSource(diagram_label=diagram_label),
        headers=headers,
        start_fen=start_board.fen(),
        intro=text_to_blocks(_join(game.comments), start_board, root.id),
        root=root,
    )


def _add_children(
    gnode: chess.pgn.GameNode, lnode: MoveNode, ids: Iterator[str], node_ids: dict[int, str]
) -> None:
    parent_board = gnode.board()
    for child in gnode.variations:
        board_after = child.board()
        node_id = next(ids)
        node_ids[id(child)] = node_id
        lchild = MoveNode(
            id=node_id,
            ply=lnode.ply + 1,
            san=parent_board.san(child.move),
            uci=child.move.uci(),
            fen_after=board_after.fen(),
            nags=sorted(child.nags),
            # A pre-comment is about the position before the move.
            pre_comment=text_to_blocks(_join(child.starting_comments), parent_board, lnode.id),
            comment=text_to_blocks(
                _join(child.comments), board_after, node_id, fallback=(parent_board, lnode.id)
            ),
            is_main_line=child.is_mainline(),
        )
        lnode.children.append(lchild)
        _add_children(child, lchild, ids, node_ids)


def _join(comments: list[str]) -> str:
    """python-chess 2 keeps each {...} comment separately; we treat them as paragraphs."""
    return "\n\n".join(c for c in comments if c.strip())


Fallback = tuple[chess.Board, str] | None


def text_to_blocks(
    text: str, board: chess.Board, node_id: str, fallback: Fallback = None
) -> list[TextBlock]:
    """Split a comment into paragraphs and mark the moves and squares it mentions.

    `fallback` is the position before the move: authors often talk about the move just
    played or its alternatives (PRD §11.3, case 4).
    """
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text or "")]
    return [
        TextBlock(segments=segment_text(" ".join(p.split()), board, node_id, fallback))
        for p in paragraphs
        if p
    ]


def segment_text(
    text: str, board: chess.Board, node_id: str, fallback: Fallback = None
) -> list[Segment]:
    segments: list[Segment] = []
    pos = 0
    for m in _REF_RE.finditer(text):
        if _in_score(text, m.start(), m.end()):
            continue
        san, dots = m.group("san"), bool(m.group("dots"))
        ref = _resolve_ref(san, dots, board, node_id, m.group(0), squares=fallback is None)
        if ref is None and fallback is not None:
            ref = _resolve_ref(san, dots, fallback[0], fallback[1], m.group(0), squares=False)
        if ref is None and fallback is not None:
            ref = _resolve_ref(san, dots, board, node_id, m.group(0), squares=True)
        if ref is None and not _SQUARE_RE.match(san):
            # Not playable here, but maybe later in a plan ("Ng5 and then Nxf7"); the
            # annotator decides. The app shows it as plain text.
            ref = MoveRefSegment(
                text=m.group(0),
                san=san,
                from_node_id=node_id,
                side="b" if dots else "w",
                legal=False,
            )
        if ref is None:
            continue
        if m.start() > pos:
            segments.append(TextSegment(text=text[pos : m.start()]))
        segments.append(ref)
        pos = m.end()
    if pos < len(text):
        segments.append(TextSegment(text=text[pos:]))
    return segments


def _in_score(text: str, start: int, end: int) -> bool:
    """Skip things like "a 3-1 majority" or "2-1" that only look like references."""
    return bool(re.match(r"[-–]\d", text[end : end + 2]))


def _resolve_ref(
    san: str, black_only: bool, board: chess.Board, node_id: str, raw: str, squares: bool = True
) -> Segment | None:
    """Find which side can legally play `san` from this position.

    Tries the side to move first, then the other side (via a null move), because
    comments often describe a threat of the side that has just moved (PRD §11.3, case 1).
    """
    sides = [chess.BLACK] if black_only else [board.turn, not board.turn]
    for side in sides:
        b = board.copy(stack=False)
        if b.turn != side:
            if b.is_check():
                continue
            b.push(chess.Move.null())
        try:
            move = b.parse_san(san)
        except ValueError:
            continue
        return MoveRefSegment(
            text=raw,
            san=b.san(move),
            from_node_id=node_id,
            side="w" if side == chess.WHITE else "b",
            legal=True,
        )
    if squares and _SQUARE_RE.match(san) and not black_only:
        return SquareRefSegment(text=raw, square=san)
    return None


def lesson_to_pgn(lesson: Lesson) -> str:
    game = chess.pgn.Game()
    game.setup(chess.Board(lesson.start_fen))
    for k, v in lesson.headers.items():
        game.headers[k] = v
    intro = blocks_to_text(lesson.intro)
    if intro:
        game.comments = [intro]
    _export_children(lesson.root, game)
    exporter = chess.pgn.StringExporter(headers=True, variations=True, comments=True)
    return game.accept(exporter)


def _export_children(lnode: MoveNode, gnode: chess.pgn.GameNode) -> None:
    for lchild in lnode.children:
        gchild = gnode.add_variation(
            chess.Move.from_uci(lchild.uci),
            comment=blocks_to_text(lchild.comment),
            starting_comment=blocks_to_text(lchild.pre_comment),
            nags=lchild.nags,
        )
        _export_children(lchild, gchild)


def blocks_to_text(blocks: list[TextBlock]) -> str:
    return "\n\n".join("".join(s.text for s in b.segments) for b in blocks)
