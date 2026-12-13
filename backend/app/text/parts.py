# SPDX-License-Identifier: GPL-3.0-or-later
"""A lesson read in parts (docs/split-lessons.md): the text under the diagram, then where it
goes on (the next column, the next page, another photo). Each part is read on its own, at
full size; the readings are joined here into one page of markdown before it is parsed."""

from __future__ import annotations

import re

# The end of a sentence or of a game: the next part may start a new paragraph.
_ENDS = re.compile(r"([.!?:)\]]|1-0|0-1|1/2-1/2|½-½)[*_\s]*$")
# A word cut at the end of a part ("ex-"), to be glued to the next part's first word.
_CUT = re.compile(r"[A-Za-z]-$")
_STARTS_LOWER = re.compile(r"^[a-z]")
# A heading, or a main-line move in bold ("**14 0-0**"): books set those as paragraphs.
_STARTS_BLOCK = re.compile(r"^(#|\*\*\d|__\d)")
# A caption line: all in italics or bold ("*41st USSR Ch., Moscow 1973*"), or ending with
# a year. The text under a diagram starts a paragraph after it.
_CAPTION = re.compile(r"^\s*([*_]{1,2})[^*_\n]+\1\s*$|(?:1[5-9]|20)\d\d[*_\s]*$")


def join_parts(parts: list[str]) -> str:
    """The parts as one markdown text.

    A part break is not a paragraph break: text cut at the foot of a column goes on at the
    top of the next one. So the parts join with a line break (the parser joins wrapped
    lines), and a word split by a hyphen across the break is put back together. Only when
    the first part ends a sentence and the next starts with a heading or a bold main-line
    move is it a new paragraph: a new sentence alone often goes on the same paragraph."""
    texts = [p.strip() for p in parts if p and p.strip()]
    if not texts:
        return ""
    out = texts[0]
    for nxt in texts[1:]:
        last_line = out.rsplit("\n", 1)[-1]
        if _CUT.search(last_line) and _STARTS_LOWER.match(nxt):
            out = out[:-1] + nxt
        elif (_ENDS.search(last_line) and _STARTS_BLOCK.match(nxt)) or _CAPTION.search(last_line):
            out = out + "\n\n" + nxt
        else:
            out = out + "\n" + nxt
    return out
