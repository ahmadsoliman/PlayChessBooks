# SPDX-License-Identifier: GPL-3.0-or-later
"""Combine two readings of the same page into one that reads better than either (PRD §7.4).

Two text readers make different mistakes: one reads a king as a rook, the other drops a
move number or the bold. Where the readings differ, python-chess decides: the two texts are
aligned word by word, and each place where they differ is tried both ways. A change from the
second reading is kept when the page then parses further before the first unreadable move
(reading note), or with fewer notes, never with fewer moves (`Score.better_than`). Moves both
readings agree on are never touched, so a clean reading stays exactly as it was read.
"""

from __future__ import annotations

import difflib
import logging
import math
import re
from dataclasses import dataclass

import chess.pgn

from app.notation.tree import parse_notation
from app.text.normalized import NormalizedText, Run

log = logging.getLogger(__name__)

# Each candidate is one parse of the whole page (a few ms); this bounds the worst case.
MAX_TRIES = 300

_PARA = ("\n\n", False)
Word = tuple[str, bool]  # (text, bold)


@dataclass(frozen=True)
class Score:
    no_main_line: bool
    first_note: float  # where the first unread move is in the page text; inf: none
    notes: int
    moves: int  # moves read, in every line
    main: int  # moves on the main line

    def better_than(self, other: Score) -> bool:
        """The first unread move comes later in the page (a misread move turns the rest of
        its line into text, so a fix often uncovers the next misread one), or the same one
        with fewer notes or more moves. Never with fewer moves or a shorter main line:
        unbolding a misread move "fixes" its note but turns the rest of the game into text
        or a side line."""
        if self.no_main_line != other.no_main_line:
            return not self.no_main_line
        if self.moves < other.moves or self.main < other.main:
            return False
        if self.first_note != other.first_note:
            return self.first_note > other.first_note
        return self.notes < other.notes or (self.notes == other.notes and self.moves > other.moves)


UNREADABLE = Score(True, 0, 1_000, 0, 0)


def score(fen: str, doc: NormalizedText) -> Score:
    try:
        result = parse_notation(fen, doc, strict=False)
    except Exception:  # noqa: BLE001 - a candidate that crashes the parser is just worse
        log.debug("merge candidate failed to parse", exc_info=True)
        return UNREADABLE
    no_main = any(n.kind == "noMainLine" for n in result.notes)
    first = min((n.at if n.at is not None else 0 for n in result.notes), default=math.inf)
    main = sum(1 for _ in result.game.mainline_moves())
    return Score(no_main, first, len(result.notes), _count(result.game), main)


def _count(node: chess.pgn.GameNode) -> int:
    return sum(1 + _count(child) for child in node.variations)


def to_words(doc: NormalizedText) -> list[Word]:
    words: list[Word] = []
    for i, paragraph in enumerate(doc.paragraphs):
        if i:
            words.append(_PARA)
        for run in paragraph:
            words.extend((w, run.bold) for w in run.text.split())
    return words


def from_words(words: list[Word]) -> NormalizedText:
    doc = NormalizedText()
    paragraph: list[Run] = []
    for text, bold in [*words, _PARA]:
        if (text, bold) == _PARA:
            if paragraph:
                doc.paragraphs.append(paragraph)
            paragraph = []
        elif paragraph and paragraph[-1].bold == bold:
            paragraph[-1].text += " " + text
        else:
            paragraph.append(Run((" " if paragraph else "") + text, bold))
    return doc


_NUMBER_DOTS = re.compile(r"^(\d+)\.+$")


def _key(word: Word) -> str:
    """What the alignment compares: the text only ("1." and "1" alike), not the bold, so a
    bold difference shows up as a difference at that word."""
    text = _NUMBER_DOTS.sub(r"\1", word[0])
    return f"{text}|{int(word[1])}"


_MOVE_WORD = re.compile(
    r"^\(?(?:\d+\.*)?"
    r"(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)"
    r"[+#]?[!?]*[),.;:]*$"
)


_EDGES = re.compile(r"^(\(?)(.*?)([),.;:]*)$")


def _with_punctuation(new: str, old: str) -> str:
    """`new`'s move with `old`'s brackets and punctuation around it: readers differ there
    ("Bc4." vs "**Bc4**."), and that text belongs to the first reading."""
    m_new, m_old = _EDGES.match(new), _EDGES.match(old)
    assert m_new and m_old
    return m_old.group(1) + m_new.group(2) + m_old.group(3)


def _take_moves(
    fen: str, current: list[Word], donor: list[Word], best: Score
) -> tuple[list[Word], Score, bool]:
    """Each move word that `donor` reads differently, with `current`'s bold, kept when the
    page reads no worse (no new notes, no lost moves)."""
    changed = False
    matcher = difflib.SequenceMatcher(
        None, [w for w, _ in current], [w for w, _ in donor], autojunk=False
    )
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag != "replace" or i2 - i1 != j2 - j1:
            continue
        for k in range(i2 - i1):
            (old, bold), (new, _) = current[i1 + k], donor[j1 + k]
            if not (_MOVE_WORD.match(old) and _MOVE_WORD.match(new)):
                continue
            new = _with_punctuation(new, old)
            if new == old:
                continue
            candidate = current[: i1 + k] + [(new, bold)] + current[i1 + k + 1 :]
            s = score(fen, from_words(candidate))
            if (
                s.no_main_line == best.no_main_line
                and s.notes <= best.notes
                and s.moves >= best.moves
                and s.main >= best.main
            ):
                current, best, changed = candidate, s, True
    return current, best, changed


def _unbolds(old: list[Word], new: list[Word]) -> bool:
    """Whether `new` is `old` with bold taken off (and nothing else changed)."""
    return [w for w, _ in old] == [w for w, _ in new] and any(
        b and not nb for (_, b), (_, nb) in zip(old, new, strict=True)
    )


def merge_readings(
    fen: str, base: NormalizedText, other: NormalizedText, trust_other_moves: bool = False
) -> NormalizedText:
    """`base` with the parts of `other` that make it parse better. Returns `base` itself
    when nothing helps.

    `trust_other_moves`: `other` comes from a reader that reads moves better (but bold
    worse): where a move differs, its text is taken (with `base`'s bold) whenever the page
    reads no worse. Catches a misread piece that is still a legal move ("2 Kd1" for 2 Bd1).
    """
    current = to_words(base)
    donor = to_words(other)
    best = score(fen, from_words(current))
    changed = False
    if trust_other_moves:
        current, best, changed = _take_moves(fen, current, donor, best)
    if best.notes == 0:
        return from_words(current) if changed else base
    tries = 0
    # In page order, since a misread move breaks the line after it: the moves after it only
    # count once it is fixed. A second pass retries what the first fix made worth trying.
    for _ in range(3):
        before = best
        matcher = difflib.SequenceMatcher(
            None, [_key(w) for w in current], [_key(w) for w in donor], autojunk=False
        )
        shift = 0  # words added to `current` before the block being tried
        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                continue
            if tries >= MAX_TRIES or best.notes == 0:
                break
            i1, i2 = i1 + shift, i2 + shift
            spans: list[tuple[int, int, list[Word]]] = []
            # Same-sized blocks: each word alone first, so a good fix isn't lost with a bad
            # one; the other reading's word with this reading's bold first, since readers
            # differ more on bold than on moves.
            if i2 - i1 == j2 - j1:
                for k in range(i2 - i1):
                    word = donor[j1 + k]
                    spans.append((i1 + k, i1 + k + 1, [(word[0], current[i1 + k][1])]))
                    spans.append((i1 + k, i1 + k + 1, [word]))
            spans.append((i1, i2, donor[j1:j2]))
            for a, b, option in spans:
                candidate = current[:a] + option + current[b:]
                if candidate == current or tries >= MAX_TRIES:
                    continue
                tries += 1
                s = score(fen, from_words(candidate))
                # Taking bold off must remove a note, not just move it further down: a
                # main-line move made plain turns the rest of the game into side lines.
                if s.better_than(best) and (
                    s.notes < best.notes or not _unbolds(current[a:b], option)
                ):
                    current, best, changed = candidate, s, True
                    shift += len(option) - (b - a)
        if not best.better_than(before):
            break
    log.info("merged readings: %d tries, %s", tries, best)
    return from_words(current) if changed else base
