# SPDX-License-Identifier: GPL-3.0-or-later
"""Normalized page text: paragraphs of runs with a bold flag (PRD §7.4).

Every text reader returns markdown; `parse_markdown` + `normalize` turn it into this form,
which is the only input the notation parser (M5) sees.
"""

import re
from dataclasses import dataclass, field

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

    def plain(self) -> str:
        return "\n\n".join("".join(r.text for r in p) for p in self.paragraphs)

    def to_markdown(self) -> str:
        return "\n\n".join(
            "".join(f"**{r.text}**" if r.bold else r.text for r in p) for p in self.paragraphs
        )


# A piece the reader wrote as a LaTeX letter ("$\\mathfrak{K}g6$"): the letter is a guess (one
# model writes every piece as a fraktur K), so the move gets the unknown piece "X" and the tree
# builder finds the piece that makes the moves legal.
UNKNOWN_PIECE = "X"
_LATEX_PIECE = re.compile(r"\$\s*\\math\w+\s*\{\s*([KQRBNP])\s*\}\s*([^$]*?)\s*\$")
_LATEX_PROMOTION = re.compile(r"(?<=[a-h][18])\s*\$\s*\\math\w+\s*\{\s*[KQRBN]\s*\}\s*\$")
# "Kh8 ?" -> "Kh8?": a move's NAG written apart from it.
_SPACED_NAG = re.compile(r"(?<=[a-h][1-8])([+#]?)[ \t]+(\?\?|!!|\?!|!\?|\?|!)(?=\s|$|[),;.])")


def _latex_piece(m: re.Match[str]) -> str:
    letter, rest = m.group(1), m.group(2)
    if re.match(r"x?[a-h][1-8]", rest) or re.match(r"[a-h1-8]x?[a-h][1-8]", rest):
        return UNKNOWN_PIECE + rest
    return letter + rest


def normalize_text(s: str) -> str:
    """Character-level cleanup of OCR output."""
    s = _LATEX_PROMOTION.sub("=" + UNKNOWN_PIECE, s)
    s = _LATEX_PIECE.sub(_latex_piece, s)
    for glyph, letter in FIGURINES.items():
        s = s.replace(glyph, letter)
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
    return s


def _join_lines(paragraph: str) -> str:
    """Join hard-wrapped lines; undo hyphenation at line ends ("ex-\\nchange")."""
    paragraph = re.sub(r"(?<=[a-z])-\n(?=[a-z])", "", paragraph)
    return re.sub(r"\s*\n\s*", " ", paragraph).strip()


def _heading_to_bold(m: re.Match[str]) -> str:
    text = m.group(1)
    return text if not text or "**" in text else f"**{text}**"


_BOLD_RE = re.compile(r"\*\*(.+?)\*\*|__(.+?)__", re.DOTALL)


def parse_markdown(md: str) -> NormalizedText:
    md = normalize_text(md.replace("\r\n", "\n"))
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
        paragraphs.append([r for r in runs if r.text])
    return NormalizedText(paragraphs)
