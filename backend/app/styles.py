# SPDX-License-Identifier: GPL-3.0-or-later
"""Book style plugins (PRD §17). v1 ships one: figurine algebraic, W/B marker, bold main line."""

from typing import Literal, Protocol

from PIL import Image

from app.notation.main_line import infer_main_line
from app.pipeline.layout import Layout, split_page
from app.pipeline.side import Side, side_to_move
from app.text.normalized import NormalizedText


class BookStyle(Protocol):
    id: str

    def locate_regions(self, img: Image.Image) -> Layout: ...

    def side_to_move(
        self, placement: str, marker: str | None, first_move: str | None, first_san: str | None
    ) -> Side: ...

    def main_line_signal(self) -> Literal["bold", "own-paragraph", "llm"]: ...

    def normalize(self, text: NormalizedText) -> NormalizedText: ...


class FigurineWB:
    id = "figurine-wb"

    def locate_regions(self, img: Image.Image) -> Layout:
        return split_page(img)

    def side_to_move(
        self, placement: str, marker: str | None, first_move: str | None, first_san: str | None
    ) -> Side:
        return side_to_move(placement, marker, first_move, first_san)

    def main_line_signal(self) -> Literal["bold"]:
        return "bold"

    def normalize(self, text: NormalizedText) -> NormalizedText:
        # Figurines etc. are already handled by parse_markdown.
        return infer_main_line(text)


STYLES: dict[str, BookStyle] = {"figurine-wb": FigurineWB()}
