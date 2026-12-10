# SPDX-License-Identifier: GPL-3.0-or-later
"""Find the main line when the text reader lost the bold (some OCR models do).

The book prints the moves played as paragraphs of their own, in order, with the commentary
between them. A paragraph that opens with the next move of the game is the main line, up to
the first word that is not a move or the first move number that does not continue the game
("4 Re7 Rh6 4...Kd8! was simpler" stops at "4..."). Commentary about an alternative starts
with a word or with an earlier move number, so it stays plain.
"""

from app.notation.tokens import Token, tokenize
from app.text.normalized import NormalizedText, Run


def _ply(t: Token) -> int:
    assert t.number is not None
    return t.number * 2 + (1 if t.black else 0)


def infer_main_line(doc: NormalizedText) -> NormalizedText:
    """`doc` with its main line in bold, when no move in it is bold."""
    paragraphs = [tokenize(NormalizedText([p])) for p in doc.paragraphs]
    if any(t.kind == "SAN" and t.bold for p in paragraphs for t in p):
        return doc
    out: list[list[Run]] = []
    expected: int | None = None  # ply of the next main-line move
    for original, toks in zip(doc.paragraphs, paragraphs, strict=True):
        j = 0
        while j < len(toks) and toks[j].kind == "TEXT" and not toks[j].text.strip():
            j += 1
        starts = j + 1 < len(toks) and toks[j].kind == "NUMBER" and toks[j + 1].kind == "SAN"
        if not starts or (expected is not None and _ply(toks[j]) != expected):
            out.append(original)
            continue
        ply = _ply(toks[j])
        k = j
        while k < len(toks):
            t = toks[k]
            if t.kind == "NUMBER" and _ply(t) != ply:
                break
            if t.kind == "SAN":
                ply += 1
            elif t.kind not in ("NUMBER", "NAG", "RESULT") and t.text.strip():
                break
            k += 1
        expected = ply
        moves = "".join(t.text for t in toks[j:k])
        runs = [
            Run("".join(t.text for t in toks[:j])),
            Run(moves.rstrip(), bold=True),
            Run(moves[len(moves.rstrip()) :] + "".join(t.text for t in toks[k:])),
        ]
        out.append([r for r in runs if r.text])
    return NormalizedText(out)
