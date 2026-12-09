# SPDX-License-Identifier: GPL-3.0-or-later
"""Convert PGN fixtures to lesson JSON for the frontend (frontend/src/fixtures/)."""

import json
import sys
from pathlib import Path

from app.annotate.resolver import annotate_lesson
from app.lesson.pgn import pgn_to_lesson

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "backend" / "tests" / "fixtures"
DST = ROOT / "frontend" / "src" / "fixtures"


def main() -> None:
    DST.mkdir(parents=True, exist_ok=True)
    stale = []
    for pgn in sorted(SRC.glob("*.pgn")):
        lesson = annotate_lesson(
            pgn_to_lesson(
                pgn.read_text(),
                lesson_id=f"fixture-{pgn.stem}",
                created_at="2026-12-09T00:00:00+00:00",
            )
        )
        out = DST / f"{pgn.stem}.lesson.json"
        text = json.dumps(lesson.model_dump(mode="json"), indent=1, ensure_ascii=False) + "\n"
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
