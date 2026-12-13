# SPDX-License-Identifier: GPL-3.0-or-later
"""The author's ideas on the board: references in comments → arrows and squares (PRD §11).

Rule of the module: draw only what can be proven from the position; otherwise nothing.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import chess
import yaml

from app.models.lesson import (
    AnnotationSource,
    AnnotationStyle,
    ArrowAnnotation,
    BoardAnnotation,
    Lesson,
    MoveNode,
    MoveRefSegment,
    Segment,
    SquareAnnotation,
    SquareRefSegment,
    TextBlock,
    TextSegment,
)

MAX_ARROWS = 3  # per comment; more and the comment stays text only (case 9)
PLAN_ARROWS = 2  # multi-move plans: the first two steps (case 10)
NEGATION_WINDOW = 3  # tokens before a reference

_CLAUSE_END = re.compile(r"[.;:!?]\s|[.;:!?]$|\(|\)")
_CHAIN = re.compile(r"^\s*(?:,\s*(?:and|then)?|and(?: then)?|then|followed by|,)\s*$", re.I)
_ALTERNATIVE = re.compile(r"^\s*,?\s*or\s*$", re.I)
_PIECE_ON = re.compile(r"\b(king|queen|rook|bishop|knight|pawn)\s+on\s*$", re.I)
_PROMOTES = re.compile(
    r"\b([a-h])-pawn\s+(?:promotes|queens|will promote|will queen|cannot be stopped)", re.I
)
_PIECES = {"king": chess.KING, "queen": chess.QUEEN, "rook": chess.ROOK,
           "bishop": chess.BISHOP, "knight": chess.KNIGHT, "pawn": chess.PAWN}  # fmt: skip


@lru_cache
def keywords() -> dict[str, list[str]]:
    data = yaml.safe_load((Path(__file__).parent / "keywords.yaml").read_text())
    return {k: sorted(v, key=len, reverse=True) for k, v in data.items()}


def _phrase_re(words: list[str]) -> re.Pattern[str]:
    alts = "|".join(re.escape(w) for w in words)
    return re.compile(rf"(?<![\w-])(?:{alts})(?![\w])", re.I)


@lru_cache
def _patterns() -> dict[str, re.Pattern[str]]:
    return {k: _phrase_re(v) for k, v in keywords().items()}


def _last_match(kind: str, text: str) -> int:
    """End index of the last match of a keyword class in `text`, or -1."""
    end = -1
    for m in _patterns()[kind].finditer(text):
        end = m.end()
    return end


@dataclass
class Ref:
    index: int  # flat segment index within the comment
    seg: MoveRefSegment | SquareRefSegment
    before: str  # clause text before the reference
    after: str  # clause text after the reference
    link: str  # text between this reference and the previous one


def _flatten(blocks: list[TextBlock]) -> tuple[list[Segment], list[int]]:
    """All segments of a comment, with a clause break between paragraphs.

    Returns the segments and, for each, its index among the real segments (the
    `segmentIndex` stored on annotations); breaks get -1.
    """
    out: list[Segment] = []
    index: list[int] = []
    n = 0
    for b in blocks:
        for seg in b.segments:
            out.append(seg)
            index.append(n)
            n += 1
        out.append(TextSegment(text=". "))
        index.append(-1)
    return out, index


def _refs(segments: list[Segment], index: list[int]) -> list[Ref]:
    refs: list[Ref] = []
    texts = [s.text for s in segments]
    for i, seg in enumerate(segments):
        if not isinstance(seg, MoveRefSegment | SquareRefSegment):
            continue
        before = "".join(texts[:i])
        cut = list(_CLAUSE_END.finditer(before))
        before = before[cut[-1].end() :] if cut else before
        after = re.sub(r"^[!?+#]+", "", "".join(texts[i + 1 :]))
        m = _CLAUSE_END.search(after)
        after = after[: m.start()] if m else after
        link = ""
        j = i - 1
        while j >= 0 and isinstance(segments[j], TextSegment):
            link = segments[j].text + link
            j -= 1
        if j < 0:
            link = "\0"  # no previous reference
        refs.append(Ref(index[i], seg, before, after, link))
    return refs


def _style_for(ref: Ref) -> tuple[AnnotationStyle | None, str]:
    """Intent from the words around a reference. Returns (style, rule) or (None, reason)."""
    tokens = re.findall(r"[\w'’-]+", ref.before)
    near = " ".join(tokens[-NEGATION_WINDOW:])
    if _patterns()["negation"].search(near):
        return None, "negated"
    if _patterns()["impossible"].match(ref.after.strip()):
        return None, "impossible"
    if re.match(r"\s*-?square\b", ref.after) or _PIECE_ON.search(ref.before):
        return "target", "square-word"
    hypothetical = _patterns()["hypothetical"].search(ref.before) is not None
    best, best_pos = None, -1
    for kind in ("threat", "idea", "prevented", "target"):
        pos = _last_match(kind, ref.before)
        if pos > best_pos:
            best, best_pos = kind, pos
    if best is not None and best_pos >= 0:
        style: AnnotationStyle = best  # type: ignore[assignment]
        return style, f"{best}-word"
    after = ref.after.strip()
    for kind in ("good", "bad"):
        m = _patterns()[kind].search(after)
        if m and m.start() <= 12:  # right after the reference ("…Bxf7 wins")
            if kind == "good" and hypothetical:
                return "idea", "hypothetical"
            s2: AnnotationStyle = kind  # type: ignore[assignment]
            return s2, f"{kind}-word"
    if hypothetical:
        return "idea", "hypothetical"
    return None, "no-trigger"


def _board_for(fen: str, side: chess.Color) -> chess.Board | None:
    """The position with `side` to move, via a null move if needed (case 1)."""
    board = chess.Board(fen)
    if board.turn != side:
        if board.is_check():
            return None
        board.push(chess.Move.null())
        board.clear_stack()
    return board


def _move(board: chess.Board, san: str) -> chess.Move | None:
    try:
        return board.parse_san(san)
    except ValueError:  # illegal or ambiguous (case 5): draw nothing
        return None


class CommentAnnotator:
    def __init__(self, fens: dict[str, str], mover: chess.Color | None) -> None:
        self.fens = fens
        self.mover = mover  # side that just moved; None at the start position

    def annotate(self, node_fen: str, blocks: list[TextBlock]) -> list[BoardAnnotation]:
        segments, index = _flatten(blocks)
        out: list[BoardAnnotation] = []
        chain_style: tuple[AnnotationStyle, str] | None = None
        chain_board: chess.Board | None = None
        chain_len = 0
        for ref in _refs(segments, index):
            style: AnnotationStyle | None
            chained = bool(_CHAIN.match(ref.link)) and chain_style is not None
            alternative = bool(_ALTERNATIVE.match(ref.link)) and chain_style is not None
            if chained or alternative:
                assert chain_style is not None
                style, rule = chain_style[0], "plan" if chained else "alternatives"
                if alternative:
                    chain_len = 0
            else:
                style, rule = _style_for(ref)
            if style is None:
                chain_style, chain_board, chain_len = None, None, 0
                continue
            source = AnnotationSource(segment_index=ref.index, rule=rule)
            seg = ref.seg
            square = self._square_target(seg, ref, style, node_fen)
            if square:
                out.append(SquareAnnotation(square=square, style="target", source=source))
                chain_style, chain_board, chain_len = None, None, 0
                continue
            if not isinstance(seg, MoveRefSegment):
                continue
            if not seg.legal and rule != "plan":
                chain_style, chain_board, chain_len = None, None, 0
                continue
            # Which side plays it: the reference's own resolution, unless the intent says.
            side = chess.WHITE if seg.side == "w" else chess.BLACK
            dots = seg.text.lstrip().startswith("...")
            if not dots and self.mover is not None and seg.from_node_id in self.fens:
                if style in ("threat", "idea"):
                    side = self.mover
                elif style == "prevented":
                    side = not self.mover
            if rule == "plan" and chain_board is not None:
                board = chain_board.copy(stack=False)
                if board.turn != side:
                    if board.is_check():
                        continue
                    board.push(chess.Move.null())
            else:
                fen = self.fens.get(seg.from_node_id, node_fen)
                found = _board_for(fen, side)
                if found is None:
                    continue
                board = found
                chain_len = 0
            move = _move(board, seg.san)
            if move is None:
                chain_style, chain_board, chain_len = None, None, 0
                continue
            chain_len += 1
            chain_style = (style, rule)
            nxt = board.copy(stack=False)
            nxt.push(move)
            chain_board = nxt
            if rule == "plan" and chain_len > PLAN_ARROWS:
                continue
            frm, to = chess.square_name(move.from_square), chess.square_name(move.to_square)
            out.append(
                ArrowAnnotation.model_validate(
                    {"from": frm, "to": to, "style": style, "source": source}
                )
            )
            if board.is_capture(move) and style != "prevented":
                out.append(
                    SquareAnnotation(
                        square=to,
                        style="bad",
                        source=AnnotationSource(segment_index=ref.index, rule="capture"),
                    )
                )
        out.extend(self._promotions(segments, index, node_fen))
        if sum(isinstance(a, ArrowAnnotation) for a in out) > MAX_ARROWS:
            return []
        return out

    def _square_target(
        self,
        seg: MoveRefSegment | SquareRefSegment,
        ref: Ref,
        style: AnnotationStyle,
        node_fen: str,
    ) -> str | None:
        square = seg.square if isinstance(seg, SquareRefSegment) else None
        if isinstance(seg, MoveRefSegment) and re.fullmatch(r"[a-h][1-8]", seg.san):
            square = seg.san  # a bare square that is also a pawn move (case 3)
        if square is None:
            return None
        piece = _PIECE_ON.search(ref.before)
        if piece:
            found = chess.Board(node_fen).piece_at(chess.parse_square(square))
            return square if found and found.piece_type == _PIECES[piece.group(1).lower()] else None
        is_square_word = (
            ref.after.startswith("-square") or _last_match("square", ref.after[:8]) >= 0
        )
        if style == "target" or is_square_word:
            return square
        return None

    def _promotions(
        self, segments: list[Segment], index: list[int], fen: str
    ) -> list[BoardAnnotation]:
        out: list[BoardAnnotation] = []
        board = chess.Board(fen)
        for i, seg in enumerate(segments):
            if not isinstance(seg, TextSegment):
                continue
            for m in _PROMOTES.finditer(seg.text):
                tokens = re.findall(r"[\w'’-]+", seg.text[: m.start()])
                if _patterns()["negation"].search(" ".join(tokens[-NEGATION_WINDOW:])):
                    continue
                file = ord(m.group(1).lower()) - ord("a")
                pawns = [
                    (sq, c)
                    for c in (chess.WHITE, chess.BLACK)
                    for sq in board.pieces(chess.PAWN, c)
                    if chess.square_file(sq) == file
                ]
                if len(pawns) != 1:
                    continue  # ambiguous or missing (case 14)
                sq, color = pawns[0]
                target = chess.square(file, 7 if color == chess.WHITE else 0)
                out.append(
                    ArrowAnnotation.model_validate(
                        {
                            "from": chess.square_name(sq),
                            "to": chess.square_name(target),
                            "style": "good",
                            "source": {"segmentIndex": index[i], "rule": "promotion"},
                        }
                    )
                )
        return out


def annotate_lesson(lesson: Lesson) -> Lesson:
    """Fill `annotations` on every node from its comment (and the intro on the root)."""
    fens: dict[str, str] = {}

    def collect(n: MoveNode) -> None:
        fens[n.id] = n.fen_after
        for c in n.children:
            collect(c)

    collect(lesson.root)

    def visit(n: MoveNode, blocks: list[TextBlock]) -> None:
        board = chess.Board(n.fen_after)
        mover = None if n.ply == 0 else (not board.turn)
        n.annotations = CommentAnnotator(fens, mover).annotate(n.fen_after, blocks)
        for c in n.children:
            visit(c, c.comment)

    visit(lesson.root, lesson.intro)
    return lesson


def add_threat_arrows(lesson: Lesson, threats: list[tuple[str, chess.Move]]) -> Lesson:
    """Arrows for moves the book names a turn early ("4 Bd3 (threatening 5 Bxe4)"): the
    notation parser found them (`notation.tree.Threat`); each goes on its node."""
    nodes: dict[str, MoveNode] = {}

    def collect(n: MoveNode) -> None:
        nodes[n.id] = n
        for c in n.children:
            collect(c)

    collect(lesson.root)
    for node_id, move in threats:
        node = nodes.get(node_id)
        if node is None:
            continue
        frm, to = chess.square_name(move.from_square), chess.square_name(move.to_square)
        if any(
            isinstance(a, ArrowAnnotation) and (a.from_, a.to) == (frm, to)
            for a in node.annotations
        ):
            continue
        node.annotations.append(
            ArrowAnnotation.model_validate(
                {
                    "from": frm,
                    "to": to,
                    "style": "threat",
                    "source": {"segmentIndex": -1, "rule": "skipped-turn"},
                }
            )
        )
    return lesson
