# SPDX-License-Identifier: GPL-3.0-or-later
"""Lesson borders on real scanned book pages, where lessons run over columns and pages
(fixtures-private/book-pages, not in the public repo; the tests skip without it).

Each folder holds page images at the book viewer's detection size and an answers.json,
checked by hand: per page, each region's number of parts and whether it goes on to the next
page, and the page's lead; and some lessons followed from page to page the way the browser
does it (lib/books.ts).
"""

import json
from pathlib import Path

import pytest
from PIL import Image

from app.pipeline.regions import PageRegions, detect_regions

BOOKS = Path(__file__).parents[2] / "fixtures-private" / "book-pages"
FOLDERS = sorted(p.parent for p in BOOKS.glob("*/answers.json"))
needs_fixtures = pytest.mark.skipif(not FOLDERS, reason="fixtures-private/book-pages missing")


def _pages(folder: Path) -> dict[str, PageRegions]:
    return {f.name: detect_regions(Image.open(f)) for f in sorted(folder.glob("page-*.jpg"))}


@needs_fixtures
@pytest.mark.parametrize("folder", FOLDERS, ids=lambda p: p.name)
def test_regions_and_leads_on_every_page(folder: Path) -> None:
    answers = json.loads((folder / "answers.json").read_text())["pages"]
    found = _pages(folder)
    wrong = []
    for name, want in answers.items():
        got = found[name]
        regions = [
            {"parts": len(r.boxes), "continues": r.continues, "kind": r.kind} for r in got.regions
        ]
        lead = {"parts": len(got.lead_parts), "continues": got.lead_continues}
        if regions != want["regions"] or lead != want["lead"]:
            wrong.append(f"{name}: got {regions} lead {lead}, want {want}")
    assert not wrong, "\n".join(wrong)


@needs_fixtures
@pytest.mark.parametrize("folder", FOLDERS, ids=lambda p: p.name)
def test_lessons_followed_over_pages(folder: Path) -> None:
    lessons = json.loads((folder / "answers.json").read_text())["lessons"]
    found = _pages(folder)

    def page(n: int) -> PageRegions | None:
        return found.get(f"page-{n:02d}.jpg")

    for lesson in lessons:
        start = page(lesson["page"])
        assert start is not None
        region = start.regions[lesson["region"]]
        parts = {lesson["page"]: len(region.boxes)}
        n, goes_on = lesson["page"], region.continues
        while goes_on and (nxt := page(n + 1)) and nxt.lead_parts:
            n += 1
            parts[n] = len(nxt.lead_parts)
            goes_on = nxt.lead_continues
        assert {str(k): v for k, v in parts.items()} == lesson["pages"], lesson["name"]
