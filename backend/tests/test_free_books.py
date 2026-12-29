# SPDX-License-Identifier: GPL-3.0-or-later
"""The free books (books/): what the site serves is what the sources say, and a slip in a source
stops the build instead of reaching a reader."""

from pathlib import Path

import pytest

from scripts.build_free_books import BOOKS, FRONTEND, BookError, build, build_book, read_source

BOOK = {"slug": "a-book", "title": "A Book", "author": "An Author", "year": 1900}
START = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"


def lesson_file(tmp_path: Path, text: str, fen: str = START) -> Path:
    path = tmp_path / "example-1.md"
    path.write_text(f"---\nlabel: Example 1\ntitle: A pawn\nfen: {fen}\n---\n{text}\n", "utf-8")
    return path


@pytest.mark.parametrize("folder", sorted(p.parent for p in BOOKS.glob("*/book.toml")))
def test_the_site_has_every_book_as_it_is_in_its_sources(folder: Path) -> None:
    files = build_book(folder)
    stale = [
        str(name)
        for name, text in files.items()
        if not (FRONTEND / name).exists() or (FRONTEND / name).read_text("utf-8") != text
    ]
    assert stale == [], "run: uv run python -m scripts.build_free_books"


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
