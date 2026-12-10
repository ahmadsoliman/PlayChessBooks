# SPDX-License-Identifier: GPL-3.0-or-later
"""Notation parser: tokens + start position → python-chess game tree (PRD §7.5).

Rules, in short:
1. Bold moves form the main line.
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
from dataclasses import dataclass, field

import chess
import chess.pgn

from app.notation.tokens import Token, tokenize
from app.pipeline.errors import PipelineError
from app.text.normalized import NormalizedText

_SENTENCE_END = re.compile(r"[.;:!?](?=\s|$)")
_NAMES = re.compile(r"^\s*([^\d–—-][^–—]*?)\s+[–—-]\s+([^\d].*?)\s*$")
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


@dataclass
class ParseResult:
    game: chess.pgn.Game
    diagram_label: str | None


class TreeBuilder:
    def __init__(self, start_fen: str, doc: NormalizedText) -> None:
        self.doc = doc
        self.tokens = tokenize(doc)
        self.board0 = chess.Board(start_fen)
        self.game = chess.pgn.Game()
        self.lines: list[Line] = []  # every line built so far, oldest first
        self.label: str | None = None
        self.first_number = self.board0.fullmove_number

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
            raise PipelineError(
                "TEXT_UNREADABLE", "No moves in bold were found in the text of the page."
            )
        first = bold_moves[0]
        if first > 0 and self.tokens[first - 1].kind == "NUMBER":
            num = self.tokens[first - 1]
            self.first_number = num.number or 1
            first -= 1
        self.board0.fullmove_number = self.first_number
        self.game.setup(self.board0)
        self._read_caption(self.tokens[:first])
        main = Line([self.game], is_main=True)
        self.lines.append(main)
        self._walk(self.tokens[first:], main)
        return ParseResult(self.game, self.label)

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
        for p in (" ".join(p.split()) for p in paragraphs):
            if not p:
                continue
            if not caption_done and len(p) < 80 and not p.endswith("."):
                if (m := _LABEL.match(p)) and not self.label:
                    self.label = m.group(1)
                    continue
                if (m := _NAMES.match(p)) and "White" not in self.game.headers.get("White", ""):
                    self.game.headers["White"], self.game.headers["Black"] = m.group(1), m.group(2)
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
        i = 0
        while i < len(tokens):
            t = tokens[i]
            if t.kind == "RESULT":
                self.game.headers["Result"] = t.text.strip()
                i += 1
                continue
            if t.bold and t.kind in ("SAN", "NUMBER") and self._starts_main_move(tokens, i):
                if stack:
                    self._close_all(stack)
                    stack = []
                i = self._read_main_move(tokens, i, main)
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
            elif t.kind == "SAN" and ctx.run and self._directly_after_move(tokens, i):
                i = self._continue_run(tokens, i, ctx)
            elif t.kind == "NAG" and ctx.run and self._directly_after_move(tokens, i):
                self._add_nag(ctx.run.last, t)
                i += 1
            else:
                ctx.text.append(t.text)
                i += 1
        if stack:
            self._close_all(stack)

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
        while j >= 0 and (
            tokens[j].kind == "NAG" or (tokens[j].kind == "TEXT" and not tokens[j].text.strip())
        ):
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
        node_line_append(main, node)
        i += 1
        while i < len(tokens) and tokens[i].kind == "NAG":
            self._add_nag(node, tokens[i])
            i += 1
        return i

    # --- commentary runs ------------------------------------------------------------

    def _read_numbered(self, tokens: list[Token], i: int, ctx: Context) -> int:
        num = tokens[i]
        san = tokens[i + 1]
        assert num.number is not None
        depth = self._depth_for(num.number, num.black)
        # Continuation of the run being read ("4...Be2? is too slow: 5 h6 ...").
        if ctx.run and depth == len(ctx.run.nodes) - 1:
            self._place_between(ctx)
            return self._continue_run(tokens, i + 1, ctx)
        anchor = self._anchor(ctx, depth, san)
        if anchor is None:
            raise PipelineError(
                "VARIATION_UNANCHORED",
                f"Could not tell which move {num.text.strip()} {san.text} is an alternative to.",
                move=f"{num.text.strip()} {san.text}",
                sentence=self._sentence(tokens, i),
            )
        parent_line, move = anchor
        pre = self._place_leading_text(ctx)
        node = parent_line.last.variation(move) if parent_line.last.has_variation(move) else None
        if node is None:
            node = parent_line.last.add_variation(move)
        if pre:
            node.starting_comments.append(pre)
        run = Line(parent_line.nodes + [node])
        self.lines.append(run)
        ctx.run = run
        ctx.first_in_paragraph = False
        i += 2
        while i < len(tokens) and tokens[i].kind == "NAG":
            self._add_nag(node, tokens[i])
            i += 1
        return i

    def _continue_run(self, tokens: list[Token], i: int, ctx: Context) -> int:
        assert ctx.run is not None
        node = self._play(ctx.run, tokens[i], sentence=self._sentence(tokens, i))
        node_line_append(ctx.run, node)
        i += 1
        while i < len(tokens) and tokens[i].kind == "NAG":
            self._add_nag(node, tokens[i])
            i += 1
        return i

    def _anchor(self, ctx: Context, depth: int, san: Token) -> tuple[Line, chess.Move] | None:
        if depth < 0:
            return None
        candidates = [ctx.discussed] + [
            ln for ln in reversed(self.lines) if ln is not ctx.discussed
        ]
        lines = [ln for ln in candidates if depth < len(ln.nodes)]
        for line in lines:
            try:
                move = line.nodes[depth].board().parse_san(san.text)
            except ValueError:
                continue
            return Line(line.nodes[: depth + 1]), move
        # Only when the move as printed fits nowhere: a misread piece letter.
        for line in lines:
            repaired = _misread_piece(line.nodes[depth].board(), san.text)
            if repaired is not None:
                return Line(line.nodes[: depth + 1]), repaired
        return None

    def _play(self, line: Line, san: Token, sentence: str) -> chess.pgn.GameNode:
        parent = line.last
        board = parent.board()
        try:
            move = board.parse_san(san.text)
        except chess.AmbiguousMoveError as e:
            raise self._illegal(line, san, sentence, "is ambiguous") from e
        except ValueError as e:
            repaired = _misread_piece(board, san.text)
            if repaired is None:
                raise self._illegal(line, san, sentence, "is not legal") from e
            move = repaired
        if parent.has_variation(move):
            return parent.variation(move)
        return parent.add_variation(move)

    def _illegal(self, line: Line, san: Token, sentence: str, why: str) -> PipelineError:
        number, black = self._label_of(len(line.nodes) - 1)
        label = f"{number}{'...' if black else '.'}{san.text}"
        return PipelineError(
            "ILLEGAL_MOVE",
            f"The move {label} {why} in this position.",
            move=label,
            line=line_san(line),
            sentence=sentence,
        )

    # --- text placement -------------------------------------------------------------

    def _place_leading_text(self, ctx: Context) -> str:
        """Text before a new run.

        After an earlier run in the same paragraph it ends that run ("... 4 g4 and").
        Otherwise, complete sentences are a comment on the discussed move and the
        unfinished one introduces the run ("Black must hurry. The idea was 2 Kg6!").
        """
        text = "".join(ctx.text)
        ctx.text = []
        if ctx.run is not None and not ctx.first_in_paragraph:
            _comment(ctx.run.last, text)
            return ""
        ends = list(_SENTENCE_END.finditer(text))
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
_LOOKALIKES = {"B": "K", "K": "BQ", "Q": "K"}


def _misread_piece(board: chess.Board, san: str) -> chess.Move | None:
    """The move meant by a SAN whose piece letter was misread, when only one reading is legal.

    "Be7" with no bishop able to reach e7 but a king that can is read as "Ke7". If no
    lookalike, or more than one, gives a legal move, the move stays illegal.
    """
    if not san or san[0] not in _LOOKALIKES:
        return None
    found = []
    for piece in _LOOKALIKES[san[0]]:
        try:
            found.append(board.parse_san(piece + san[1:]))
        except ValueError:
            continue
    return found[0] if len(found) == 1 else None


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


def parse_notation(start_fen: str, doc: NormalizedText) -> ParseResult:
    return TreeBuilder(start_fen, doc).build()
