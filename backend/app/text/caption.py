# SPDX-License-Identifier: GPL-3.0-or-later
"""The caption under a diagram when it says whose move it is: "Diagram 9 · Black to move",
"After 12...b6, White to move."

It gives the side to move, and the moves in it were played before the diagram, so it is set
aside while the main line is looked for and then put back as the lesson's introduction.
"""

import re

from app.notation.descriptive import notation_of
from app.notation.tokens import tokenize
from app.pipeline.side import Side
from app.text.normalized import NormalizedText, Run

MAX_CAPTION = 250  # characters
MAX_PARTS = 3  # lines of a text layer, or paragraphs

_SIDE = re.compile(
    r"\b(white|black),?\s+to\s+(?:move|play)"
    r"(?:\s+and\s+(?:win|draw|mate)s?(?:\s+in\s+\w+)?)?\s*[.:]?\s*$",
    re.IGNORECASE,
)


def caption_side(text: str) -> Side | None:
    """The side in a text that ends by saying whose move it is, or None."""
    m = _SIDE.search(text) if len(text) <= MAX_CAPTION else None
    return None if m is None else "w" if m[1].lower() == "white" else "b"


def caption_length(parts: list[str]) -> int:
    """How many of the first `parts` are the caption; 0 when the text doesn't open with one."""
    for n in range(1, min(len(parts), MAX_PARTS) + 1):
        if caption_side(" ".join(p.strip() for p in parts[:n])):
            return n
    return 0


def take_caption(doc: NormalizedText) -> tuple[Side | None, list[Run]]:
    """Take the caption off the start of `doc`: the side it names, and its text as one plain
    paragraph. (None, []) when there is none, or when some of its moves are in bold: then
    the lesson's own moves have started."""
    parts = ["".join(r.text for r in p) for p in doc.paragraphs[:MAX_PARTS]]
    n = caption_length(parts)
    if not n:
        return None, []
    head = NormalizedText(doc.paragraphs[:n], notation=notation_of(doc))
    if len({t.bold for t in tokenize(head) if t.kind != "PARA" and t.text.strip()}) > 1 and any(
        t.bold and t.kind == "SAN" for t in tokenize(head)
    ):
        return None, []
    doc.paragraphs = doc.paragraphs[n:]
    text = " ".join(p.strip() for p in parts[:n])
    return caption_side(text), [Run(text)]
