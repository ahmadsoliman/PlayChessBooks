# SPDX-License-Identifier: GPL-3.0-or-later
"""Find the main line when the text reader lost the bold (some OCR models do).

The book prints the moves played as paragraphs of their own, in order, with the commentary
between them. A paragraph that opens with the next move of the game is the main line, up to
the first word that is not a move or the first move number that does not continue the game
("4 Re7 Rh6 4...Kd8! was simpler" stops at "4..."). Commentary about an alternative starts
with a word or with an earlier move number, so it stays plain. So does a sentence that opens
with a move the game doesn't play ("8 Bg5 was coming." before a line of its own "8 Nc3").

Short examples often give the moves inside a sentence instead ("it's a draw after 1 Kg6 Kh8
2 h6 (or 2 Bd5) 2...Kg8 and ..."). When no paragraph opens with a move, the first numbered
run of moves on the page is the main line, across bracketed alternatives when the move number
after them continues it.
"""

from app.notation.descriptive import notation_of
from app.notation.tokens import Token, is_gap, tokenize
from app.text.normalized import NormalizedText, Run


def _ply(t: Token) -> int:
    assert t.number is not None
    return t.number * 2 + (1 if t.black else 0)


def _opening(toks: list[Token]) -> int | None:
    """Where the numbered move that opens the paragraph is; None when it opens otherwise."""
    j = 0
    while j < len(toks) and toks[j].kind == "TEXT" and not toks[j].text.strip():
        j += 1
    starts = j + 1 < len(toks) and toks[j].kind == "NUMBER" and toks[j + 1].kind == "SAN"
    return j if starts else None


def _moves_only(toks: list[Token]) -> bool:
    return all(
        t.kind in ("NUMBER", "SAN", "NAG", "RESULT") or is_gap(toks, i) for i, t in enumerate(toks)
    )


def _printed_later(paragraphs: list[list[Token]], index: int, ply: int) -> bool:
    """Whether paragraph `index`, a sentence that opens with the move due at `ply`, comes before
    the game's own move: a later paragraph of moves alone opens with the same number, before
    any paragraph that plays on."""
    if _moves_only(paragraphs[index]):
        return False
    for toks in paragraphs[index + 1 :]:
        j = _opening(toks)
        if j is None or _ply(toks[j]) < ply:
            continue
        return _ply(toks[j]) == ply and _moves_only(toks)
    return False


def infer_main_line(doc: NormalizedText) -> NormalizedText:
    """`doc` with its main line in bold, when no move in it is bold."""
    notation = notation_of(doc)  # of the whole page: one paragraph may be too short to tell
    paragraphs = [tokenize(NormalizedText([p], notation=notation)) for p in doc.paragraphs]
    if any(t.kind == "SAN" and t.bold for p in paragraphs for t in p):
        return doc
    out: list[list[Run]] = []
    expected: int | None = None  # ply of the next main-line move
    for index, (original, toks) in enumerate(zip(doc.paragraphs, paragraphs, strict=True)):
        j = _opening(toks)
        if j is None or (expected is not None and _ply(toks[j]) != expected):
            out.append(original)
            continue
        ply = _ply(toks[j])
        if expected is not None and _printed_later(paragraphs, index, ply):
            out.append(original)
            continue
        k = j
        while k < len(toks):
            t = toks[k]
            if t.kind == "NUMBER" and _ply(t) != ply:
                break
            if t.kind == "SAN":
                ply += 1
            elif t.kind not in ("NUMBER", "NAG", "RESULT") and not is_gap(toks, k):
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
    if expected is None:
        return _inline_main_line(doc, paragraphs)
    return NormalizedText(out, notation=notation)


def _inline_main_line(doc: NormalizedText, paragraphs: list[list[Token]]) -> NormalizedText:
    """`doc` with its first numbered run of moves in bold (see the module docstring)."""
    for index, toks in enumerate(paragraphs):
        start = next(
            (
                i
                for i in range(len(toks) - 1)
                if toks[i].kind == "NUMBER" and toks[i + 1].kind == "SAN"
            ),
            None,
        )
        if start is None:
            continue
        bold = _inline_moves(toks, start)
        runs: list[Run] = []
        for i, t in enumerate(toks):
            is_bold = i in bold
            if runs and runs[-1].bold == is_bold:
                runs[-1].text += t.text
            else:
                runs.append(Run(t.text, bold=is_bold))
        out = list(doc.paragraphs)
        out[index] = _trim_bold(runs)
        return NormalizedText(out, notation=doc.notation)
    return doc


def _inline_moves(toks: list[Token], start: int) -> set[int]:
    """Indexes of the main-line tokens from `start`: moves, their numbers and NAGs."""
    bold: set[int] = set()
    ply = _ply(toks[start])
    k = start
    while k < len(toks):
        t = toks[k]
        if t.kind == "NUMBER":
            if _ply(t) != ply:
                break
        elif t.kind == "SAN":
            ply += 1
        elif t.kind == "OPEN":
            # An alternative in brackets: skip it, and go on only if the moves continue after.
            depth, j = 0, k
            while j < len(toks):
                depth += {"OPEN": 1, "CLOSE": -1}.get(toks[j].kind, 0)
                if depth == 0:
                    break
                j += 1
            n = j + 1
            while n < len(toks) and toks[n].kind == "TEXT" and not toks[n].text.strip():
                n += 1
            if n >= len(toks) or toks[n].kind != "NUMBER" or _ply(toks[n]) != ply:
                break
            k = n
            continue
        elif t.kind not in ("NAG", "RESULT") and not is_gap(toks, k):
            break
        bold.add(k)
        k += 1
    return bold


def _trim_bold(runs: list[Run]) -> list[Run]:
    """Move the spaces at the end of each bold run out of it."""
    out: list[Run] = []
    for r in runs:
        if r.bold and r.text != r.text.rstrip():
            out += [Run(r.text.rstrip(), bold=True), Run(r.text[len(r.text.rstrip()) :])]
        else:
            out.append(r)
    return [r for r in out if r.text]
