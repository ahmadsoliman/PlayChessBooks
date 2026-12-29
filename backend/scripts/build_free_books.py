# SPDX-License-Identifier: GPL-3.0-or-later
"""Turns the free books in books/ into the lessons the site opens.

    cd backend && uv run python -m scripts.build_free_books [--check]

Each book is a folder with book.toml (its order and its credit) and one text file per lesson;
books/README.md says how a lesson is written. The same code that reads a photographed page
reads these, and nothing is written unless every move is legal and every diagram the book
prints is a position of its lesson. Writes, for the frontend:

- public/free-books/<book>/<lesson>.json, one lesson each, fetched when it is opened
- src/content/freeBooks/<book>.json, the contents page
"""

from __future__ import annotations

import argparse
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
FRONTEND = BACKEND.parent / "frontend"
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


def build_book(folder: Path) -> dict[Path, str]:
    """Every file of one book, by where it goes under frontend/."""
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
    files: dict[Path, str] = {}
    moves: dict[str, int] = {}
    for slug in listed:
        source = sources[slug]
        lesson = build(source, book)
        files[Path("public/free-books") / book["slug"] / f"{slug}.json"] = to_json(lesson)
        moves[slug] = main_line_moves(lesson.root)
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
    contents = json.dumps(book, ensure_ascii=False, indent=2) + "\n"
    files[Path("src/content/freeBooks") / f"{book['slug']}.json"] = contents
    return files


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="only say what is out of date")
    check = parser.parse_args().check
    stale = 0
    for folder in sorted(p.parent for p in BOOKS.glob("*/book.toml")):
        files = build_book(folder)
        for name, text in files.items():
            path = FRONTEND / name
            if path.exists() and path.read_text("utf-8") == text:
                continue
            stale += 1
            if not check:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, "utf-8")
        for old in (FRONTEND / "public/free-books" / folder.name).glob("*.json"):
            if old.relative_to(FRONTEND) not in files:
                stale += 1
                if not check:
                    old.unlink()
        print(f"{folder.name}: {len(files) - 1} lessons, {stale} files changed")
    return 1 if check and stale else 0


if __name__ == "__main__":
    sys.exit(main())
