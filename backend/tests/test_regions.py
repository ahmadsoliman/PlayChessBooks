# SPDX-License-Identifier: GPL-3.0-or-later
"""Lesson regions on book pages (M11-01, M11-11, M11-12)."""

from random import Random

from PIL import Image, ImageDraw

from app.pipeline.image import to_gray
from app.pipeline.layout import PAGE_MIN_AREA, find_board, find_boards
from app.pipeline.regions import (
    MOVE_NUMBER,
    Box,
    LessonRegion,
    PageRegions,
    TextItem,
    crop_region,
    detect_regions,
    separate_boxes,
    split_lesson,
)
from app.pipeline.synth import render_book_page, render_diagram
from tests.pages import book_page

F = "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"
G = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"


def near(a: tuple[int, ...], b: tuple[int, ...], tol: int = 6) -> bool:
    return all(abs(x - y) <= tol for x, y in zip(a, b, strict=True))


def test_find_boards_returns_every_board_in_reading_order() -> None:
    page, boxes = render_book_page([F, G] * 3, columns=2, lines_per_lesson=1, square=40)
    hits = find_boards(to_gray(page), PAGE_MIN_AREA)
    assert len(hits) == 6
    # Reading order of the rows: top to bottom, then left to right within a row.
    want = sorted(boxes, key=lambda b: (b[1], b[0]))
    assert all(near(h.box, b) for h, b in zip(hits, want, strict=True))


def test_find_board_is_the_largest() -> None:
    page = Image.new("RGB", (1000, 700), "white")
    page.paste(render_diagram(F, square=20), (40, 40))
    page.paste(render_diagram(G, square=60), (400, 100))
    quad = find_board(to_gray(page))
    assert quad[:, 0].min() > 390  # the big one


def test_one_column_page() -> None:
    page, boxes = render_book_page([F, G])
    found = detect_regions(page)
    assert len(found.columns) == 1
    assert [r.kind for r in found.regions] == ["lesson", "lesson"]
    r1, r2 = found.regions
    assert near(r1.board_box, boxes[0]) and near(r2.board_box, boxes[1])
    # The first lesson's text stops before the second diagram.
    assert r1.boxes[0][3] < boxes[1][1]
    assert r1.boxes[0][3] > boxes[0][3] + 4 * 32  # five lines of text below the diagram
    assert not r1.continues and not r2.continues
    assert found.lead is None


def test_two_columns_and_text_that_moves_to_the_next_column() -> None:
    page, boxes = render_book_page([F, G, F, G], columns=2, lines_per_lesson=8)
    found = detect_regions(page)
    assert len(found.columns) == 2
    assert len(found.regions) == 4
    third = found.regions[2]
    assert len(third.boxes) == 2  # the rest of its text is at the top of the next column
    assert third.boxes[1][0] > page.width / 2 and third.boxes[1][3] < boxes[3][1]
    crop = crop_region(page, third)
    assert crop.height == sum(b[3] - b[1] for b in third.boxes)


def test_text_that_runs_off_the_page_continues() -> None:
    page, _ = render_book_page([F, G], lines_per_lesson=40)
    found = detect_regions(page)
    assert found.regions[-1].continues


def test_text_at_the_top_is_the_lead_and_headings_stop_it() -> None:
    page, _ = render_book_page([F], lead_lines=3)
    found = detect_regions(page)
    assert found.lead is not None and found.lead[3] < found.regions[0].board_box[1]
    page, _ = render_book_page([F], heading="Chapter 3")
    assert detect_regions(page).lead is None


def test_exercise_page_gives_positions() -> None:
    page, _ = render_book_page([F, G] * 3, columns=2, lines_per_lesson=1, square=40)
    found = detect_regions(page)
    assert [r.kind for r in found.regions] == ["position"] * 6


def test_text_layer_decides_lesson_or_position() -> None:
    page, _ = render_book_page([F, G], lines_per_lesson=3)
    found = detect_regions(page)
    first = found.regions[0].boxes[0]
    x0, y0, x1, y1 = first
    items = [TextItem("1...Ke7 2 Kg5", (x0 + 5, y1 - 40, x0 + 200, y1 - 20), 20)]
    with_moves = detect_regions(page, items)
    assert [r.kind for r in with_moves.regions] == ["lesson", "position"]


def test_split_lesson_reads_only_the_largest_lesson_of_a_photo() -> None:
    page, boxes = render_book_page([F, G])
    layout = split_lesson(page)
    x0, y0, x1, y1 = layout.board_box
    assert layout.text is not None
    # The text is the first lesson's, not the whole page below the first diagram.
    assert layout.text.height < boxes[1][1] - boxes[0][3]


def two_column_book_page(gutter: int) -> tuple[Image.Image, list[tuple[int, int, int, int]]]:
    """A page set like most printed chess books: two justified columns with a narrow gutter,
    a running head across both, and a diagram at the top of each column with text below."""
    from PIL import ImageDraw

    w, h, margin = 1100, 1600, 100
    col_w = (w - 2 * margin - gutter) // 2
    page = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(page)
    d.rectangle((margin, 40, w - margin, 52), fill="black")  # the running head
    boxes = []
    for c, fen in enumerate([F, G]):
        x0 = margin + c * (col_w + gutter)
        diagram = render_diagram(fen, square=40)
        x = x0 + (col_w - diagram.width) // 2
        page.paste(diagram, (x, 120))
        boxes.append((x, 120, x + diagram.width, 120 + diagram.height))
        for y in range(160 + diagram.height, h - margin, 24):  # justified lines of text
            for wx in range(x0, x0 + col_w, 50):
                d.rectangle((wx, y, min(wx + 44, x0 + col_w), y + 12), fill="black")
    return page, boxes


def test_two_columns_with_a_narrow_gutter() -> None:
    page, boxes = two_column_book_page(gutter=14)
    found = detect_regions(page)
    assert len(found.columns) == 2
    assert [r.kind for r in found.regions] == ["lesson", "lesson"]
    left, right = found.regions
    assert near(left.board_box, boxes[0]) and near(right.board_box, boxes[1])
    # Each lesson keeps to its own column.
    assert left.boxes[0][2] < found.columns[1][0] + 15
    assert right.boxes[0][0] > found.columns[0][1] - 15


def test_diagrams_side_by_side_in_one_column() -> None:
    from PIL import ImageDraw

    page = Image.new("RGB", (1100, 1600), "white")
    d = ImageDraw.Draw(page)
    page.paste(render_diagram(F, square=40), (150, 150))
    page.paste(render_diagram(G, square=40), (600, 150))
    for y in range(520, 1400, 24):  # full-width text below both
        d.rectangle((100, y, 1000, y + 12), fill="black")
    found = detect_regions(page)  # used to fail comparing the boards' numpy corners
    assert len(found.regions) == 2
    left, right = found.regions
    assert left.board_box[0] < right.board_box[0]
    assert left.boxes[0][2] < right.board_box[0] and right.boxes[0][0] > left.board_box[2]


def test_a_running_head_is_not_the_end_of_a_lesson() -> None:
    page, _ = two_column_book_page(gutter=14)
    found = detect_regions(page)
    assert found.lead is None
    assert all(len(r.boxes) == 1 for r in found.regions)
    # On a one-column page, a single line at the top, set apart, can't be told from a
    # running head; two lines are the end of a lesson.
    page, _ = render_book_page([F], lead_lines=1)
    assert detect_regions(page).lead is None
    page, _ = render_book_page([F], lead_lines=2)
    assert detect_regions(page).lead is not None


# Lessons that run over columns and pages (docs/split-lessons.md). Pages drawn as blocks:
# each column is a list of ("text", lines) or ("board", fen) or ("title", 0) pieces.
LINE, GAP_Y = 14, 24


def drawn_page(
    columns: list[list[tuple[str, object]]],
    *,
    running_head: bool = True,
    shadow: bool = False,
    tight: bool = False,
) -> Image.Image:
    from PIL import ImageDraw

    w, h, margin, gutter = 1100, 1600, 100, 30
    col_w = (w - 2 * margin - gutter) // 2
    page = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(page)
    if running_head:
        d.rectangle((margin, 50, margin + 40, 62), fill="black")  # page number
        d.rectangle((w // 2 - 150, 50, w // 2 + 150, 62), fill="black")
    step = LINE + 4 if tight else GAP_Y
    for c, pieces in enumerate(columns):
        x0 = margin + c * (col_w + gutter)
        y = 120
        for kind, arg in pieces:
            if kind == "board":
                y += 20
                diagram = render_diagram(str(arg), square=40)
                page.paste(diagram, (x0 + (col_w - diagram.width) // 2, y))
                y += diagram.height + 20
            elif kind == "title":
                y += GAP_Y
                d.rectangle((x0 + col_w // 3, y, x0 + 2 * col_w // 3, y + LINE), fill="black")
                y += GAP_Y
            else:
                n = int(str(arg))
                for k in range(n):
                    for wx in range(x0, x0 + col_w, 50):
                        d.rectangle((wx, y, min(wx + 44, x0 + col_w), y + LINE), fill="black")
                    if tight and k < n - 1 and k % 4 == 1:  # a descender touches the next line
                        d.rectangle((x0 + 20, y + LINE, x0 + 22, y + step + 2), fill="black")
                    y += step
    if shadow:  # a scanned page edge: a dark band along the side, touching every line
        d.rectangle((w - 14, 0, w - 4, h), fill="black")
        d.rectangle((w - 4 - 80, 0, w - 4, h), outline="black")
    return page


FULL = 56  # lines that fill a column from the top (to the same margin as at the top)


def test_a_lesson_runs_through_the_next_column_and_onto_the_next_page() -> None:
    page = drawn_page([[("text", 6), ("board", F), ("text", 40)], [("text", FULL)]])
    found = detect_regions(page)
    (r,) = found.regions
    assert len(r.boxes) == 2 and r.continues
    assert r.boxes[1][0] > page.width / 2


def test_a_diagram_at_the_foot_of_the_page_goes_on_overleaf() -> None:
    # Only the caption is under the diagram: the notes are all on the next page.
    page = drawn_page([[("text", FULL)], [("text", 40), ("board", G), ("text", 2)]])
    found = detect_regions(page)
    (r,) = found.regions
    assert r.continues and r.kind == "lesson"


def test_the_lead_fills_a_column_and_goes_on_in_the_next() -> None:
    page = drawn_page([[("text", FULL)], [("text", 5), ("board", F), ("text", 20)]])
    found = detect_regions(page)
    assert len(found.lead_parts) == 2 and not found.lead_continues
    assert found.lead_parts[1][3] < found.regions[0].board_box[1]
    page = drawn_page([[("text", FULL)], [("text", FULL)]])
    found = detect_regions(page)
    assert len(found.lead_parts) == 2 and found.lead_continues


def test_running_heads_and_short_leads() -> None:
    # The running head is not text, and one line at the top of a column is a lead.
    page = drawn_page([[("text", 1), ("board", F), ("text", 20)], [("text", 30)]])
    found = detect_regions(page)
    assert len(found.lead_parts) == 1
    assert found.lead_parts[0][1] > 100  # below the running head
    assert found.lead_parts[0][3] - found.lead_parts[0][1] < 3 * LINE


def test_a_game_title_stops_the_text() -> None:
    page = drawn_page([[("text", 10), ("title", 0), ("text", 30)], [("text", 30)]])
    found = detect_regions(page)
    assert len(found.lead_parts) == 1
    assert found.lead_parts[0][3] < 120 + 11 * GAP_Y


def test_scan_shadow_and_touching_lines_dont_merge_lines() -> None:
    page = drawn_page(
        [[("text", 8), ("board", F), ("text", 48)], [("text", 75)]], shadow=True, tight=True
    )
    found = detect_regions(page)
    (r,) = found.regions
    assert len(r.boxes) == 2 and r.continues


def test_separate_boxes_pulls_neighbouring_columns_apart() -> None:
    # Two column borders that run 8 px into each other in the gutter, and a box well inside
    # another (left alone).
    left, right = (80, 170, 560, 1500), (552, 260, 1018, 1490)
    outer, inner = (0, 0, 300, 300), (50, 50, 250, 250)
    a, b, c, d = separate_boxes([left, right, outer, inner], gap=4, most=30)
    assert a[2] + 4 <= b[0] and a[2] >= 552 and b[0] <= 560
    assert a[:2] + a[3:] == left[:2] + left[3:] and b[1:] == right[1:]
    assert (c, d) == (outer, inner)
    # Boxes one above the other in a column are cut back vertically.
    top, below = separate_boxes([(0, 0, 100, 105), (0, 100, 100, 200)], gap=4, most=30)
    assert top[3] + 4 <= below[1]


# Games found by their title, on pages with a text layer (pipeline/titles.py).
MOVES = ("text", "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6")


def games(found: PageRegions) -> list[LessonRegion]:
    return [r for r in found.regions if r.board_box is None]


def test_a_game_without_a_diagram_gets_its_own_border() -> None:
    # A lesson with a diagram, then a game with a title and no diagram: the first border used
    # to run on over the second game.
    page, items, (board,) = book_page(
        [[("board", F), ("text", "31.Kg5 Ke7 32.Kg6"), ("lines", "6"), ("title", "Smith - Jones"),
          MOVES, ("lines", "20")]]
    )  # fmt: skip
    found = detect_regions(page, items)
    lesson, game = found.regions
    assert near(lesson.board_box or (0,) * 4, board) and lesson.id == "r1"
    assert game.board_box is None and game.kind == "lesson" and game.id.startswith("t1-")
    title = next(i for i in items if i.text == "Smith - Jones").box
    assert lesson.boxes[0][3] < title[1] and game.boxes[0][1] <= title[1] < game.boxes[0][3]
    assert not game.continues and game.holds == []


def test_a_page_of_games_without_any_diagram() -> None:
    game = [("title", "Smith - Jones"), MOVES, ("lines", "12")]
    page, items, _ = book_page([[("lines", "5"), *game, *game, ("title", "Game 3"), MOVES,
                                 ("lines", "20")]])  # fmt: skip
    found = detect_regions(page, items)
    assert len(found.regions) == len(games(found)) == 3
    assert found.lead is not None and found.lead[3] < found.regions[0].boxes[0][1]
    assert [r.continues for r in found.regions] == [False, False, True]


def test_the_diagrams_of_a_game_stay_inside_it() -> None:
    page, items, boards = book_page(
        [[("title", "Smith - Jones"), MOVES, ("lines", "3"), ("board", F),
          ("text", "12.Kf4 Ke6"), ("lines", "3"), ("board", G), ("text", "19.e4 Kd7"),
          ("lines", "3")]]
    )  # fmt: skip
    found = detect_regions(page, items)
    (game,) = games(found)
    assert game.holds == ["r1", "r2"] and len(game.boards) == 2
    assert game.boxes[0][3] > boards[1][3]
    assert [r.id for r in found.regions] == ["r1", "r2", game.id]  # their own regions are kept


def test_move_numbers_that_start_again_end_the_game() -> None:
    page, items, _ = book_page(
        [[("title", "Smith - Jones"), MOVES, ("text", "24.Rd1 Rd8"), ("text", "White resigns."),
          ("board", F), ("text", "1.Kf4 Ke6"), ("lines", "3")]]
    )  # fmt: skip
    (game,) = games(detect_regions(page, items))
    assert game.holds == []


def test_a_title_over_a_diagram_is_its_caption() -> None:
    page, items, _ = book_page(
        [[("lines", "4"), ("title", "Game 12"), ("text", "Smith - Jones"), ("board", F),
          ("text", "23.Kf4 Ke6 24.g4"), ("lines", "6")]]
    )  # fmt: skip
    found = detect_regions(page, items)
    assert games(found) == [] and [r.id for r in found.regions] == ["r1"]


def test_a_title_across_two_columns_starts_a_game_in_both() -> None:
    page, items, _ = book_page(
        [[("lines", "12"), ("to", "600"), MOVES, ("lines", "37")], [("lines", "9"), ("to", "600"),
          ("lines", "10")]],
        across=(540, "Game No. 7"),
    )  # fmt: skip
    found = detect_regions(page, items)
    (game,) = games(found)
    assert len(game.boxes) == 2 and not game.continues
    assert game.boxes[1][0] > 500 and game.boxes[1][1] > 500
    # The title stands over the borders, not half in each.
    assert game.title and 530 < game.title[1] < 540 + 24 < game.boxes[0][1]
    # The text above it, in both columns, is the end of the game before.
    assert len(found.lead_parts) == 1 or found.lead_parts[1][3] < 540


FOUR_LINES = "Game 2\nSmithson - Longbottom-Jones\nSomewhere on Sea 1928\nGiuoco Piano"


def test_a_title_of_four_lines_over_two_columns() -> None:
    """Four lines over the gutter made the page look like one column, with one wide border."""
    page, items, (board,) = book_page(
        [[("to", "220"), ("text", "1 e4 e5"), ("lines", "52")],
         [("to", "220"), ("lines", "18"), ("text", "4 c3"), ("board", F), ("text", "4 ... d6"),
          ("lines", "18")]],
        across=(100, FOUR_LINES),
    )  # fmt: skip
    for text in (items, None):  # with the page's own text, and from the picture alone
        found = detect_regions(page, text)
        assert len(found.columns) == 2
        lesson = found.regions[0]
        assert near(lesson.board_box or (0,) * 4, board)
        assert lesson.boxes[0][0] > 540  # only in its own column
    (game,) = games(detect_regions(page, items))
    left, right = game.boxes
    assert left[2] < right[0] and right[2] > 990  # down the left column, then the right
    assert left[1] > 190 and right[1] > 190  # both start under the title
    assert left[3] > 1450 and right[3] > board[3] + 100  # to the foot of both
    assert game.holds == [lesson.id] and game.title


def test_a_title_of_four_lines_in_the_middle_of_two_columns() -> None:
    page, items, _ = book_page(
        [[("lines", "18"), ("to", "720"), ("text", "1 d4 d5"), ("lines", "30")],
         [("lines", "18"), ("to", "720"), ("lines", "31")]],
        across=(600, FOUR_LINES),
    )  # fmt: skip
    found = detect_regions(page, items)
    (game,) = games(found)
    left, right = game.boxes
    assert left[2] < right[0] and min(left[1], right[1]) > 690
    # The right column used to end at the title's second line.
    assert min(left[3], right[3]) > 1400
    # The end of the game before it is above the title, in both columns, and stops there.
    assert len(found.lead_parts) == 2 and not found.lead_continues
    assert found.game_lead and len(found.game_lead.parts) == 2 and not found.game_lead.continues
    assert all(b[3] < 600 for b in found.lead_parts + found.game_lead.parts)


def test_a_game_goes_on_over_the_diagrams_of_the_next_page() -> None:
    page, items, _ = book_page(
        [[("text", "17.Kf4 Ke6"), ("lines", "4"), ("board", F), ("text", "20.g4 Kd6"),
          ("lines", "40")]]
    )  # fmt: skip
    found = detect_regions(page, items)
    # The lead stops at the diagram, for a lesson that starts at one, ...
    assert found.lead is not None and found.lead[3] < (found.regions[0].board_box or found.lead)[1]
    # ... and a game that is known to run on takes the diagram in.
    lead = found.game_lead
    assert lead is not None and lead.holds == ["r1"] and len(lead.boards) == 1
    assert lead.parts[0][3] > lead.boards[0][3]


def test_without_a_text_layer_only_diagrams_start_borders() -> None:
    page, _, _ = book_page([[("title", "Smith - Jones"), MOVES, ("lines", "12"), ("board", F)]])
    found = detect_regions(page)
    assert games(found) == [] and found.game_lead is None and len(found.regions) == 1


# --- pages whose two columns are easy to miss ---


class Page:
    """A page drawn line by line, for layouts that `drawn_page` has no words for."""

    W, H, LINE = 1040, 1600, 20

    def __init__(self) -> None:
        self.img = Image.new("RGB", (self.W, self.H), "white")
        self.d = ImageDraw.Draw(self.img)

    def line(self, x0: int, x1: int, y: int) -> None:
        """Words from `x0` to `x1`; where the words end differs from line to line."""
        x, lengths = x0, Random(1000 * y + x0)
        while x < x1:
            end = min(x + lengths.randint(12, 80), x1)
            self.d.rectangle((x, y, end, y + self.LINE), fill="black")
            x = end + 8

    def lines(self, x0: int, x1: int, y: int, n: int) -> int:
        for _ in range(n):
            self.line(x0, x1, y)
            y += 32
        return y

    def moves(self, x0: int, y: int, n: int) -> int:
        """A table of moves: the number, White's move and Black's."""
        for k in range(n):
            for a, b in ((0, 28), (60, 110 + 5 * (k % 4)), (180, 235)):
                self.d.rectangle((x0 + a, y, x0 + b, y + self.LINE), fill="black")
            y += 32
        return y

    def board(self, middle: int, y: int, square: int = 46) -> Box:
        diagram = render_diagram(F, square=square)
        x = middle - diagram.width // 2
        self.img.paste(diagram, (x, y))
        return (x, y, x + diagram.width, y + diagram.height)

    def halftone(self, x0: int, y0: int, x1: int, y1: int) -> None:
        """The grey dots a scan has where the paper is dark."""
        for y in range(y0, y1, 9):
            for x in range(x0 + (y // 9 % 2) * 5, x1, 11):
                self.d.rectangle((x, y, x + 1, y + 1), fill="black")


def exercise_page() -> tuple[Page, Box, Box]:
    """The end of a game on the left, two exercises on the right: a heading over them, each with
    its number over the diagram and a question under it."""
    p = Page()
    p.d.rectangle((75, 85, 105, 100), fill="black")  # the page number and running head
    p.line(400, 680, 85)
    y = 160
    for moves, notes in ((5, 4), (5, 8), (12, 3)):
        y = p.lines(75, 525, p.moves(175, y, moves), notes)
    p.line(600, 975, 160)  # "What would you have played?"
    p.line(720, 855, 192)
    p.line(760, 815, 256)  # "No.1"
    first = p.board(788, 310)
    p.lines(565, 1014, first[3] + 45, 3)
    p.line(760, 815, first[3] + 180)
    second = p.board(788, first[3] + 235)
    p.lines(565, 1014, second[3] + 45, 2)
    p.halftone(505, second[3] + 10, 860, 1590)
    return p, first, second


def test_a_column_of_exercises_beside_a_column_of_text() -> None:
    p, first, second = exercise_page()
    r = detect_regions(p.img)
    assert len(r.columns) == 2
    assert [near(x.board_box or (0,), b) for x, b in zip(r.regions, (first, second), strict=True)]
    for region in r.regions:  # no border reaches over the text on the left
        assert all(box[0] > 530 for box in region.boxes)
    a, b = (x.boxes[0] for x in r.regions)
    # Each has its own number over it, and ends at its question.
    assert a[1] <= 256 < first[1] and a[3] < first[3] + 180
    assert first[3] + 180 >= b[1] > a[3]
    # The game on the left ends in its column: the heading on the right is not its text.
    assert len(r.lead_parts) == 1
    assert r.lead_parts[0][2] < 560 and r.lead_parts[0][3] > 1300


def test_titles_across_and_a_line_between_the_columns() -> None:
    p = Page()
    left, right = (60, 500), (540, 980)
    p.d.line((519, 130, 523, 700), fill="black", width=3)  # it leans, as in a scan
    p.d.line((519, 860, 523, 1500), fill="black", width=3)
    p.lines(*left, 130, 18)
    board = p.board(760, 140, square=34)
    p.lines(*right, board[3] + 30, 8)
    p.line(400, 640, 780)  # the next game's title, over both columns
    p.lines(*left, 860, 20)
    p.lines(*right, 860, 20)
    r = detect_regions(p.img)
    assert len(r.columns) == 2
    (region,) = r.regions
    assert region.boxes[0][0] > 505
    assert board[3] + 200 < region.boxes[0][3] < 760  # down to the title, and not over it
    assert r.lead_parts[0][2] < 540 and 660 < r.lead_parts[0][3] < 760


def test_a_table_of_moves_does_not_make_two_columns() -> None:
    p = Page()
    y = 120
    for _ in range(4):  # moves in two halves of the page, with notes across it between them
        for k in range(6):
            for x in (120, 620):
                p.line(x, x + 200 + 20 * (k % 3), y)
            y += 32
        y = p.lines(75, 965, y, 3)
    assert len(detect_regions(p.img).columns) == 1


def test_both_columns_under_a_title_are_its_game_also_when_they_are_short() -> None:
    page, items, _ = book_page(
        [[("lines", "19"), ("to", "720"), ("text", "1 d4 d5"), ("lines", "15")],
         [("lines", "19"), ("to", "720"), ("lines", "14")]],
        across=(600, FOUR_LINES),
    )  # fmt: skip
    (game,) = games(detect_regions(page, items))
    assert len(game.boxes) == 2 and not game.continues


def test_centred_lines_do_not_make_two_columns() -> None:
    """One column of text under a long title, and a page with nothing but centred lines."""
    p = Page()
    for y, half in ((90, 60), (122, 190), (154, 110), (186, 80)):
        p.line(520 - half, 520 + half, y)
    p.lines(75, 965, 250, 38)
    assert len(detect_regions(p.img).columns) == 1
    p = Page()
    for k in range(40):
        p.line(520 - 60 - 9 * (k % 7), 520 + 60 + 9 * (k % 7), 100 + 34 * k)
    assert len(detect_regions(p.img).columns) == 1


def test_dirt_over_the_running_head() -> None:
    p = Page()
    p.line(700, 760, 14)
    p.line(400, 680, 64)
    p.lines(75, 965, 130, 40)
    assert detect_regions(p.img).lead_parts[0][1] > 110


def test_move_numbers_of_old_books_count() -> None:
    """A lesson in an old book: "1 P-K4" and "19. ...... QxKt" are move numbers too."""
    for text in (
        "1 Ne2",
        "12.Kf3",
        "1...Ke7",
        "1. P—K 4",
        "19. ...... Q×Kt",
        "7. ........ Kt x Kt",
    ):
        assert MOVE_NUMBER.search(text), text
    assert not MOVE_NUMBER.search("Example 49. The position")
