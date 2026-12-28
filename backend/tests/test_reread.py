# SPDX-License-Identifier: GPL-3.0-or-later
"""The move review: where each move is printed, and reading fixed text again (POST /reread)."""

import chess
from fastapi.testclient import TestClient

from app.main import app
from app.models.lesson import Lesson, MoveNode
from app.pipeline.run import build_lesson
from app.text.normalized import parse_markdown

client = TestClient(app)
START = chess.STARTING_FEN


def moves(node: MoveNode) -> list[str]:
    return [node.children[0].san, *moves(node.children[0])] if node.children else []


def text_at(lesson: Lesson, node_id: str) -> str:
    assert lesson.reading is not None
    span = next(m.span for m in lesson.reading.moves if m.node_id == node_id)
    run = lesson.reading.paragraphs[span.paragraph][span.run]
    return run.text[span.start : span.end]


def test_every_move_knows_where_it_is_printed() -> None:
    lesson = build_lesson(
        START, parse_markdown("Intro.\n\n**1 e4 e5 2 Nf3** (2 f4 exf4) **2...Nc6**")
    )
    assert lesson.reading is not None
    assert len(lesson.reading.moves) == 6
    main = lesson.root.children[0]
    assert text_at(lesson, main.id) == "e4"
    f4 = main.children[0].children[1]
    assert f4.san == "f4"
    assert text_at(lesson, f4.id) == "f4"
    assert text_at(lesson, f4.children[0].id) == "exf4"


def test_a_misread_move_points_at_its_text() -> None:
    lesson = build_lesson(START, parse_markdown("**1 e4 e5 2 Ke3 Nc6 3 Bc4**"))
    note = lesson.reading_notes[0]
    assert note.kind == "illegalMove"
    assert note.span is not None
    assert lesson.reading is not None
    run = lesson.reading.paragraphs[note.span.paragraph][note.span.run]
    assert run.text[note.span.start : note.span.end] == "Ke3"
    assert moves(lesson.root) == ["e4", "e5"]


def test_reread_reads_the_fixed_text_and_the_moves_after_it() -> None:
    lesson = build_lesson(START, parse_markdown("**1 e4 e5 2 Ke3 Nc6 3 Bc4**"))
    assert lesson.reading is not None and lesson.reading_notes[0].span is not None
    span = lesson.reading_notes[0].span
    paragraphs = [[r.model_dump() for r in p] for p in lesson.reading.paragraphs]
    text = paragraphs[span.paragraph][span.run]["text"]
    paragraphs[span.paragraph][span.run]["text"] = text[: span.start] + "Nf3" + text[span.end :]
    r = client.post("/api/v1/reread", json={"startFen": START, "paragraphs": paragraphs})
    assert r.status_code == 200, r.text
    fixed = Lesson.model_validate(r.json()["lesson"])
    assert fixed.reading_notes == []
    assert moves(fixed.root) == ["e4", "e5", "Nf3", "Nc6", "Bc4"]


def test_reread_cleans_typed_figurines_and_checks_its_input() -> None:
    paragraphs = [[{"text": "1 e4 e5 2 ♘f3", "bold": True}]]
    r = client.post("/api/v1/reread", json={"startFen": START, "paragraphs": paragraphs})
    assert moves(Lesson.model_validate(r.json()["lesson"]).root) == ["e4", "e5", "Nf3"]
    bad = client.post("/api/v1/reread", json={"startFen": "8/8/8/8 w - - 0 1", "paragraphs": []})
    assert bad.status_code == 400
    long = [[{"text": "x" * 100_001, "bold": False}]]
    assert (
        client.post("/api/v1/reread", json={"startFen": START, "paragraphs": long}).status_code
        == 413
    )


# Two promotions in a row, as one book page was read: "17. f8=Qb1=N+" (no space).
PROMOTIONS = "8/5P2/8/8/8/8/1p1K4/7k w - - 0 17"


def test_two_promotions_run_together_are_two_moves() -> None:
    for text in ["**17. f8=Qb1=N+ 18. Kc2**", "**17. f8=Q b1=N+ 18. Kc2**"]:
        lesson = build_lesson(PROMOTIONS, parse_markdown(text))
        assert lesson.reading_notes == [], text
        assert moves(lesson.root) == ["f8=Q", "b1=N+", "Kc2"], text


def test_a_space_typed_after_a_promotion_is_kept_on_reread() -> None:
    # The user's fix in the move review: a space (or two) between the two moves.
    for text in ["17. f8=Q b1=N+ 18. Kc2", "17. f8=Q  b1=N+ 18. Kc2"]:
        r = client.post(
            "/api/v1/reread",
            json={"startFen": PROMOTIONS, "paragraphs": [[{"text": text, "bold": True}]]},
        )
        assert r.status_code == 200, r.text
        lesson = Lesson.model_validate(r.json()["lesson"])
        assert lesson.reading_notes == [], text
        assert moves(lesson.root) == ["f8=Q", "b1=N+", "Kc2"], text
