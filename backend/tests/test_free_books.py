# SPDX-License-Identifier: GPL-3.0-or-later
"""The free books (books/): what the site serves is what the sources say, and a slip in a source
stops the build instead of reaching a reader."""

import json
import tomllib
from pathlib import Path

import pytest

from scripts.build_free_books import (
    BOOKS,
    CONTENTS,
    LIBRARY,
    PUBLIC,
    BookError,
    build,
    build_book,
    read_borders,
    read_source,
    stale_files,
)

BOOK = {"slug": "a-book", "title": "A Book", "author": "An Author", "year": 1900}
START = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"


def lesson_file(tmp_path: Path, text: str, fen: str = START) -> Path:
    path = tmp_path / "example-1.md"
    path.write_text(f"---\nlabel: Example 1\ntitle: A pawn\nfen: {fen}\n---\n{text}\n", "utf-8")
    return path


FOLDERS = sorted(p.parent for p in BOOKS.glob("*/book.toml"))


@pytest.mark.parametrize("folder", FOLDERS)
def test_the_site_and_the_api_have_every_book_as_it_is_in_its_sources(folder: Path) -> None:
    assert list(stale_files(folder)) == [], "run: uv run python -m scripts.build_free_books"


@pytest.mark.parametrize("folder", FOLDERS)
def test_only_the_open_lessons_and_no_locked_text_are_in_the_site(folder: Path) -> None:
    book = tomllib.loads((folder / "book.toml").read_text("utf-8"))
    files = build_book(folder)
    site = {name: text for name, text in files.items() if name.parts[0] == "frontend"}
    lessons = {PUBLIC / folder.name / f"{slug}.json" for slug in book["free"]}
    assert set(site) == lessons | {CONTENTS / f"{folder.name}.json"}

    library = json.loads(files[LIBRARY / f"{folder.name}.json"])
    assert list(library["lessons"]) == list(library["book"]["borders"])
    contents = site[CONTENTS / f"{folder.name}.json"]
    locked = 0
    for chapter in library["book"]["chapters"]:
        for section in chapter["sections"]:
            if any(lesson["slug"] in book["free"] for lesson in section["lessons"]):
                continue
            boards = [text for board in section.get("boards", []) for text in board["text"]]
            for text in [*section.get("text", []), *boards]:
                locked += 1
                assert json.dumps(text, ensure_ascii=False)[1:-1] not in contents
    assert locked > 0


@pytest.mark.parametrize(
    ("borders", "error"),
    [
        ({"a": [[1, 0.1, 0.1, 0.9, 0.5]]}, "different lessons"),
        ({"a": [[3, 0.1, 0.1, 0.9, 0.5]], "b": [[1, 0.1, 0.1, 0.9, 0.5]]}, "not on a page"),
        ({"a": [[1, 0.1, 0.1, 0.9, 0.5]], "b": [[1, 0.1, 0.4, 0.9, 0.9]]}, "covers"),
        ({"a": [[1, 0.1, 0.1, 0.9, 0.5]], "b": []}, "needs 1 to 20"),
    ],
)
def test_borders_are_on_the_scan_and_apart(
    tmp_path: Path, borders: dict[str, list[list[float]]], error: str
) -> None:
    (tmp_path / "borders.json").write_text(json.dumps(borders), "utf-8")
    with pytest.raises(BookError, match=error):
        read_borders(tmp_path, {"pdf": {"pages": 2}}, ["a", "b"])


def test_text_diagrams_and_literal_moves(tmp_path: Path) -> None:
    source = read_source(
        lesson_file(
            tmp_path,
            "The king leads (as in every ending).\n\n**1. Kd2 Kd7**\n\n"
            "[[8/3k4/8/8/8/8/3KP3/8]]\n\nNow {1. e4} would be too early.",
        )
    )
    lesson = build(source, BOOK)
    assert lesson.id == "free-a-book/example-1"
    assert lesson.title == "Example 1: A pawn"
    assert lesson.headers["Annotator"] == "An Author"
    assert [n.san for n in lesson.root.children] == ["Kd2"]


@pytest.mark.parametrize(
    ("text", "fen", "error"),
    [
        ("**1. Kd4 Kd7**", START, "could not be read"),
        ("**1. Kd2 Kd7**\n\n[[8/8/8/3k4/8/8/3KP3/8]]", START, "diagram is not in the lesson"),
        ("**1. e4**", "8/8/8/8/8/8/4P3/4K3 w - - 0 1", "not legal"),
    ],
)
def test_a_slip_in_a_source_stops_the_build(
    tmp_path: Path, text: str, fen: str, error: str
) -> None:
    source = read_source(lesson_file(tmp_path, text, fen))
    with pytest.raises(BookError, match=error):
        build(source, BOOK)
