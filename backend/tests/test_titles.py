# SPDX-License-Identifier: GPL-3.0-or-later
"""Where a game starts, from a page's own text (pipeline/titles.py)."""

import pytest

from app.pipeline.titles import (
    TextLine,
    game_starts,
    is_first_move,
    is_result,
    move_number,
    not_a_title,
    text_lines,
    without_running_head,
)
from tests.pages import W, words

ONE = [(100, 1000)]
TWO = [(100, 535), (565, 1000)]


def lines(*rows: tuple[str, str]) -> list[TextLine]:
    """A page of rows set `left`, `centre` or `gap` (a blank line)."""
    items = []
    y = 100
    for how, text in rows:
        if how != "gap":
            items.append(words(text, y, centre=how == "centre"))
        y += 26
    return text_lines(items)


def test_a_title_over_move_1_starts_a_game() -> None:
    page = lines(
        ("left", "28 Rd7 Qe8 29 Rxf7 and White is close to winning the game here."),
        ("left", "Black resigns."),
        ("gap", ""),
        ("centre", "Game 12"),
        ("centre", "Smith - Jones"),
        ("centre", "Club Championship 1923"),
        ("left", "1 e4 e5 2 Nf3 Nc6 3 Bb5 is the old main line of this opening."),
        ("left", "The white bishop looks at the knight that guards the pawn on e5."),
    )
    (start,) = game_starts(page, ONE)
    assert start.text == "Game 12" and start.y0 == 100 + 3 * 26
    assert start.y1 > 100 + 5 * 26  # all three lines are the title


@pytest.mark.parametrize(
    ("title", "first"),
    [
        ("Smith v. Jones", "1. P—K4 P—K4"),
        ("Partie Nr. 7", "1. e2-e4 e7-e5"),
        ("Table No. 5", "1 P to K 4 P to K 4"),
        ("GAME THE THIRD", "I. Kt—KB3 P—Q4"),
        ("Партия 14", "1.d4 d5"),
    ],
)
def test_titles_in_other_books_and_notations(title: str, first: str) -> None:
    page = lines(
        ("left", "The rest of the game before it, in a line as wide as the page is wide."),
        ("gap", ""),
        ("centre", title),
        ("left", first),
        ("left", "A line of notes under the first move, as wide as the page of the book."),
    )
    assert [s.text for s in game_starts(page, ONE)] == [title]


def test_a_table_of_moves_with_garbled_numbers_is_still_a_game() -> None:
    page = lines(
        ("left", "The rest of the game before it, in a line as wide as the page is wide."),
        ("gap", ""),
        ("centre", "Smith v. Jones"),
        ("centre", "White.          Black."),
        ("left", "!• ■P-O4 P—04"),
        ("left", "A line of notes under the first move, as wide as the page of the book."),
    )
    assert [s.text for s in game_starts(page, ONE)] == ["Smith v. Jones"]


def test_what_is_not_a_title() -> None:
    page = lines(
        ("left", "The rest of the game before it, in a line as wide as the page is wide."),
        ("centre", "Notes by J. Smith"),
        ("left", "1 e4 is the move that the notes talk about in this line of plain text."),
        ("gap", ""),
        ("centre", "Black to move"),
        ("left", "1 Kd2 Kd7 is the start of a study, not of a game with two players in it."),
    )
    assert game_starts(page, ONE) == []
    for text in ("And wins.", "Black resigns", "½-½", "23. Kt—R4", "White:   Black:", "(A.)"):
        assert not_a_title(text), text
    for text in ("Game 12", "Smith - Jones", "The Ruy Lopez", "Dr. Smith and Mr. Black"):
        assert not not_a_title(text), text


def test_a_running_head_is_not_a_title() -> None:
    page = lines(
        ("centre", "MY BEST GAMES     57"),
        ("gap", ""),
        ("left", "1 e4 e5 is how the game that started on the page before this one goes on."),
        ("left", "Another line of notes that is as wide as the page of this book is."),
    )
    assert len(without_running_head(page)) == 2
    assert game_starts(page, ONE) == []


def test_a_title_in_a_column_and_one_across_the_page() -> None:
    body = "A line of notes as wide as its column."
    items = [words(body, 100 + 26 * i, x=x) for i in range(20) for x in (100, 565)]
    items = [i for i in items if not 280 < i.box[1] < 420]
    items.append(words("Game 3", 300, middle=W // 2))
    items.append(words("1. P—K4 P—K4", 340, x=100))
    items.append(words("Game 4", 430 + 26 * 5, middle=317))  # over the text of column 1
    items = [i for i in items if not (550 < i.box[1] < 620 and i.box[0] < 500 and "line" in i.text)]
    items.append(words("1. P—Q4 P—Q4", 600, x=100))
    starts = game_starts(text_lines(items), TWO)
    assert [s.text for s in starts] == ["Game 3", "Game 4"]


def test_text_on_a_diagram_is_left_out_and_columns_are_lines_of_their_own() -> None:
    items = [words("a b c d e f g h", 300, x=300), words("left", 100), words("right", 100, x=700)]
    found = text_lines(items, [(280, 200, 700, 620)])
    assert [ln.text for ln in found] == ["left", "right"]


def test_moves_and_results() -> None:
    assert is_first_move("1.e4 e5") and is_first_move("1. Kt—KB3") and is_first_move("l. P—Q4")
    assert not is_first_move("11.e4") and not is_first_move("1 pawn up") and not is_first_move("e4")
    assert move_number("23. Kt—R4") == 23 and move_number("17 .... Kf7") == 17
    assert move_number("1923 was the year") is None and move_number("12 games") is None
    assert is_result("1-0") and is_result("White resigns.") and is_result("Drawn game")
    assert not is_result("White could draw here, but the text is longer than a result")
