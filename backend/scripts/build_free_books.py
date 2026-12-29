# SPDX-License-Identifier: GPL-3.0-or-later
"""Turns the free books in books/ into the lessons the site opens.

    cd backend && uv run python -m scripts.build_free_books [--check]

Each book is a folder with book.toml (its order and its credit) and one text file per lesson;
books/README.md says how a lesson is written. The same code that reads a photographed page
reads these, and nothing is written unless every move is legal and every diagram the book
prints is a position of its lesson. Writes:

- frontend/public/free-books/<book>/<lesson>.json, the lessons open to everyone (`free` in
  book.toml), fetched when one is opened
- frontend/src/content/freeBooks/<book>.json, the contents page, without the text of the rest
- api/library/<book>.json: every lesson, all the text, and where each lesson is on the scan's
  pages. Only the API has it, and it answers only signed-in readers (api/src/library.ts)
"""

from __future__ import annotations

import argparse
import copy
import json
import re
import sys
import tomllib
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import chess

from app.models.lesson import Lesson, MoveNode, TextBlock
from app.pipeline.run import build_lesson
from app.text.normalized import parse_markdown

BACKEND = Path(__file__).resolve().parents[1]
BOOKS = BACKEND / "books"
REPO = BACKEND.parent
PUBLIC = Path("frontend/public/free-books")
CONTENTS = Path("frontend/src/content/freeBooks")
LIBRARY = Path("api/library")
MAX_PARTS = 20  # of one border: frontend/src/lib/parts.ts
# Lessons are remade by every build, so their dates must not change with it.
CREATED_AT = "2026-12-29T00:00:00+00:00"

DIAGRAM = re.compile(r"\s*\[\[([^\]]+)\]\]\s*")
LITERAL = re.compile(r"\{([^{}]*)\}")
# An invisible character that keeps the reader of moves away from a {literal}; taken out again.
JOINER = "\u2060"
# Brackets around plain words stay in their sentence: only a (1. e4) line is taken out of it.
ASIDE = re.compile(r"\(([^()\[\]]*)\)|\[([^()\[\]]*)\]")
NUMBERED = re.compile(r"\b\d+\.")
HIDDEN = {"(": "\ue000", ")": "\ue001", "[": "\ue002", "]": "\ue003"}
# Full stops that don't end a sentence.
SHORT = re.compile(r"\b(?:Dr|Mr|St|i\.e|e\.g|viz)\. ")


class BookError(ValueError):
    """A book's text that can't be made into a lesson as it stands."""


@dataclass
class Source:
    slug: str
    label: str
    title: str
    fen: str
    headers: dict[str, str]
    markdown: str
    diagrams: list[str]


def read_source(path: Path) -> Source:
    """A lesson's text file: `key: value` lines between two `---`, then the author's text."""
    parts = path.read_text("utf-8").split("---\n", 2)
    if len(parts) != 3 or parts[0]:
        raise BookError(f"{path.name}: the file must start with its details between two ---")
    meta = dict(line.split(": ", 1) for line in parts[1].splitlines())
    names = {"white": "White", "black": "Black", "event": "Event", "date": "Date"}
    return Source(
        slug=path.stem,
        label=meta["label"],
        title=meta["title"],
        fen=meta["fen"],
        headers={names[k]: v for k, v in meta.items() if k in names},
        markdown=DIAGRAM.sub("\n\n", parts[2]).strip(),
        diagrams=DIAGRAM.findall(parts[2]),
    )


def nodes(node: MoveNode) -> Iterator[MoveNode]:
    yield node
    for child in node.children:
        yield from nodes(child)


def main_line_moves(root: MoveNode) -> int:
    """How long the lesson is: White's and Black's move together count as one."""
    plies = 0
    while root.children:
        root = root.children[0]
        plies += 1
    return (plies + 1) // 2


def hide_aside(m: re.Match[str]) -> str:
    text = m[0]
    return text if NUMBERED.search(text) else HIDDEN[text[0]] + text[1:-1] + HIDDEN[text[-1]]


def shown(text: str) -> str:
    """The text as printed, without the marks that kept the reader of moves away from it."""
    for char, hidden in HIDDEN.items():
        text = text.replace(hidden, char)
    return text.replace(JOINER, "")


def tidy(blocks: list[TextBlock]) -> list[dict[str, Any]]:
    """Text as the reader sees it: no joiners, and a move that can't be played from here
    (one the author only imagines) is plain text."""
    out = []
    for block in blocks:
        segments: list[dict[str, Any]] = []
        for segment in block.segments:
            seg = segment.model_dump(mode="json")
            if seg["kind"] == "moveRef" and not seg["legal"]:
                seg = {"kind": "text", "text": seg["text"]}
            seg["text"] = shown(seg["text"])
            if segments and seg["kind"] == segments[-1]["kind"] == "text":
                segments[-1]["text"] += seg["text"]
            else:
                segments.append(seg)
        # The full stop or comma after a move belongs to the move, not to the text after it.
        if segments and segments[0]["kind"] == "text":
            segments[0]["text"] = re.sub(r"^[.,;:]\s+", "", segments[0]["text"])
        out.append({**block.model_dump(mode="json"), "segments": segments})
    return out


def dump(node: MoveNode) -> dict[str, Any]:
    out = node.model_dump(mode="json", exclude={"children"})
    out["preComment"] = tidy(node.pre_comment)
    out["comment"] = tidy(node.comment)
    out["children"] = [dump(child) for child in node.children]
    return out


def build(source: Source, book: dict[str, Any]) -> Lesson:
    """The lesson, checked: all the text read, all moves legal, every printed diagram met."""
    board = chess.Board(source.fen)
    if not board.is_valid():
        raise BookError(f"{source.slug}: the start position is not legal")
    literal = LITERAL.sub(lambda m: JOINER.join(m[1]), source.markdown)
    literal = SHORT.sub(lambda m: JOINER.join(m[0]), literal)
    literal = ASIDE.sub(hide_aside, literal)
    lesson = build_lesson(source.fen, parse_markdown(literal))
    unread = [n for n in lesson.reading_notes if n.kind != "noMainLine"]
    if unread:
        notes = "; ".join(f"{n.kind} {n.move}: {n.sentence}" for n in unread)
        raise BookError(f"{source.slug}: moves that could not be read: {notes}")
    if "**" in source.markdown and not lesson.root.children:
        raise BookError(f"{source.slug}: no main line was read")
    placements = {n.fen_after.split()[0] for n in nodes(lesson.root)}
    missing = [d for d in source.diagrams if d not in placements]
    if missing:
        raise BookError(f"{source.slug}: the book's diagram is not in the lesson: {missing}")
    lesson.id = f"free-{book['slug']}/{source.slug}"
    lesson.title = f"{source.label}: {source.title}"
    lesson.created_at = CREATED_AT
    lesson.headers = {"Event": book["title"], "Date": str(book["year"]), **source.headers}
    lesson.headers["Annotator"] = book["author"]
    lesson.reading_notes = []
    lesson.reading = None
    return lesson


def to_json(lesson: Lesson) -> str:
    out = lesson.model_dump(mode="json", exclude={"root", "intro", "reading", "last_move"})
    out["intro"] = tidy(lesson.intro)
    out["root"] = dump(lesson.root)
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    if any(mark in text for mark in [JOINER, *HIDDEN.values()]) or re.search(
        r"\*\*|\[\[|[{}]{2}\s", text
    ):
        raise BookError(f"{lesson.id}: marks of the source are left in the text")
    return text + "\n"


def read_borders(folder: Path, book: dict[str, Any], listed: list[str]) -> dict[str, list[Any]]:
    """Where each lesson is in the scan: [page, left, top, right, bottom], as shares of the page."""
    borders: dict[str, list[Any]] = json.loads((folder / "borders.json").read_text("utf-8"))
    if list(borders) != listed:
        raise BookError(f"{folder.name}: borders.json and book.toml name different lessons")
    boxes = [(slug, *part) for slug, parts in borders.items() for part in parts]
    for slug, page, left, top, right, bottom in boxes:
        if not (
            1 <= page <= book["pdf"]["pages"] and 0 <= left < right <= 1 and 0 <= top < bottom <= 1
        ):
            raise BookError(f"{slug}: a border is not on a page of the scan")
        for other, page2, left2, top2, right2, bottom2 in boxes:
            across = left < right2 and left2 < right
            if other != slug and page == page2 and across and top < bottom2 and top2 < bottom:
                raise BookError(f"{slug}: its border on page {page} covers {other}")
    if any(not 1 <= len(parts) <= MAX_PARTS for parts in borders.values()):
        raise BookError(f"{folder.name}: a lesson needs 1 to {MAX_PARTS} borders")
    return borders


def without_locked_text(contents: dict[str, Any], free: list[str]) -> dict[str, Any]:
    """The contents page for everyone. A chapter or a section that holds no free lesson keeps its
    titles, and `locked` says that it has text for signed-in readers."""
    out = copy.deepcopy(contents)
    for chapter in out["chapters"]:
        chapter_free = False
        for section in chapter["sections"]:
            section_free = any(lesson["slug"] in free for lesson in section["lessons"])
            chapter_free = chapter_free or section_free
            if not section_free and (section.pop("text", []) + section.pop("boards", [])):
                section["locked"] = True
        if not chapter_free and chapter.pop("text", []):
            chapter["locked"] = True
    return out


def build_book(folder: Path) -> dict[Path, str]:
    """Every file of one book, by where it goes in the repository."""
    book = tomllib.loads((folder / "book.toml").read_text("utf-8"))
    sources = {p.stem: read_source(p) for p in sorted((folder / "lessons").glob("*.md"))}
    listed = [
        slug
        for chapter in book["chapters"]
        for section in chapter["sections"]
        for slug in section.get("lessons", [])
    ]
    if sorted(listed) != sorted(sources):
        raise BookError(f"{folder.name}: book.toml and lessons/ name different lessons")
    free: list[str] = book["free"]
    if not free or not set(free) < set(listed):
        raise BookError(f"{folder.name}: `free` must name some of the lessons, not all")
    pdf = book.pop("pdf")
    borders = read_borders(folder, {"pdf": pdf}, listed)
    files: dict[Path, str] = {}
    lessons: dict[str, str] = {}
    moves: dict[str, int] = {}
    for slug in listed:
        lesson = build(sources[slug], book)
        lessons[slug] = to_json(lesson)
        moves[slug] = main_line_moves(lesson.root)
        if slug in free:
            files[PUBLIC / book["slug"] / f"{slug}.json"] = lessons[slug]
    for chapter in book["chapters"]:
        for section in chapter["sections"]:
            section["lessons"] = [
                {
                    "slug": slug,
                    "label": sources[slug].label,
                    "title": sources[slug].title,
                    "moves": moves[slug],
                }
                for slug in section.get("lessons", [])
            ]
    public = without_locked_text(book, free)
    files[CONTENTS / f"{book['slug']}.json"] = (
        json.dumps(public, ensure_ascii=False, indent=2) + "\n"
    )
    # A lesson is one string on one line: a change to one shows as one, and the moves of a long game
    # are nested too deep for some readers of JSON.
    head = {
        "pdf": pdf,
        "book": {**book, "pages": pdf["pages"], "bytes": pdf["bytes"], "borders": borders},
    }
    files[LIBRARY / f"{book['slug']}.json"] = (
        json.dumps(head, ensure_ascii=False)[:-1]
        + ', "lessons": {\n'
        + ",\n".join(
            f"{json.dumps(slug)}: {json.dumps(text.strip(), ensure_ascii=False)}"
            for slug, text in lessons.items()
        )
        + "\n}}\n"
    )
    return files


def stale_files(folder: Path) -> dict[Path, str | None]:
    """What a build would change: a file's new text, or None for one that must go."""
    files = build_book(folder)
    out: dict[Path, str | None] = {
        name: text
        for name, text in files.items()
        if not (REPO / name).exists() or (REPO / name).read_text("utf-8") != text
    }
    for old in (REPO / PUBLIC / folder.name).glob("*"):
        if old.relative_to(REPO) not in files:
            out[old.relative_to(REPO)] = None
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="only say what is out of date")
    check = parser.parse_args().check
    stale = 0
    for folder in sorted(p.parent for p in BOOKS.glob("*/book.toml")):
        changes = stale_files(folder)
        stale += len(changes)
        for name, text in () if check else changes.items():
            if text is None:
                (REPO / name).unlink()
            else:
                (REPO / name).parent.mkdir(parents=True, exist_ok=True)
                (REPO / name).write_text(text, "utf-8")
        print(f"{folder.name}: {len(changes)} files {'out of date' if check else 'changed'}")
    return 1 if check and stale else 0


if __name__ == "__main__":
    sys.exit(main())
