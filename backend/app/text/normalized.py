# SPDX-License-Identifier: GPL-3.0-or-later
"""Normalized page text: paragraphs of runs with a bold flag (PRD §7.4).

Every text reader returns markdown; `parse_markdown` + `normalize` turn it into this form,
which is the only input the notation parser (M5) sees.
"""

import re
from dataclasses import dataclass, field
from typing import Literal

FIGURINES = {
    "♔": "K", "♕": "Q", "♖": "R", "♗": "B", "♘": "N", "♙": "",
    "♚": "K", "♛": "Q", "♜": "R", "♝": "B", "♞": "N", "♟": "",
}  # fmt: skip


@dataclass
class Run:
    text: str
    bold: bool = False


@dataclass
class NormalizedText:
    paragraphs: list[list[Run]] = field(default_factory=list)
    # The reader's markdown with a placeholder per group of piece icons it dropped
    # (text/figurines.py); `paragraphs` has X for each. None when there are none.
    icon_markdown: str | None = None
    # What an AI reader says about the text besides copying it (providers/prompts.py): the
    # game's moves ("19.Rf6"), and the move played just before the diagram. Claims, not facts:
    # they only count where the page prints them and the board agrees (notation/bold.py,
    # notation/last_move.py).
    main_line: list[str] = field(default_factory=list)
    last_move: str | None = None
    # "algebraic" or "descriptive" (P-K4): the notation the moves are printed in, worked out
    # from the text when None (`notation.descriptive.notation_of`).
    notation: Literal["algebraic", "descriptive"] | None = None

    def plain(self) -> str:
        return "\n\n".join("".join(r.text for r in p) for p in self.paragraphs)

    def to_markdown(self) -> str:
        return "\n\n".join(
            "".join(f"**{r.text}**" if r.bold else r.text for r in p) for p in self.paragraphs
        )


# A piece the reader wrote in LaTeX: "$\\mathfrak{K}g6$", "$\\mathbf{\\text{K}}$ g6",
# "\\(\\mathrm{B}\\)d5". Any commands and braces around one piece letter (or figurine) are
# dropped. A fraktur letter is a guess (one model writes every piece as a fraktur K), so that
# move gets the unknown piece "X" and the tree builder finds the piece that makes the moves
# legal; any other wrapped letter is kept, and the lookalike search still checks it.
UNKNOWN_PIECE = "X"
_SQUARE_AHEAD = r"(?=[a-h1-8]?x?[a-h][1-8])"
# A math span, with the spaces after it when a square follows ("$...$ g6" -> "Kg6").
_MATH = re.compile(rf"\$([^$\n]{{1,120}}?)\$(?:[ \t]+{_SQUARE_AHEAD})?")
_MATH_PAREN = re.compile(r"\\\((.{1,120}?)\\\)", re.DOTALL)
_PIECE = "KQRBNP♔♕♖♗♘♙♚♛♜♝♞♟"
_FLAT_MOVE = re.compile(rf"([{_PIECE}])((?:[a-h1-8]?x?[a-h][1-8])?[+#]?)")
_LATEX_PROMOTION = re.compile(r"(?<=[a-h][18])[ \t]*=?[ \t]*\$([^$\n]{1,120}?)\$")
# "Kh8 ?" -> "Kh8?": a move's NAG written apart from it.
_SPACED_NAG = re.compile(r"(?<=[a-h][1-8])([+#]?)[ \t]+(\?\?|!!|\?!|!\?|\?|!)(?=\s|$|[),;.])")


# A piece letter set apart from its square by spaces, a line break, or the end and start
# of two bold runs ("K e2", "N\nxf7", "**12 N** **xf7**"). Not a promotion piece: in
# "f8=Q b1=N+" the Q ends one move and b1 starts the next.
_SPACED_PIECE = re.compile(
    rf"(?<![A-Za-z0-9=])([KQRBN{UNKNOWN_PIECE}])"
    r"(?:[ \t]*\n[ \t]*|[ \t]+|[ \t]*\*\*[ \t]*\n?[ \t]*\*\*[ \t]*)"
    r"(?=x?[a-h][1-8](?![a-z0-9]))"
)
# A promotion ("=Q") with the next move printed right after it, with no space.
_JOINED_AFTER_PROMOTION = re.compile(
    rf"(?<=[a-h][18])(=[QRBN{UNKNOWN_PIECE}])(?=(?:[KQRBN{UNKNOWN_PIECE}][a-h]?[1-8]?x?|[a-h]x?)?[a-h][1-8])"
)
# The multiplication sign (and lookalikes) printed or read for "takes": "R×d7", "e×d5".
_TIMES = re.compile(r"(?<=[KQRBNa-h1-8X])[ \t]*[×✕⨯][ \t]*(?=[a-h][1-8])")


def _flatten(inner: str) -> str:
    """The text of a math span without its commands, braces and spaces."""
    return re.sub(r"\\[A-Za-z]+|[{}\s]", "", inner)


def _latex_piece(m: re.Match[str]) -> str:
    inner = m.group(1)
    flat = _FLAT_MOVE.fullmatch(_flatten(inner))
    if not flat:
        return m.group(0)
    letter, rest = flat.group(1), flat.group(2)
    is_move = bool(re.match(_SQUARE_AHEAD, rest or m.string[m.end() :]))
    if is_move and "mathfrak" in inner:
        return UNKNOWN_PIECE + rest
    if is_move and letter in "P♙♟":
        return rest  # pawn moves have no letter
    return letter + rest


def _latex_promotion(m: re.Match[str]) -> str:
    flat = _flatten(m.group(1))
    if not re.fullmatch(r"[QRBN♕♖♗♘♛♜♝♞]", flat):
        return m.group(0)
    return "=" + (UNKNOWN_PIECE if "mathfrak" in m.group(1) else flat)


def normalize_text(s: str) -> str:
    """Character-level cleanup of OCR output."""
    s = _MATH_PAREN.sub(lambda m: f"${m.group(1)}$", s)
    s = _LATEX_PROMOTION.sub(_latex_promotion, s)
    s = _MATH.sub(_latex_piece, s)
    for glyph, letter in FIGURINES.items():
        s = s.replace(glyph, letter)
    s = _TIMES.sub("x", s)
    s = s.replace(" ", " ").replace(" ", " ")
    s = re.sub(r"[‘’]", "'", s)
    s = re.sub(r"[“”]", '"', s)
    # Ellipses in move numbers: "1…", "1..", "1. . ." -> "1..."
    s = s.replace("…", "...")
    s = re.sub(r"(?<=\d)\s*\.\s*\.\s*\.?\s*(?=[A-Za-z♔-♟])", "...", s)
    s = re.sub(r"(?<![\d.])\.\.(?=[A-Za-z])", "...", s)
    # Results with en/em dashes or minus signs: 1–0, ½–½
    s = re.sub(r"\b1\s*[–—−-]\s*0\b", "1-0", s)
    s = re.sub(r"\b0\s*[–—−-]\s*1\b", "0-1", s)
    s = re.sub(r"(½|1/2)\s*[–—−-]\s*(½|1/2)", "1/2-1/2", s)
    # Castling with zeros
    s = re.sub(r"\b0-0-0\b", "O-O-O", s)
    s = re.sub(r"\b0-0\b", "O-O", s)
    # Unify the minus sign used in evaluation symbols
    s = s.replace("−", "-")
    s = _SPACED_NAG.sub(r"\1\2", s)
    # "K e2", "B xg4", "1...K g3": a piece letter set apart from its square.
    s = _SPACED_PIECE.sub(r"\1", s)
    # Two moves run together after a promotion ("f8=Qb1=N+" for "f8=Q b1=N+").
    s = _JOINED_AFTER_PROMOTION.sub(r"\1 ", s)
    # A capture whose piece icon was dropped ("xd4" for "♖xd4", Google's OCR): unknown piece.
    s = re.sub(r"(?<![\w.])x(?=[a-h][1-8](?![\w]))", UNKNOWN_PIECE + "x", s)
    return s


def _join_lines(paragraph: str) -> str:
    """Join hard-wrapped lines; undo hyphenation at line ends ("ex-\\nchange")."""
    paragraph = re.sub(r"(?<=[a-z])-\n(?=[a-z])", "", paragraph)
    return re.sub(r"\s*\n\s*", " ", paragraph).strip()


def _heading_to_bold(m: re.Match[str]) -> str:
    text = m.group(1)
    return text if not text or "**" in text else f"**{text}**"


_BOLD_RE = re.compile(r"\*\*(.+?)\*\*|__(.+?)__", re.DOTALL)


# LlamaParse sometimes bolds only the square of a move: "**1** K**g6** **3...**K**h8**".
_PIECE_BEFORE_BOLD = re.compile(
    rf"(?<![A-Za-z0-9])([KQRBN{UNKNOWN_PIECE}])[ \t]*\*\*{_SQUARE_AHEAD}"
)
_BOLD_GAP = re.compile(r"\*\*([ \t]+)\*\*(?=\S)")


def _rejoin_split_bold(md: str) -> str:
    """Pull a piece letter left outside a bold move back in, then merge bold runs that only
    a space (or nothing) separates, so "**1** K**g6** K**h8**" reads as "**1 Kg6 Kh8**"."""
    md = _PIECE_BEFORE_BOLD.sub(r"**\1", md)
    md = md.replace("****", "")
    return _BOLD_GAP.sub(r"\1", md)


def _unbold_inside_brackets(runs: list[Run]) -> None:
    """A move in brackets is an alternative, never the game's own move. Readers sometimes
    bold one anyway ("(or 3 **Bd5+ Kh8**)"); such a run is plain text."""
    depth = 0
    for r in runs:
        if r.bold and depth > 0:
            r.bold = False
        depth = max(
            0, depth + r.text.count("(") + r.text.count("[") - r.text.count(")") - r.text.count("]")
        )


def parse_markdown(md: str) -> NormalizedText:
    md = _rejoin_split_bold(normalize_text(md.replace("\r\n", "\n")))
    # OCR models often write bold lines (the moves played, the game's caption) as markdown
    # headings. A heading is bold text; keep it bold.
    md = re.sub(r"^#{1,6}[ \t]*(.*?)[ \t]*$", _heading_to_bold, md, flags=re.MULTILINE)
    paragraphs = []
    for block in re.split(r"\n\s*\n", md):
        block = _join_lines(block)
        if not block:
            continue
        runs: list[Run] = []
        pos = 0
        for m in _BOLD_RE.finditer(block):
            if m.start() > pos:
                runs.append(Run(block[pos : m.start()]))
            runs.append(Run(m.group(1) or m.group(2), bold=True))
            pos = m.end()
        if pos < len(block):
            runs.append(Run(block[pos:]))
        # Single-star italics are kept as plain text.
        for r in runs:
            r.text = re.sub(r"(?<!\*)\*(?!\*)", "", r.text)
        _unbold_inside_brackets(runs)
        merged: list[Run] = []
        for r in runs:
            if not r.text:
                continue
            if merged and merged[-1].bold == r.bold:
                merged[-1].text += r.text
            else:
                merged.append(r)
        paragraphs.append(merged)
    return NormalizedText(paragraphs)
