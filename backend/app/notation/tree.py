# SPDX-License-Identifier: GPL-3.0-or-later
"""Notation parser: tokens + start position → python-chess game tree (PRD §7.5).

Rules, in short:
1. Bold moves form the main line, also when the commentary names other moves for the same
   turn, or the same move, before the bold one is printed (`_put_first`).
2. Commentary after a bold block belongs to the last main-line move before it.
3. A numbered run in commentary is an alternative to the move with the same number and
   colour: searched on the line being discussed, then on earlier lines (nearest first);
   the first legal candidate wins.
4. Parentheses open nested runs anchored against the enclosing run first.
5. A new numbered run that does not continue the current one starts a sibling.
6. Unnumbered SAN inside sentences stays text (move links are resolved later).
7. Text placement: see `_place_leading_text` and `_flush_text`.
8. NAGs after a SAN belong to that move.
9. Every move is checked with python-chess; problems raise `PipelineError`.
"""

from __future__ import annotations

import re
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Literal

import chess
import chess.pgn

from app.notation import descriptive
from app.notation.last_move import LastMove, find_last_move
from app.notation.tokens import Token, is_gap, tokenize
from app.pipeline.errors import PipelineError
from app.text.normalized import NormalizedText

_SENTENCE_END = re.compile(r"[.;:!?](?=\s|$)")
_NAMES = re.compile(r"^\s*([^\d–—-][^–—]*?)\s+[–—-]\s+([^\d].*?)\s*$")
# "Tal-Sveshnikov": names joined by a dash without spaces (each starts with a capital).
_NAMES_TIGHT = re.compile(r"^\s*([A-Z][^\d–—-]*?[a-z.])[–—-]([A-Z][^\d–—-]*?)\s*$")
_PLACE_YEAR = re.compile(r"^\s*(.*?)[,\s]+(\d{4})\s*$")
_LABEL = re.compile(r"^\s*(\d{1,3}[a-z]?)\s*$")
_MEANINGFUL = re.compile(r"[A-Za-z0-9]")


@dataclass
class Line:
    """A path from the root: nodes[0] is the game, nodes[k] is the node after k plies."""

    nodes: list[chess.pgn.GameNode]
    is_main: bool = False

    @property
    def last(self) -> chess.pgn.GameNode:
        return self.nodes[-1]


@dataclass
class Context:
    """One level of commentary: top level, or the inside of a pair of parentheses."""

    discussed: Line  # the line this commentary is about
    run: Line | None = None  # the run being read at this level
    text: list[str] = field(default_factory=list)  # text not yet placed
    first_in_paragraph: bool = True  # no run read yet in this paragraph/parenthesis
    broken: bool = False  # the run hit a move that could not be read: the rest is text


NoteKind = Literal["illegalMove", "unanchoredLine", "noMainLine"]


@dataclass
class ReadingNote:
    """A part of the page that could not be turned into moves (lenient mode).

    The text is kept as a comment on `node`, the last move that was read before it."""

    kind: NoteKind
    node: chess.pgn.GameNode
    message: str
    move: str | None = None
    sentence: str | None = None
    at: int | None = None  # where the unread move is: characters into the page text
    span: tuple[int, int, int, int] | None = None  # the unread move's token span


@dataclass
class Threat:
    """A move the book names a turn too early: "4 Bd3 (threatening 5 Bxe4)", "20 e6 Qxd5
    (otherwise 21 Nc7+)". The side that just moved at `node` plays `move` if the other
    side lets it. Shown as an arrow on `node`, not as a line of the tree."""

    node: chess.pgn.GameNode
    move: chess.Move


@dataclass
class ParseResult:
    game: chess.pgn.Game
    diagram_label: str | None
    notes: list[ReadingNote] = field(default_factory=list)
    threats: list[Threat] = field(default_factory=list)
    # id(node) -> where its move is printed (Token.span), for the moves read from the text
    spans: dict[int, tuple[int, int, int, int]] = field(default_factory=dict)
    # id(node) of the side lines from the diagram printed before the main line's first move
    before_main: set[int] = field(default_factory=set)
    last_move: LastMove | None = None  # played just before the diagram, when the text says


class TreeBuilder:
    def __init__(self, start_fen: str, doc: NormalizedText, strict: bool = True) -> None:
        """`strict` raises on the first move that can't be read. Otherwise the problem is
        noted, the text is kept as a comment, and reading goes on (what users get)."""
        self.strict = strict
        self.notes: list[ReadingNote] = []
        self.threats: list[Threat] = []
        self.spans: dict[int, tuple[int, int, int, int]] = {}
        self.past_main = False  # every bold move of the game has been read
        self.main_broken_at: int | None = None  # depth where the main line stopped
        self.main_over = False  # the game's result was printed after the main line
        self.doc = doc
        self.tokens = tokenize(doc)
        self.board0 = chess.Board(start_fen)
        self.game = chess.pgn.Game()
        self.lines: list[Line] = []  # every line built so far, oldest first
        self.label: str | None = None
        self.first_number = self.board0.fullmove_number
        self.kings_as_bishops = False
        self.before_main: set[int] = set()
        self.last_move: LastMove | None = None
        self.next_main: Token | None = None  # the game's next bold move, while walking
        # id(first move of a line) -> the text that introduced it, kept as a comment on the
        # move before while that line continues the game (see `_put_first`)
        self.lead_ins: dict[int, str] = {}

    # --- move numbers ---------------------------------------------------------------

    def _depth_for(self, number: int, black: bool) -> int:
        """Depth of the node *before* move `number` (white or black)."""
        offset = 1 if self.board0.turn == chess.BLACK else 0
        return (number - self.first_number) * 2 + (1 if black else 0) - offset

    def _label_of(self, depth: int) -> tuple[int, bool]:
        offset = 1 if self.board0.turn == chess.BLACK else 0
        idx = depth + offset
        return self.first_number + idx // 2, idx % 2 == 1

    # --- entry point ----------------------------------------------------------------

    def build(self) -> ParseResult:
        bold_moves = [i for i, t in enumerate(self.tokens) if t.kind == "SAN" and t.bold]
        if not bold_moves:
            error = PipelineError(
                "TEXT_UNREADABLE", "No moves in bold were found in the text of the page."
            )
            if self.strict:
                raise error
            # Keep the page as text on the start position: still worth reading and exploring.
            self.game.setup(self.board0)
            self._read_caption(self.tokens)
            self.notes.append(ReadingNote("noMainLine", self.game, error.message))
            return self._result()
        first = bold_moves[0]
        if first > 0 and self.tokens[first - 1].kind == "NUMBER":
            num = self.tokens[first - 1]
            self.first_number = num.number or 1
            first -= 1
        self.board0.fullmove_number = self.first_number
        self.game.setup(self.board0)
        last = find_last_move(self.board0, self.tokens[:first], self.doc.last_move)
        intro = self.tokens[:first]
        if last is not None:
            self.last_move, at = last
            intro = self._line_after_last_move(intro, at)
        intro_at = self._intro_line_start(intro)
        self._read_caption(intro[:intro_at])
        self._unbold_side_lines(self.tokens[first:])
        self._resolve_main_line(self.tokens[first:])
        main = Line([self.game], is_main=True)
        self.lines.append(main)
        self._walk(self.tokens[first:], main)
        if intro_at < len(intro):
            known = {id(v) for v in self.game.variations}
            self._read_intro_lines(intro[intro_at:])
            self.before_main = {id(v) for v in self.game.variations} - known
            # In the order of the page: the main line, then what was printed before it.
            self.game.variations[1:] = sorted(
                self.game.variations[1:], key=lambda v: id(v) not in self.before_main
            )
        return self._result()

    def _result(self) -> ParseResult:
        return ParseResult(
            self.game,
            self.label,
            self.notes,
            self.threats,
            self.spans,
            self.before_main,
            self.last_move,
        )

    def _line_after_last_move(self, tokens: list[Token], at: int) -> list[Token]:
        """ "After 12.Qe1 Qxh4 13.f4": the reply to the move before the diagram (its SAN is at
        `at`) starts a line from the diagram, so it gets the move number it was printed
        without."""
        i = at + 1
        while i < len(tokens) and (tokens[i].kind == "NAG" or is_gap(tokens, i)):
            i += 1
        if i >= len(tokens) or tokens[i].kind != "SAN":
            return tokens
        if not resolve_lookalikes(self.board0.copy(), [tokens[i].san]):
            return tokens
        number, black = self._label_of(0)
        return [*tokens[:i], Token("NUMBER", "", number=number, black=black), *tokens[i:]]

    # --- lines before the main line -------------------------------------------------

    def _intro_line_start(self, tokens: list[Token]) -> int:
        """Where the commentary before the main line starts, when it plays a line from the
        diagram ("Here 1 Kd4! draws after 1...Bf5 2 Ke5 ... The game went **1 Kd2?**"): the
        paragraph holding a numbered move with the main line's first number and side that
        is legal in the diagram position. `len(tokens)` when there is none: then the whole
        commentary before the main line stays the lesson's intro text."""
        para = 0
        for i in range(len(tokens) - 1):
            t = tokens[i]
            if t.kind == "PARA":
                para = i + 1
            elif (
                t.kind == "NUMBER"
                and tokens[i + 1].kind == "SAN"
                and t.number is not None
                and self._depth_for(t.number, t.black) == 0
                and resolve_lookalikes(self.board0.copy(), [tokens[i + 1].san])
            ):
                return para
        return len(tokens)

    def _read_intro_lines(self, tokens: list[Token]) -> None:
        """Read the commentary before the main line as commentary on the diagram position,
        once the main line is built (so it stays the first line): its numbered runs become
        side lines from the start, and its sentences the lesson intro."""
        start = Line([self.game])
        while tokens and (tokens[-1].kind == "PARA" or not tokens[-1].text.strip()):
            tokens = tokens[:-1]  # the end of the text is handled below, not as a paragraph
        main_first = self.game.variations[0] if self.game.variations else None
        # Text printed after a side line that belongs to no line itself: it leads into the
        # next side line, or into the main line.
        after_lines: list[str] = []
        read_line = False
        past_main, self.past_main = self.past_main, False
        stack = [Context(discussed=start)]
        i = 0
        while i < len(tokens):
            ctx = stack[-1]
            t = tokens[i]
            if t.kind == "PARA":
                if read_line and len(stack) == 1 and ctx.run is None:
                    after_lines.append(_clean("".join(ctx.text)))
                    ctx.text = []
                self._flush_text(ctx)
                ctx.first_in_paragraph = True
                ctx.run = None
                ctx.broken = False
                if len(stack) > 1:
                    self._close_all(stack[1:])
                    del stack[1:]
                i += 1
            elif t.kind == "OPEN" and (end := self._plain_parenthesis(tokens, i)) is not None:
                ctx.text.extend(tok.text for tok in tokens[i : end + 1])
                i = end + 1
            elif t.kind == "OPEN":
                stack.append(Context(discussed=ctx.run or ctx.discussed))
                i += 1
            elif t.kind == "CLOSE":
                if len(stack) > 1:
                    self._flush_text(stack.pop())
                else:
                    ctx.text.append(t.text)
                i += 1
            elif t.kind == "NUMBER" and i + 1 < len(tokens) and tokens[i + 1].kind == "SAN":
                known = len(self.game.variations)
                i = self._read_numbered(tokens, i, ctx)
                read_line = read_line or ctx.run is not None
                if after_lines and len(self.game.variations) > known:
                    self.game.variations[-1].starting_comments[:0] = after_lines
                    after_lines = []
            elif (
                t.kind in ("SAN", "NAG")
                and ctx.run
                and not ctx.broken
                and (self._directly_after_move(tokens, i))
            ):
                if t.kind == "SAN":
                    i = self._continue_run(tokens, i, ctx)
                else:
                    self._add_nag(ctx.run.last, t)
                    i += 1
            else:
                ctx.text.append(t.text)
                i += 1
        # The unfinished sentence at the end leads into the main line ("The game went"):
        # it goes before the main line's first move, not at the end of the side line.
        # So does a sentence that ends in a colon ("But Fischer now played:").
        ctx = stack[-1]
        if len(stack) == 1 and read_line and main_first is not None:
            text = "".join(ctx.text)
            cut = 0  # a paragraph of its own goes there whole
            if ctx.run is not None:
                whole = text.rstrip()
                ends = list(_SENTENCE_END.finditer(whole.removesuffix(":")))
                cut = ends[-1].end() if ends else 0
            if _MEANINGFUL.search(text[cut:]):
                ctx.text = [text[:cut]]
                after_lines.append(_clean(text[cut:]))
            main_first.starting_comments[:0] = [c for c in after_lines if c]
        self._close_all(stack)
        self.past_main = past_main

    def _note(self, kind: NoteKind, node: chess.pgn.GameNode, error: PipelineError) -> None:
        if self.strict:
            raise error
        self.notes.append(
            ReadingNote(
                kind,
                node,
                error.message,
                move=error.detail.get("move"),
                sentence=error.detail.get("sentence"),
                at=error.detail.get("at"),
                span=error.detail.get("span"),
            )
        )

    def _offset(self, token: Token) -> int | None:
        """Characters of page text before `token` (roughly: repaired SAN changes lengths)."""
        offset = 0
        for t in self.tokens:
            if t is token:
                return offset
            offset += len(t.text)
        return None

    # --- misread piece letters ----------------------------------------------------

    def _resolve_main_line(self, tokens: list[Token]) -> None:
        """Repair misread piece letters on the main line, using the whole line (see
        `resolve_lookalikes`). The walk then plays the repaired SAN."""
        moves_at = [
            i
            for i, t in enumerate(tokens)
            if t.kind == "SAN" and t.bold and self._starts_main_move(tokens, i)
        ]
        sans = [tokens[i] for i in moves_at]
        # A reader that prints no king anywhere, and a "bishop" move that only a king can
        # make, writes every king as a bishop. Then a bishop move that a king could also make
        # is more likely a king move: legality alone can't tell them apart.
        printed = [t.san for t in sans]
        moves = resolve_lookalikes(self.board0.copy(), printed)
        board = self.board0.copy()
        for text, move in zip(printed, moves, strict=False):
            if text[0] == "B" and board.piece_type_at(move.from_square) == chess.KING:
                self.kings_as_bishops = not any(
                    t.kind == "SAN" and t.san[0] == "K" for t in self.tokens
                )
                break
            board.push(move)
        self._rewrite(self.board0.copy(), sans)

    def _rewrite(self, board: chess.Board, sans: list[Token]) -> list[chess.Move]:
        moves = resolve_lookalikes(board, [t.san for t in sans], self.kings_as_bishops)
        for t, move in zip(sans, moves, strict=False):
            t.text = board.san(move)
            t.move = None
            board.push(move)
        return moves

    # --- caption and intro ----------------------------------------------------------

    def _read_caption(self, tokens: list[Token]) -> None:
        paragraphs: list[str] = [""]
        for t in tokens:
            if t.kind == "PARA":
                paragraphs.append("")
            else:
                paragraphs[-1] += t.text
        intro = []
        caption_done = False
        lines = [q for q in (" ".join(p.split()) for p in paragraphs) if q]
        for n, p in enumerate(lines):
            following = lines[n + 1] if n + 1 < len(lines) else ""
            # A study: its composer's name alone, then where and when it was published
            # ("J. Vančura" / "České Slovo, 1922").
            if (
                not caption_done
                and "White" not in self.game.headers.get("White", "")
                and len(p) < 50
                and not re.search(r"\d|[,;:!?]$", p)
                and not _NAMES.match(p)
                and not _NAMES_TIGHT.match(p)
                and _PLACE_YEAR.match(following)
            ):
                self.game.headers["White"] = p
                continue
            if not caption_done and len(p) < 80 and not p.endswith("."):
                if (m := _LABEL.match(p)) and not self.label:
                    self.label = m.group(1)
                    continue
                names = _NAMES.match(p) or _NAMES_TIGHT.match(p)
                if names and "White" not in self.game.headers.get("White", ""):
                    self.game.headers["White"], self.game.headers["Black"] = names.groups()
                    continue
                if m := _PLACE_YEAR.match(p):
                    if m.group(1):
                        self.game.headers["Event"] = m.group(1)
                    self.game.headers["Date"] = f"{m.group(2)}.??.??"
                    continue
            caption_done = True
            intro.append(p)
        if intro:
            self.game.comments = ["\n\n".join(intro)]

    # --- main walk ------------------------------------------------------------------

    def _walk(self, tokens: list[Token], main: Line) -> None:
        stack: list[Context] = []  # commentary contexts; empty while reading bold moves
        last_bold = max((k for k, t in enumerate(tokens) if t.bold and t.kind == "SAN"), default=-1)
        i = 0
        while i < len(tokens):
            t = tokens[i]
            self.past_main = i > last_bold
            if self.next_main is None:
                self.next_main = self._next_main_move(tokens, i)
            if t.kind == "RESULT":
                self.game.headers["Result"] = t.text.strip()
                if t.bold or not stack:
                    # The game is over: moves printed after it ("although now 9 Kxf4
                    # wins") are commentary, not more of the game.
                    self.main_over = True
                i += 1
                continue
            if t.bold and t.kind in ("SAN", "NUMBER") and self._starts_main_move(tokens, i):
                if stack:
                    self._close_all(stack)
                    stack = []
                self.next_main = None
                try:
                    i = self._read_main_move(tokens, i, main)
                except PipelineError as e:
                    self._note("illegalMove", main.last, e)
                    # The rest of the game can't be played from here: read it as commentary
                    # on the last move that was read, so no text is lost.
                    self.main_broken_at = len(main.nodes) - 1
                    for tok in tokens[i:]:
                        tok.bold = False
                continue
            if not stack:
                if t.kind == "NAG":
                    self._add_nag(main.last, t)
                    i += 1
                    continue
                if t.kind == "PARA":
                    i += 1
                    continue
                stack = [Context(discussed=main)]
            ctx = stack[-1]
            if t.kind == "PARA":
                self._flush_text(ctx)
                ctx.first_in_paragraph = True
                ctx.run = None
                ctx.broken = False
                if len(stack) > 1:  # unclosed parenthesis: close it at the paragraph end
                    self._close_all(stack[1:])
                    del stack[1:]
                i += 1
            elif t.kind == "OPEN" and (end := self._plain_parenthesis(tokens, i)) is not None:
                # "(see Section 86)": no moves inside, so it is just part of the sentence.
                ctx.text.extend(tok.text for tok in tokens[i : end + 1])
                i = end + 1
            elif t.kind == "OPEN":
                enclosing = ctx.run or ctx.discussed
                stack.append(Context(discussed=enclosing))
                i += 1
            elif t.kind == "CLOSE":
                if len(stack) > 1:
                    self._flush_text(stack.pop())
                else:
                    ctx.text.append(t.text)
                i += 1
            elif t.kind == "NUMBER":
                i = self._read_numbered(tokens, i, ctx)
            elif (
                t.kind == "SAN"
                and ctx.run
                and not ctx.broken
                and self._directly_after_move(tokens, i)
            ):
                i = self._continue_run(tokens, i, ctx)
            elif (
                t.kind == "NAG"
                and ctx.run
                and not ctx.broken
                and self._directly_after_move(tokens, i)
            ):
                self._add_nag(ctx.run.last, t)
                i += 1
            else:
                ctx.text.append(t.text)
                i += 1
        self.next_main = None
        if stack:
            self._close_all(stack)

    def _next_main_move(self, tokens: list[Token], i: int) -> Token | None:
        """The first move of the game printed from `i` on."""
        for j in range(i, len(tokens)):
            if tokens[j].bold and tokens[j].kind == "SAN" and self._starts_main_move(tokens, j):
                return tokens[j]
        return None

    def _unbold_side_lines(self, tokens: list[Token]) -> None:
        """Bold moves whose number doesn't continue the game are a side line that a reader
        printed bold ("The correct line was **1 Kd4!** ..." after **1 Ke4?**): plain text,
        so the tree builder reads them as an alternative. The rest of that bold run goes
        with them."""
        plies = 0  # main-line moves so far
        i = 0
        while i < len(tokens):
            t = tokens[i]
            if t.bold and t.kind == "NUMBER" and self._starts_main_move(tokens, i):
                assert t.number is not None
                if self._depth_for(t.number, t.black) != plies and plies > 0:
                    while i < len(tokens) and tokens[i].bold and tokens[i].kind != "PARA":
                        tokens[i].bold = False
                        i += 1
                    continue
            if t.bold and t.kind == "SAN" and self._starts_main_move(tokens, i):
                plies += 1
            i += 1

    def _starts_main_move(self, tokens: list[Token], i: int) -> bool:
        t = tokens[i]
        if t.kind == "SAN":
            return not (i > 0 and tokens[i - 1].kind == "REF")
        return i + 1 < len(tokens) and tokens[i + 1].kind == "SAN"

    @staticmethod
    def _plain_parenthesis(tokens: list[Token], i: int) -> int | None:
        """Index of the closing bracket when the bracket at `i` holds text only."""
        for j in range(i + 1, len(tokens)):
            kind = tokens[j].kind
            if kind == "CLOSE":
                return j
            if kind != "TEXT":
                return None
        return None

    @staticmethod
    def _directly_after_move(tokens: list[Token], i: int) -> bool:
        j = i - 1
        while j >= 0 and (tokens[j].kind == "NAG" or is_gap(tokens, j)):
            j -= 1
        return j >= 0 and tokens[j].kind == "SAN"

    def _close_all(self, stack: list[Context]) -> None:
        for ctx in reversed(stack):
            self._flush_text(ctx)

    # --- main line ------------------------------------------------------------------

    def _read_main_move(self, tokens: list[Token], i: int, main: Line) -> int:
        if tokens[i].kind == "NUMBER":
            i += 1
        san = tokens[i]
        node = self._play(main, san, sentence=self._sentence(tokens, i))
        self._put_first(main.last, node, san)
        node_line_append(main, node)
        i += 1
        while i < len(tokens) and tokens[i].kind == "NAG":
            self._add_nag(node, tokens[i])
            i += 1
        return i

    def _put_first(self, parent: chess.pgn.GameNode, node: chess.pgn.GameNode, san: Token) -> None:
        """Make the game's move `node` the first line from `parent`.

        The commentary can name moves for this turn before the game's own move is printed
        ("the active 6 Qh5 ... **6 Qf3**", "8 Bg5 was coming. **8 Nc3**"), and even the
        same move. Those lines were added first, but they are side lines: the bold move is the
        game's, and it is printed where it is bold."""
        self._printed_at(node, san)
        first = parent.variations[0]
        if first is node:
            return
        assert isinstance(node, chess.pgn.ChildNode)
        parent.promote_to_main(node)
        # The text that introduced the line that stood first goes with that line again.
        lead = self.lead_ins.pop(id(first), None)
        if lead is not None and lead in parent.comments:
            parent.comments.remove(lead)
            first.starting_comments.insert(0, lead)
        # Text before a main-line move is a comment on the move before, as PGN writes it.
        for text in node.starting_comments:
            _comment(parent, text)
        node.starting_comments = []

    # --- commentary runs ------------------------------------------------------------

    def _names_next_move(
        self, tokens: list[Token], i: int, depth: int, anchor: tuple[Line, chess.Move]
    ) -> bool:
        """Whether the numbered move at `i` only names the game's next move before it is
        printed ("6 Nd2 is calm, and 6 Qf3 is the sharpest. **6 Qf3**"): the
        same move, with no line played on from it in that paragraph."""
        line, move = anchor
        main = self.lines[0]
        if self.next_main is None or line.last is not main.last:
            return False
        if _parse(main.last.board(), self.next_main.san) != move:
            return False
        if len(self._run_tokens(tokens, i + 1, depth)) > 1:
            return False
        for j in range(i + 2, len(tokens)):
            t = tokens[j]
            if t.kind == "PARA" or t.bold:
                break
            if t.kind == "NUMBER" and t.number is not None:
                deeper = self._depth_for(t.number, t.black) > depth
                if deeper and self._starts_main_move(tokens, j):
                    return False
        return True

    def _read_numbered(self, tokens: list[Token], i: int, ctx: Context) -> int:
        num = tokens[i]
        san = tokens[i + 1]
        assert num.number is not None
        depth = self._depth_for(num.number, num.black)
        if depth < 0:
            # Played before the diagram ("who had just played 12.Qe1"): not a move of this
            # tree, and not a reading problem.
            ctx.text.extend([num.text, san.text])
            return i + 2
        # Continuation of the run being read ("4...Be2? is too slow: 5 h6 ...").
        if ctx.run and not ctx.broken and depth == len(ctx.run.nodes) - 1:
            self._place_between(ctx)
            self._rewrite(ctx.run.last.board(), self._run_tokens(tokens, i + 1, depth))
            return self._continue_run(tokens, i + 1, ctx)
        # Moves after a point that could not be read (on the main line, or on the run
        # this paragraph broke off) follow from it: kept as text, without another note.
        after_break = (self.main_broken_at is not None and depth >= self.main_broken_at) or (
            ctx.broken and ctx.run is not None and depth >= len(ctx.run.nodes) - 1
        )
        # Moves the book names without playing them: one move further on, skipping the
        # reply ("due to 2 Bd1 and 3 Bxg4"), or after the game's result ("although now
        # 9 Kxf4 wins"). Text, and not a reading problem.
        after_game = self.main_over and depth >= len(self.lines[0].nodes) - 1
        anchor = None
        if after_game and not after_break and depth == len(self.lines[0].nodes) - 1:
            # A sample continuation of the game after its result ("0-1, in view of 4...f3
            # 5 Ke3 f2 ..."): playable from the game's last move when the run is legal there.
            sans = self._run_tokens(tokens, i + 1, depth)
            last = self.lines[0].last
            if len(
                resolve_lookalikes(last.board(), [t.san for t in sans], self.kings_as_bishops)
            ) == len(sans):
                anchor = (Line(self.lines[0].nodes), self._rewrite(last.board(), sans)[0])
        elif not (after_break or after_game):
            anchor = self._anchor(ctx, depth, self._run_tokens(tokens, i + 1, depth))
        skipped_reply = anchor is None and ctx.run is not None and depth == len(ctx.run.nodes)
        if anchor is None and not after_break and not after_game:
            threat = self._threat(ctx, depth, san)
            if threat is not None:
                self.threats.append(threat)
                ctx.text.extend([num.text, san.text])
                ctx.broken = True
                i += 2
                while i < len(tokens) and tokens[i].kind == "NAG":
                    ctx.text.append(tokens[i].text)
                    i += 1
                return i
        if anchor is None:
            error = PipelineError(
                "VARIATION_UNANCHORED",
                f"Could not tell which move {num.text.strip()} {san.text} is an alternative to.",
                move=f"{num.text.strip()} {san.text}",
                sentence=self._sentence(tokens, i),
                at=self._offset(num),
                span=san.span,
            )
            if not (after_break or skipped_reply or after_game):
                self._note("unanchoredLine", (ctx.run or ctx.discussed).last, error)
            ctx.text.extend([num.text, san.text])
            ctx.broken = True
            return i + 2
        if self._names_next_move(tokens, i, depth, anchor):
            # Part of the sentence: the game's own move follows, in bold.
            dots = "..." if num.black else "."
            ctx.text.append(f"{num.number}{dots}{san.text}")
            i += 2
            while i < len(tokens) and tokens[i].kind == "NAG":
                ctx.text.append(tokens[i].text)
                i += 1
            return i
        parent_line, move = anchor
        pre = self._place_leading_text(ctx)
        node = parent_line.last.variation(move) if parent_line.last.has_variation(move) else None
        if node is None:
            node = parent_line.last.add_variation(move)
            self._printed_at(node, san)
        if pre and node is parent_line.last.variations[0]:
            # A move that continues a line (the game, after its result): the text before it
            # is a comment on the move before, as PGN writes it.
            _comment(parent_line.last, pre)
            self.lead_ins[id(node)] = _clean(pre)
        elif pre:
            node.starting_comments.append(pre)
        run = Line(parent_line.nodes + [node])
        self.lines.append(run)
        ctx.run = run
        ctx.broken = False
        ctx.first_in_paragraph = False
        i += 2
        while i < len(tokens) and tokens[i].kind == "NAG":
            self._add_nag(node, tokens[i])
            i += 1
        return i

    def _threat(self, ctx: Context, depth: int, san: Token) -> Threat | None:
        """The move as a threat: played from the position one move earlier, by the side that
        has just moved there, as if the other side passed (the move number skips a reply)."""
        if depth < 1:
            return None
        first = [ctx.run] if ctx.run is not None else []
        candidates = (
            first
            + [ctx.discussed]
            + [ln for ln in reversed(self.lines) if ln is not ctx.discussed and ln not in first]
        )
        for line in candidates:
            if depth - 1 >= len(line.nodes):
                continue
            node = line.nodes[depth - 1]
            board = node.board()
            if board.is_check():
                continue  # the other side can't pass while in check
            board.push(chess.Move.null())
            moves = resolve_lookalikes(board, [san.san], self.kings_as_bishops)
            if moves:
                san.text = board.san(moves[0])
                san.move = None
                return Threat(node, moves[0])
        return None

    def _continue_run(self, tokens: list[Token], i: int, ctx: Context) -> int:
        assert ctx.run is not None
        if (
            i > 0
            and tokens[i - 1].text.strip() == ","
            and not resolve_lookalikes(ctx.run.last.board(), [tokens[i].san])
        ):
            # "1.e4, Nb5": the comma was a comma in a sentence, not one between moves.
            ctx.text.append(tokens[i].text)
            ctx.broken = True
            return i + 1
        try:
            node = self._play(ctx.run, tokens[i], sentence=self._sentence(tokens, i))
        except PipelineError as e:
            self._note("illegalMove", ctx.run.last, e)
            ctx.text.append(tokens[i].text)
            ctx.broken = True
            return i + 1
        node_line_append(ctx.run, node)
        i += 1
        while i < len(tokens) and tokens[i].kind == "NAG":
            self._add_nag(node, tokens[i])
            i += 1
        return i

    def _run_tokens(self, tokens: list[Token], i: int, depth: int) -> list[Token]:
        """The SANs of the run starting at `i`, as far as the walk will read them in one go:
        moves right after moves, and move numbers that continue the run."""
        run = [tokens[i]]
        depth += 1
        j = i + 1
        while j < len(tokens):
            t = tokens[j]
            if t.bold or t.kind not in ("NAG", "SAN", "NUMBER", "TEXT"):
                break
            if t.kind == "TEXT" and not is_gap(tokens, j):
                break
            if t.kind == "NUMBER":
                assert t.number is not None
                if self._depth_for(t.number, t.black) != depth:
                    break
            if t.kind == "SAN":
                run.append(t)
                depth += 1
            j += 1
        return run

    def _anchor(self, ctx: Context, depth: int, run: list[Token]) -> tuple[Line, chess.Move] | None:
        if depth < 0:
            return None
        san = run[0]
        # "If instead 1...g3": an alternative to a move of the run just read in this
        # paragraph comes before the line the paragraph discusses.
        first = [ctx.run] if ctx.run is not None and depth < len(ctx.run.nodes) else []
        candidates = (
            first
            + [ctx.discussed]
            + [ln for ln in reversed(self.lines) if ln is not ctx.discussed and ln not in first]
        )
        lines = [ln for ln in candidates if depth < len(ln.nodes)]
        # The whole run must be legal; misread piece letters are repaired along the run.
        resolved = [
            resolve_lookalikes(ln.nodes[depth].board(), [t.san for t in run], self.kings_as_bishops)
            for ln in lines
        ]
        fits = [k for k, moves in enumerate(resolved) if len(moves) == len(run)]
        exact = [k for k in fits if _parse(lines[k].nodes[depth].board(), san.san)]
        if fits:
            k = (exact or fits)[0]
            moves = self._rewrite(lines[k].nodes[depth].board(), run)
            return Line(lines[k].nodes[: depth + 1]), moves[0]
        for line in lines:
            move = _parse(line.nodes[depth].board(), san.san)
            if move is None:
                continue
            return Line(line.nodes[: depth + 1]), move
        # Only when the move as printed fits nowhere: a misread piece letter.
        for line in lines:
            repaired = _misread_piece(line.nodes[depth].board(), san.san)
            if repaired is not None:
                return Line(line.nodes[: depth + 1]), repaired
        return None

    def _play(self, line: Line, san: Token, sentence: str) -> chess.pgn.GameNode:
        parent = line.last
        board = parent.board()
        try:
            move = _parse_strict(board, san.san)
        except chess.AmbiguousMoveError as e:
            raise self._illegal(line, san, sentence, "is ambiguous") from e
        except ValueError as e:
            repaired = _misread_piece(board, san.san)
            if repaired is None:
                raise self._illegal(line, san, sentence, "is not legal") from e
            move = repaired
        if parent.has_variation(move):
            return parent.variation(move)
        node = parent.add_variation(move)
        self._printed_at(node, san)
        return node

    def _printed_at(self, node: chess.pgn.GameNode, san: Token) -> None:
        if san.span is not None:
            self.spans[id(node)] = san.span

    def _illegal(self, line: Line, san: Token, sentence: str, why: str) -> PipelineError:
        number, black = self._label_of(len(line.nodes) - 1)
        label = f"{number}{'...' if black else '.'}{san.text}"
        return PipelineError(
            "ILLEGAL_MOVE",
            f"The move {label} {why} in this position.",
            move=label,
            line=line_san(line),
            sentence=sentence,
            at=self._offset(san),
            span=san.span,
        )

    # --- text placement -------------------------------------------------------------

    def _place_leading_text(self, ctx: Context) -> str:
        """Text before a new run.

        After an earlier run in the same paragraph it ends that run ("... 4 g4 and"), up to
        its last full stop: a new sentence introduces the new run ("and 3 Bxg4. If instead
        1...g3"). Otherwise, complete sentences are a comment on the discussed move and the
        unfinished one introduces the run ("Black must hurry. The idea was 2 Kg6!").
        """
        text = "".join(ctx.text)
        ctx.text = []
        ends = list(_SENTENCE_END.finditer(text))
        if ctx.run is not None and not ctx.first_in_paragraph:
            cut = ends[-1].end() if ends else len(text)
            if not _MEANINGFUL.search(text[cut:]):
                cut = len(text)
            _comment(ctx.run.last, text[:cut])
            return _clean(text[cut:])
        if not ends:
            return _clean(text)
        cut = ends[-1].end()
        _comment(ctx.discussed.last if ctx.run is None else ctx.run.last, text[:cut])
        return _clean(text[cut:])

    def _place_between(self, ctx: Context) -> None:
        assert ctx.run is not None
        _comment(ctx.run.last, "".join(ctx.text))
        ctx.text = []

    def _flush_text(self, ctx: Context) -> None:
        target = ctx.run.last if ctx.run else ctx.discussed.last
        if ctx.run is None and self.past_main and self.lines and ctx.discussed is self.lines[0]:
            # Text after the game, when commentary went on past its last bold move ("and
            # now White had a win by 19 Bxd7+ ..."): it follows that line, so it ends it.
            target = target.end()
        _comment(target, "".join(ctx.text))
        ctx.text = []

    def _add_nag(self, node: chess.pgn.GameNode, t: Token) -> None:
        if t.nag is not None and node.parent is not None:
            node.nags.add(t.nag)

    def _sentence(self, tokens: list[Token], i: int) -> str:
        lo = i
        while lo > 0 and tokens[lo - 1].kind != "PARA":
            lo -= 1
        hi = i
        while hi < len(tokens) and tokens[hi].kind != "PARA":
            hi += 1
        return " ".join("".join(t.text for t in tokens[lo:hi]).split())[:300]


def node_line_append(line: Line, node: chess.pgn.GameNode) -> None:
    line.nodes.append(node)


def line_san(line: Line) -> str:
    game_nodes = line.nodes[1:]
    if not game_nodes:
        return ""
    board = line.nodes[0].board()
    return board.variation_san([n.move for n in game_nodes if isinstance(n, chess.pgn.ChildNode)])


# Figurines that text readers confuse: the king and bishop icons look alike at small sizes
# (LightOnOCR reads every king as a bishop on some books), and so do the king and queen.
# LlamaParse has read a black king as a rook. A lookalike is only tried when the move as
# printed is illegal or the moves after it are. X is a piece the reader could not tell at
# all (`normalized.UNKNOWN_PIECE`).
_LOOKALIKES = {"B": "K", "K": "BQR", "Q": "K", "R": "K", "X": "KQRBN"}
# Off while `figurines.resolve_icons` tries piece letters: a wrong letter must then make the
# move illegal instead of being repaired.
LOOKALIKES_ON: ContextVar[bool] = ContextVar("lookalikes_on", default=True)
_RESOLVE_BUDGET = 50_000  # positions tried by `resolve_lookalikes` before it gives up


def _readings(san: str) -> list[str]:
    """The SAN as printed first, then each lookalike reading of its piece letters."""
    if descriptive.is_descriptive(san):
        return [san]  # its readings are the moves it can mean (`_candidates`)
    if san[0] in "KQRBN" and not LOOKALIKES_ON.get():
        return [san]
    if san[0] in "KQRBNX":
        heads, body = [san[0], *_LOOKALIKES.get(san[0], "")], san[1:]
        # A pawn move with a piece icon the reader made up ("10 Kd6" for "10 d6"); tried last.
        if re.fullmatch(r"[a-h][1-8][+#]?", body):
            heads.append("")
    else:
        heads, body = [""], san
        # A piece move whose icon the reader dropped ("2 d4" for "2 ♔d4": Google's OCR has
        # no figurines). Tried after the pawn move.
        if re.fullmatch(r"[a-h][1-8][+#]?", san):
            heads += list("KQRBN")
        # A pawn reaching the last rank with its new piece lost ("d8" for "d8♕").
        if re.fullmatch(r"[a-h](?:x[a-h])?[18][+#]?", san):
            square_end = 3 if "x" in san else 2
            body = san[:square_end] + "=X" + san[square_end:]
    out: list[str] = []
    for head in heads:
        reading = head + body
        if "=X" in reading:
            out += [reading.replace("=X", "=" + p) for p in "QRBN"]
        else:
            out.append(reading)
    return [r for r in out if not r.startswith("X")]


def _parse(board: chess.Board, san: str) -> chess.Move | None:
    """The move `san` names; for a descriptive move, the likeliest of those it can mean."""
    try:
        return _parse_strict(board, san)
    except ValueError:
        return None


def _parse_strict(board: chess.Board, san: str) -> chess.Move:
    """`board.parse_san`, also for a descriptive move (the likeliest reading: the moves after
    it settle the rest, see `resolve_lookalikes`)."""
    if descriptive.is_descriptive(san):
        found = descriptive.moves(board, san)
        if not found:
            raise chess.IllegalMoveError(f"illegal move: {san!r} in {board.fen()}")
        return found[0]
    return board.parse_san(san)


def _keep_checks(board: chess.Board, san: str, moves: list[chess.Move]) -> list[chess.Move]:
    """Readings of a move printed with "+" that give check, if any does."""
    if not san.endswith(("+", "#")):
        return moves
    checks = [m for m in moves if board.gives_check(m)]
    return checks or moves


def _centre_distance(square: chess.Square) -> float:
    return abs(chess.square_file(square) - 3.5) + abs(chess.square_rank(square) - 3.5)


def _candidates(
    board: chess.Board, san: str, kings_as_bishops: bool
) -> tuple[chess.Move | None, list[chess.Move]]:
    """The move as printed (if legal) and the legal lookalike readings, in the order to try."""
    if descriptive.is_descriptive(san):
        # Every move it can mean, the likeliest first; the search tries them in that order.
        found = descriptive.moves(board, san)
        return (found[0], found[1:]) if found else (None, [])
    readings = _readings(san)
    printed = _parse(board, readings[0]) if readings and readings[0] == san else None
    others: list[chess.Move] = []
    for r in readings:
        move = _parse(board, r)
        if move is not None and move != printed and move not in others:
            others.append(move)
    others = _keep_checks(board, san, others)
    king = [m for m in others if board.piece_type_at(m.from_square) == chess.KING]
    centralizing = bool(king) and _centre_distance(king[0].to_square) < _centre_distance(
        king[0].from_square
    )
    if printed is not None and kings_as_bishops and san[0] == "B" and centralizing:
        # Both a bishop and the king can go there. Endgame kings head for the centre, so a
        # king move towards it is tried first; otherwise the bishop.
        return king[0], [printed]
    if others and ("X" in san or san[0] in "abcdefgh"):
        # No letter to go by: the same rule, then the other pieces, then the king. A
        # promotion to an unknown or lost piece is a queen unless the moves after say otherwise.
        rest = [m for m in others if m not in king]
        order = king + rest if centralizing else rest + king
        if printed is not None:  # a legal pawn move as printed comes first
            return printed, order
        return order[0], order[1:]
    return printed, others


def resolve_lookalikes(
    board: chess.Board, sans: list[str], kings_as_bishops: bool = False
) -> list[chess.Move]:
    """The moves meant by a sequence of SANs whose piece letters may be misread.

    One move can't tell a king from a bishop when both can go there ("Bb3" with a bishop on
    c2 and the king on c4), but the moves after it usually can. A depth-first search over the
    readings of each move, the printed one first, returns the longest sequence that is legal.
    Where a misread is never contradicted, the printed letter wins (but see `_candidates` for
    a reader known to write kings as bishops). A move that is illegal as printed and has two
    readings that both lead to a legal sequence is not guessed: the sequence stops there.
    """
    best: list[chess.Move] = []
    budget = _RESOLVE_BUDGET
    path: list[chess.Move] = []

    def play(move: chess.Move, i: int) -> bool:
        board.push(move)
        path.append(move)
        done = search(i + 1)
        path.pop()
        board.pop()
        return done

    def search(i: int) -> bool:
        """True when the search is over: the sequence was read to the end, or it can't be."""
        nonlocal best, budget
        if len(path) > len(best):
            best = list(path)
        if i == len(sans):
            return True
        budget -= 1
        if budget < 0:
            return True  # give up: keep the longest sequence found so far
        first, others = _candidates(board, sans[i], kings_as_bishops)
        if first is not None:
            if play(first, i):
                return True
            return any(play(m, i) for m in others)
        before = list(best)
        complete = 0
        for move in others:
            if play(move, i):
                complete += 1
                if len(best) < len(sans):
                    return True  # out of budget
        if complete > 1:
            best = before if len(before) > len(path) else list(path)
            return True
        return complete == 1

    search(0)
    return best


def _misread_piece(board: chess.Board, san: str) -> chess.Move | None:
    """The move meant by a SAN whose piece letter was misread, when only one reading is legal.

    "Be7" with no bishop able to reach e7 but a king that can is read as "Ke7". If no
    lookalike, or more than one, gives a legal move, the move stays illegal.
    """
    found = {m for r in _readings(san) if r != san and (m := _parse(board, r))}
    found = set(_keep_checks(board, san, list(found)))
    return found.pop() if len(found) == 1 else None


def _clean(text: str) -> str:
    # A comment never starts with the punctuation that joined it to the move before
    # ("6...Rd7+; for example," -> "for example,").
    return " ".join(text.split()).lstrip(",;: ")


def _comment(node: chess.pgn.GameNode, text: str) -> None:
    text = _clean(text)
    if not _MEANINGFUL.search(text):
        return
    if node.parent is None:
        # Commentary before any move of a line: the lesson intro.
        node.comments.append(text)
    else:
        node.comments.append(text)


def parse_notation(start_fen: str, doc: NormalizedText, strict: bool = True) -> ParseResult:
    return TreeBuilder(start_fen, doc, strict).build()
