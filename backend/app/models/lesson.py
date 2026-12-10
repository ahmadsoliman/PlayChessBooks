# SPDX-License-Identifier: GPL-3.0-or-later
"""Lesson schema (PRD §8). This is the single source of truth.

The frontend's TypeScript types are generated from the JSON Schema of these models
(`make schema`), so change the shape here, never in TypeScript.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

SCHEMA_VERSION: Literal[1] = 1


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
        json_schema_serialization_defaults_required=True,
    )


class TextSegment(CamelModel):
    kind: Literal["text"] = "text"
    text: str


class MoveRefSegment(CamelModel):
    """A move mentioned inside a comment, such as "...Kf7" in "Threatening ...Kf7"."""

    kind: Literal["moveRef"] = "moveRef"
    text: str
    san: str
    from_node_id: str = Field(description="Node whose position the move is played from")
    side: Literal["w", "b"] = Field(description="Side that plays the referenced move")
    legal: bool


class SquareRefSegment(CamelModel):
    kind: Literal["squareRef"] = "squareRef"
    text: str
    square: str


Segment = Annotated[TextSegment | MoveRefSegment | SquareRefSegment, Field(discriminator="kind")]


class TextBlock(CamelModel):
    """One paragraph of the author's text."""

    segments: list[Segment]


AnnotationStyle = Literal["threat", "idea", "prevented", "target", "good", "bad"]


class AnnotationSource(CamelModel):
    segment_index: int
    rule: str


class ArrowAnnotation(CamelModel):
    kind: Literal["arrow"] = "arrow"
    from_: str = Field(alias="from")
    to: str
    style: AnnotationStyle
    source: AnnotationSource


class SquareAnnotation(CamelModel):
    kind: Literal["square"] = "square"
    square: str
    style: AnnotationStyle
    source: AnnotationSource


BoardAnnotation = Annotated[ArrowAnnotation | SquareAnnotation, Field(discriminator="kind")]


class MoveNode(CamelModel):
    id: str
    ply: int = Field(description="Half-moves from the start position; the root is 0")
    san: str = Field(description="Empty for the root")
    uci: str = Field(description="Empty for the root")
    fen_after: str
    nags: list[int] = []
    pre_comment: list[TextBlock] = []
    comment: list[TextBlock] = []
    annotations: list[BoardAnnotation] = []
    children: list["MoveNode"] = Field(
        default=[], description="children[0] is the main continuation, the rest are variations"
    )
    is_main_line: bool = Field(description="Printed in bold in the book (the game's main line)")


class BookRef(CamelModel):
    """Where in a PDF book the lesson came from (PRD §24.6). The book itself stays in the
    browser; this only lets the lesson link back to its page."""

    book_id: str
    title: str
    page: int  # 1-based
    region_id: str


class LessonSource(CamelModel):
    diagram_label: str | None = None
    book_style: Literal["figurine-wb"] = "figurine-wb"
    book: BookRef | None = None


class ReadingNote(CamelModel):
    """A part of the page that could not be turned into moves. The lesson keeps the text
    as a comment on `node_id`, the last move read before it, and the app flags it."""

    kind: Literal["illegalMove", "unanchoredLine", "noMainLine"]
    node_id: str
    message: str
    move: str | None = None
    sentence: str | None = None


class Lesson(CamelModel):
    schema_version: Literal[1] = SCHEMA_VERSION
    id: str
    group_id: str | None = None
    title: str
    created_at: str
    source: LessonSource = LessonSource()
    headers: dict[str, str] = {}
    start_fen: str
    intro: list[TextBlock] = []
    root: MoveNode
    reading_notes: list[ReadingNote] = Field(
        default=[], description="What could not be read on the page; empty when all was read"
    )


class Group(CamelModel):
    id: str
    name: str
    created_at: str
    order: int


class SchemaBundle(CamelModel):
    """Wrapper so one JSON Schema file holds every type the frontend needs."""

    lesson: Lesson
    group: Group
