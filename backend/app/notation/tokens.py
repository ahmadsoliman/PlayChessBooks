# SPDX-License-Identifier: GPL-3.0-or-later
"""Tokenizer for book notation (PRD §7.5).

Works on `NormalizedText`: every token keeps the bold flag of the run it came from.
SAN-looking words are only tagged SAN here; whether a SAN is a move of a line or just a
reference inside a sentence is decided by the tree builder.
"""

import re
from dataclasses import dataclass
from typing import Literal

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
_NAG_AFTER = re.compile(rf"(?:{_MOVE_NAG})|\s*(?:{_POS_NAG})(?=\s|$|[),;.])")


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


def is_gap(tokens: list[Token], j: int) -> bool:
    """Whether the TEXT token at `j` only separates moves: spaces, or a comma between two
    moves ("1.e4,d5 2.Nf3"), which some books and readers print instead of a space."""
    t = tokens[j]
    if t.kind != "TEXT":
        return False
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
    for p_index, paragraph in enumerate(doc.paragraphs):
        if p_index:
            tokens.append(Token("PARA", "\n\n"))
        for r_index, run in enumerate(paragraph):
            _tokenize_run(run.text, run.bold, tokens, (p_index, r_index))
    return tokens


def _tokenize_run(s: str, bold: bool, tokens: list[Token], where: tuple[int, int] = (0, 0)) -> None:
    pos = 0
    while pos < len(s):
        m = _TOKEN.search(s, pos)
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
            tokens.append(
                Token("NUMBER", s[m.start() : pos], bold, int(digits[0]), black="..." in raw)
            )
        elif kind == "REF":
            tokens.append(Token("REF", raw, bold))
        elif kind == "SAN":
            dotted = bool(tokens) and tokens[-1].kind == "REF"
            span = (*where, m.start(), m.end())
            tokens.append(Token("SAN", raw, bold, black=dotted, span=span))
            while True:
                n = _NAG_AFTER.match(s, pos)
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
