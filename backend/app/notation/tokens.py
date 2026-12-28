# SPDX-License-Identifier: GPL-3.0-or-later
"""Tokenizer for book notation (PRD §7.5).

Works on `NormalizedText`: every token keeps the bold flag of the run it came from.
SAN-looking words are only tagged SAN here; whether a SAN is a move of a line or just a
reference inside a sentence is decided by the tree builder.
"""

import re
from dataclasses import dataclass
from typing import Literal

from app.notation import descriptive
from app.text.normalized import NormalizedText

Kind = Literal["NUMBER", "SAN", "REF", "NAG", "RESULT", "OPEN", "CLOSE", "TEXT", "PARA"]

NAG_CODES = {
    "!": 1, "?": 2, "!!": 3, "??": 4, "!?": 5, "?!": 6,
    "=": 10, "∞": 13, "+=": 14, "⩲": 14, "=+": 15, "⩱": 15,
    "±": 16, "∓": 17, "+-": 18, "-+": 19,
}  # fmt: skip

# X: a piece the text reader could not tell (see `normalized.UNKNOWN_PIECE`).
SAN_RE = r"(?:O-O-O|O-O|[KQRBNX][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBNX])?)[+#]?"
_MOVE_NAG = r"!!|\?\?|!\?|\?!|!|\?"
_POS_NAG = r"\+-|-\+|\+=|=\+|±|∓|⩲|⩱|∞|="

_TOKEN = re.compile(
    rf"""
    (?P<RESULT>(?<![\w-])(?:1-0|0-1|1/2-1/2)(?![\w-]))
  | (?P<NUMBER>(?<![\w.])\d{{1,3}}(?:\s*\.\.\.|\.)?(?=\s*(?:{SAN_RE})(?![\w])))
  | (?P<REF>\.\.\.(?={SAN_RE}(?![\w])))
  | (?P<SAN>(?<![\w-])(?:{SAN_RE})(?![\w]))
  | (?P<OPEN>[(\[])
  | (?P<CLOSE>[)\]])
    """,
    re.VERBOSE,
)
# A page in English descriptive notation ("1 P-K4, P-K4; 2 Kt-KB3"), see `descriptive`: the
# moves are read in that notation only, and a black move may follow its number with a row of
# dots ("19. ...... QxKt").
_DESC = descriptive.DESC_RE
_TOKEN_DESCRIPTIVE = re.compile(
    rf"""
    (?P<RESULT>(?<![\w-])(?:1-0|0-1|1/2-1/2)(?![\w-]))
  | (?P<NUMBER>(?<![\w.])\d{{1,3}}(?:\.?[ \t]*(?:\.[ \t]*){{2,}}|\s*\.\.\.|\.)?
        (?=\s*(?:{_DESC})(?![A-Za-z])))
  | (?P<REF>\.\.\.(?=\s*(?:{_DESC})(?![A-Za-z])))
  | (?P<DESC>(?<![\w'’-])(?:{_DESC})(?![A-Za-z]))
  | (?P<OPEN>[(\[])
  | (?P<CLOSE>[)\]])
    """,
    re.VERBOSE,
)
_NAG_AFTER = re.compile(rf"(?:{_MOVE_NAG})|\s*(?:{_POS_NAG})(?=\s|$|[),;.])")
# Old books set a move's "!" or "?" apart from it ("Q x R !").
_NAG_AFTER_SPACED = re.compile(
    rf"[ \t]*(?:{_MOVE_NAG})(?=\s|$|[),;.])|\s*(?:{_POS_NAG})(?=\s|$|[),;.])"
)


@dataclass
class Token:
    kind: Kind
    text: str
    bold: bool = False
    number: int | None = None  # NUMBER: the move number
    black: bool = False  # NUMBER: written with "..."; SAN: preceded by "..."
    nag: int | None = None  # NAG code
    # SAN: where it is printed, as (paragraph, run, start, end) in the NormalizedText
    span: tuple[int, int, int, int] | None = None
    # SAN from a page in descriptive notation: the move in short form ("N-KB3"), parsed by
    # `descriptive.moves`; `text` keeps the move as printed. None once the move is known.
    move: str | None = None
    # TEXT: punctuation that only separates moves on a page in descriptive notation
    # ("P-K4; 2 Kt-KB3", "B. to K's 5th. 1. R. to ...").
    gap: bool = False

    @property
    def san(self) -> str:
        """The move to parse: the short form of a descriptive move, else the text."""
        return self.move or self.text


def is_gap(tokens: list[Token], j: int) -> bool:
    """Whether the TEXT token at `j` only separates moves: spaces, or a comma between two
    moves ("1.e4,d5 2.Nf3"), which some books and readers print instead of a space."""
    t = tokens[j]
    if t.kind != "TEXT":
        return False
    if t.gap:
        return True
    text = t.text.strip()
    if text != ",":
        return not text
    if j == 0 or j + 1 >= len(tokens) or tokens[j - 1].kind not in ("SAN", "NAG"):
        return False
    if tokens[j + 1].kind == "NUMBER":
        return True
    if tokens[j + 1].kind != "SAN":
        return False
    # "after 1.e4, e5 is weak": a square in a sentence, not Black's reply.
    after = tokens[j + 2] if j + 2 < len(tokens) else None
    prose = after is not None and after.kind == "TEXT" and re.match(r"\s+[a-z]", after.text)
    return t.text == "," or not (prose and re.fullmatch(r"[a-h][1-8]", tokens[j + 1].text))


def _merge_text(tokens: list[Token], text: str, bold: bool) -> None:
    if not text:
        return
    if tokens and tokens[-1].kind == "TEXT" and tokens[-1].bold == bold:
        tokens[-1].text += text
    else:
        tokens.append(Token("TEXT", text, bold))


def tokenize(doc: NormalizedText) -> list[Token]:
    tokens: list[Token] = []
    old = descriptive.notation_of(doc) == "descriptive"
    for p_index, paragraph in enumerate(doc.paragraphs):
        if p_index:
            tokens.append(Token("PARA", "\n\n"))
        for r_index, run in enumerate(paragraph):
            _tokenize_run(run.text, run.bold, tokens, (p_index, r_index), old)
    if old:
        _descriptive_layout(tokens)
    return tokens


def _descriptive_layout(tokens: list[Token]) -> None:
    """How old books set their moves out: punctuation between moves is a gap, and a column
    of Black's moves repeats the number of White's ("1. P to K's 4th. 1. P to K's 4th.")."""
    for j, t in enumerate(tokens):
        if t.kind != "TEXT" or not 0 < j < len(tokens) - 1:
            continue
        if not re.fullmatch(r"\s*[.,;:]{1,2}\s*", t.text):
            continue
        before, after = tokens[j - 1].kind, tokens[j + 1].kind
        t.gap = before in ("SAN", "NAG") and after in ("SAN", "NUMBER")
    for j, t in enumerate(tokens):
        if t.kind != "NUMBER" or t.black:
            continue
        k = j - 1
        moves = 0
        while k >= 0 and (tokens[k].kind in ("SAN", "NAG") or is_gap(tokens, k)):
            moves += tokens[k].kind == "SAN"
            k -= 1
        prev = tokens[k] if k >= 0 else None
        if (
            moves == 1
            and prev is not None
            and prev.kind == "NUMBER"
            and not prev.black
            and prev.number == t.number
        ):
            t.black = True


def _tokenize_run(
    s: str, bold: bool, tokens: list[Token], where: tuple[int, int] = (0, 0), old: bool = False
) -> None:
    pattern = _TOKEN_DESCRIPTIVE if old else _TOKEN
    pos = 0
    while pos < len(s):
        m = pattern.search(s, pos)
        if not m:
            _merge_text(tokens, s[pos:], bold)
            return
        _merge_text(tokens, s[pos : m.start()], bold)
        kind = m.lastgroup
        raw = m.group(0)
        pos = m.end()
        if kind == "NUMBER":
            # Keep the spaces between "5..." and the move inside the number token.
            while pos < len(s) and s[pos] == " ":
                pos += 1
            digits = re.match(r"\d+", raw)
            assert digits is not None
            black = raw.count(".") >= 2 if old else "..." in raw
            tokens.append(Token("NUMBER", s[m.start() : pos], bold, int(digits[0]), black=black))
        elif kind == "REF":
            tokens.append(Token("REF", raw, bold))
        elif kind in ("SAN", "DESC"):
            dotted = bool(tokens) and tokens[-1].kind == "REF"
            span = (*where, m.start(), m.end())
            move = descriptive.canonical(raw) if kind == "DESC" else None
            tokens.append(Token("SAN", raw, bold, black=dotted, span=span, move=move))
            while True:
                n = (_NAG_AFTER_SPACED if old else _NAG_AFTER).match(s, pos)
                if not n:
                    break
                sym = n.group(0).strip()
                tokens.append(Token("NAG", n.group(0), bold, nag=NAG_CODES[sym]))
                pos = n.end()
        elif kind == "RESULT":
            tokens.append(Token("RESULT", raw, bold))
        elif kind == "OPEN":
            tokens.append(Token("OPEN", raw, bold))
        else:
            tokens.append(Token("CLOSE", raw, bold))
