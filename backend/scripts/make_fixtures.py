# SPDX-License-Identifier: GPL-3.0-or-later
"""Convert PGN fixtures, and page texts read with the notation parser (pages/*.md: the start
position on the first line, then our own text), to lesson JSON for the frontend
(frontend/src/fixtures/)."""

import json
import sys
from pathlib import Path

from app.annotate.resolver import annotate_lesson
from app.lesson.pgn import lesson_to_pgn, pgn_to_lesson
from app.models.lesson import Lesson
from app.pipeline.run import build_lesson
from app.styles import STYLES
from app.text.normalized import parse_markdown

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "backend" / "tests" / "fixtures"
DST = ROOT / "frontend" / "src" / "fixtures"


CREATED = "2026-12-09T00:00:00+00:00"


def from_pgn(path: Path) -> Lesson:
    return annotate_lesson(
        pgn_to_lesson(path.read_text(), lesson_id=f"fixture-{path.stem}", created_at=CREATED)
    )


def from_page(path: Path) -> Lesson:
    fen, text = path.read_text().split("\n", 1)
    lesson = build_lesson(fen, STYLES["figurine-wb"].normalize(parse_markdown(text)))
    return lesson.model_copy(update={"id": f"fixture-{path.stem}", "created_at": CREATED})


def main() -> None:
    DST.mkdir(parents=True, exist_ok=True)
    stale = []
    lessons = {p: from_pgn(p) for p in sorted(SRC.glob("*.pgn"))}
    lessons |= {p: from_page(p) for p in sorted((SRC / "pages").glob("*.md"))}
    for pgn, lesson in lessons.items():
        outputs = {
            # The lesson the app opens, and the PGN that "Copy PGN" must reproduce.
            DST / f"{pgn.stem}.lesson.json": json.dumps(
                lesson.model_dump(mode="json"), indent=1, ensure_ascii=False
            )
            + "\n",
            DST / f"{pgn.stem}.expected.pgn": lesson_to_pgn(lesson) + "\n",
        }
        for out, text in outputs.items():
            if "--check" in sys.argv:
                if not out.exists() or out.read_text() != text:
                    stale.append(out.name)
                continue
            out.write_text(text)
            print(f"wrote {out}")
    if stale:
        sys.exit(f"Out of date fixtures: {stale}. Run: uv run python -m scripts.make_fixtures")


if __name__ == "__main__":
    main()
