# SPDX-License-Identifier: GPL-3.0-or-later
"""Check a coach answer against the facts (docs/ai-coach.md, "Grounding").

Every move must be legal from the position it's played in, every "piece on square" must be
there, every eval must be one Stockfish gave, and a secret move (the book's move for a hint,
the best move for a plan) must not appear. Sentences that break a rule are reported, so the
answer can be asked for again, and dropped if it still breaks them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

import chess

from app.coach.facts import Facts
from app.coach.models import CoachRequest, LineMove, LineSegment, Segment, TextSegment

TOKEN = re.compile(r"\{\{\s*([A-Za-z0-9_-]{1,16})\s*:\s*([^{}]*?)\s*\}\}")
_FIGURINES = str.maketrans(
    {
        "♔": "K",
        "♕": "Q",
        "♖": "R",
        "♗": "B",
        "♘": "N",
        "♚": "K",
        "♛": "Q",
        "♜": "R",
        "♝": "B",
        "♞": "N",
        "♙": "",
        "♟": "",
    }
)
_MOVE_NUMBER = re.compile(r"^\d+\.+")
_ANNOTATION = re.compile(r"[!?]+$")
# A piece move or capture written in plain text ("Nf3", "Bxe5", "exd5", "O-O").
PLAIN_MOVE = re.compile(
    r"(?<![\w{])(?:\d+\.{1,3}\s?)?(\.\.\.)?"
    r"((?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=?[QRBN])?)[+#]?|O-O(?:-O)?[+#]?)"
    r"(?![\w}])"
)
PIECE_CLAIM = re.compile(
    r"\b(?:(white|black)(?:'s|’s)?\s+)?(king|queen|rook|bishop|knight|pawn)\s+on\s+([a-h][1-8])\b",
    re.IGNORECASE,
)
EVAL = re.compile(r"(?<![\w.])([+\-−])(\d{1,2}\.\d{1,2})(?![\d])")
EVAL_TOLERANCE = 0.15
SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"“(¡¿À-ÿ])")


@dataclass
class Sentence:
    segments: list[Segment]
    problems: list[str] = field(default_factory=list)


@dataclass
class Checked:
    paragraphs: list[list[Sentence]]

    @property
    def problems(self) -> list[str]:
        return [p for para in self.paragraphs for s in para for p in s.problems]

    def kept(self) -> tuple[list[list[Segment]], int]:
        """The paragraphs without the sentences that break a rule, and how many went."""
        out: list[list[Segment]] = []
        dropped = 0
        for para in self.paragraphs:
            segs: list[Segment] = []
            for s in para:
                if s.problems:
                    dropped += 1
                    continue
                segs.extend(s.segments)
            if segs:
                out.append(_merge(segs))
        return out, dropped


def _merge(segs: list[Segment]) -> list[Segment]:
    out: list[Segment] = []
    for s in segs:
        if isinstance(s, TextSegment) and out and isinstance(out[-1], TextSegment):
            out[-1] = TextSegment(text=out[-1].text + s.text)
        else:
            out.append(s)
    if out and isinstance(out[-1], TextSegment):
        out[-1] = TextSegment(text=out[-1].text.rstrip())
        if not out[-1].text:
            out.pop()
    return out


def _clean_san(word: str) -> str:
    w = word.translate(_FIGURINES).strip(" ,;")
    w = _MOVE_NUMBER.sub("", w).lstrip(".")
    w = _ANNOTATION.sub("", w)
    w = w.replace("0-0-0", "O-O-O").replace("0-0", "O-O")
    return w


def play_line(board: chess.Board, words: list[str]) -> tuple[list[LineMove], str | None]:
    """Play SAN words from `board`; the moves, and a problem if one isn't legal."""
    b = board.copy(stack=False)
    moves: list[LineMove] = []
    for word in words:
        san = _clean_san(word)
        if not san:
            continue
        try:
            mv = b.parse_san(san)
        except ValueError:
            side = "White" if b.turn else "Black"
            return moves, f"{word} is not a legal move for {side} there"
        moves.append(LineMove(san=b.san(mv), uci=mv.uci(), fen_after=""))
        b.push(mv)
        moves[-1] = LineMove(san=moves[-1].san, uci=moves[-1].uci, fen_after=b.fen())
    return moves, None


class Checker:
    def __init__(self, req: CoachRequest, facts: Facts) -> None:
        self.req = req
        self.facts = facts
        self.game = facts.game_moves() if req.kind == "review" else {}
        self.secret = self._secret()
        # Moves the author or the lesson wrote: an answer may quote them in plain text.
        quoted = " ".join([*req.book_text, req.lesson_text or "", " ".join(req.missed)])
        self.quoted = {_clean_san(m.group(2)) for m in PLAIN_MOVE.finditer(quoted)}

    def _secret(self) -> list[tuple[str, chess.Move]]:
        f = self.facts
        k = self.req.kind
        out: list[tuple[str, chess.Move]] = []
        if k == "hint" and f.book_move:
            out.append(f.book_move)
        if k == "plan":
            best = f.positions[f.focus].best_uci()
            if best:
                out.append((f.focus, chess.Move.from_uci(best)))
        if k == "why_not_guess" and f.guess:
            pid, guess = f.guess
            best = f.positions[pid].best_uci()
            if best and best != guess.uci():
                out.append((pid, chess.Move.from_uci(best)))
        return out

    def _source(self, pid: str, moves: list[LineMove]) -> str | None:
        f = self.facts
        ucis = [m.uci for m in moves]
        for line in f.positions[pid].engine:
            if line.uci[: len(ucis)] == ucis:
                return "engine"
        if ucis[0] in self.game.get(pid, set()):
            return "game"
        for ref in (f.move, f.book_move):
            if ref and ref[0] == pid and ref[1].uci() == ucis[0] and self.req.kind != "hint":
                return "book"
        return None

    def _line(self, pid: str, body: str, sentence: Sentence) -> None:
        pos = self.facts.positions.get(pid)
        if pos is None:
            sentence.problems.append(f"{{{{{pid}: ...}}}} names a position that isn't listed")
            return
        words = body.split()
        moves, problem = play_line(pos.board, words)
        if problem:
            sentence.problems.append(f"in {{{{{pid}: {body}}}}}: {problem}")
            return
        if not moves:
            sentence.problems.append(f"{{{{{pid}: }}}} has no moves")
            return
        for spid, smv in self.secret:
            if spid == pid and moves[0].uci == smv.uci():
                sentence.problems.append(
                    f"{{{{{pid}: {body}}}}} gives away the secret move; don't name it"
                )
        sentence.segments.append(
            LineSegment(from_=pid, moves=moves, source=self._source(pid, moves))
        )

    def _text(self, text: str, sentence: Sentence) -> None:
        """Plain text: moves outside tokens, piece claims, evals, secret moves."""
        f = self.facts
        out = text
        for m in PLAIN_MOVE.finditer(text):
            san = _clean_san(m.group(2))
            if san in self.quoted:
                continue
            legal_somewhere = False
            for p in f.positions.values():
                try:
                    p.board.parse_san(san)
                    legal_somewhere = True
                    break
                except ValueError:
                    pass
            if not legal_somewhere:
                sentence.problems.append(
                    f"{m.group(0).strip()} is written outside a move token and is not legal "
                    "in any listed position"
                )
        for spid, smv in self.secret:
            san = f.positions[spid].board.san(smv)
            if re.search(rf"(?<![\w]){re.escape(san.rstrip('+#'))}(?![\w])", text):
                sentence.problems.append(
                    f"the text gives away the secret move {san}; don't name it"
                )
        sentence.segments.append(TextSegment(text=out))

    def _claims(self, raw: str, boards: list[chess.Board], sentence: Sentence) -> None:
        for m in PIECE_CLAIM.finditer(raw):
            color_word, piece_word, sq_name = m.group(1), m.group(2).lower(), m.group(3)
            ptype = chess.PIECE_NAMES.index(piece_word)
            sq = chess.parse_square(sq_name)
            ok = False
            for b in boards:
                pc = b.piece_at(sq)
                if (
                    pc
                    and pc.piece_type == ptype
                    and (color_word is None or pc.color == (color_word.lower() == "white"))
                ):
                    ok = True
                    break
            if not ok:
                sentence.problems.append(f'"{m.group(0)}": there is no such piece in the positions')
        allowed = self.facts.evals()
        for m in EVAL.finditer(raw):
            v = float(m.group(2)) * (1 if m.group(1) == "+" else -1)
            if not any(abs(v - a) <= EVAL_TOLERANCE for a in allowed):
                sentence.problems.append(
                    f"the eval {m.group(0)} is not one Stockfish gave; quote only given evals"
                )

    def sentence(self, raw: str) -> Sentence:
        s = Sentence(segments=[])
        boards = [p.board for p in self.facts.positions.values()]
        pos = 0
        for m in TOKEN.finditer(raw):
            if m.start() > pos:
                self._text(raw[pos : m.start()], s)
            self._line(m.group(1).lower(), m.group(2), s)
            last = s.segments[-1] if s.segments else None
            if isinstance(last, LineSegment):
                b = self.facts.positions[last.from_].board.copy(stack=False)
                for mv in last.moves:
                    b.push_uci(mv.uci)
                    boards.append(b.copy(stack=False))
            pos = m.end()
        if pos < len(raw):
            self._text(raw[pos:], s)
        # Claims and evals are checked in the sentence's text without the tokens.
        self._claims(TOKEN.sub(" ", raw), boards, s)
        rest = TOKEN.sub("", raw)
        if "{{" in rest or "}}" in rest:
            s.problems.append("a move token is not closed properly")
        return s


def split_sentences(paragraph: str) -> list[str]:
    """Sentences of a paragraph, keeping move tokens whole."""
    tokens: list[str] = []

    def hide(m: re.Match[str]) -> str:
        tokens.append(m.group(0))
        return f"\x00{len(tokens) - 1}\x00"

    hidden = TOKEN.sub(hide, paragraph.strip())
    parts = [p for p in SENTENCE_END.split(hidden) if p.strip()]
    return [re.sub(r"\x00(\d+)\x00", lambda m: tokens[int(m.group(1))], p) for p in parts]


def check(req: CoachRequest, facts: Facts, paragraphs: list[str]) -> Checked:
    c = Checker(req, facts)
    out: list[list[Sentence]] = []
    for para in paragraphs:
        sentences = [c.sentence(s) for s in split_sentences(para)]
        # Keep the space between sentences in the text.
        for s in sentences[:-1]:
            s.segments.append(TextSegment(text=" "))
        if sentences:
            out.append(sentences)
    return Checked(out)
