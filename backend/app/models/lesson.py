# SPDX-License-Identifier: GPL-3.0-or-later
"""Lesson schema (PRD §8). This is the single source of truth.

The frontend's TypeScript types are generated from the JSON Schema of these models
(`make schema`), so change the shape here, never in TypeScript.
"""

from typing import Annotated, Any, Literal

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
    model_config = ConfigDict(json_schema_extra=lambda s: s["required"].remove("beforeMain"))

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
    before_main: bool = Field(
        default=False,
        description="A side line from the start position printed before the main line's first "
        "move, in the author's introduction",
    )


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


class TextSpan(CamelModel):
    """Where a move is printed in the page text (`PageReading.paragraphs`)."""

    paragraph: int
    run: int
    start: int
    end: int


class ReadingNote(CamelModel):
    """A part of the page that could not be turned into moves. The lesson keeps the text
    as a comment on `node_id`, the last move read before it, and the app flags it."""

    model_config = ConfigDict(json_schema_extra=lambda s: s["required"].remove("span"))

    kind: Literal["illegalMove", "unanchoredLine", "noMainLine"]
    node_id: str
    message: str
    move: str | None = None
    sentence: str | None = None
    span: TextSpan | None = Field(
        default=None, description="Where the move that could not be read is in the page text"
    )


class TextRun(CamelModel):
    text: str
    bold: bool = False


class MoveSpan(CamelModel):
    node_id: str
    span: TextSpan


class TurnCheck(CamelModel):
    """Whether the book's moves fit the side to move (pipeline/turn.py)."""

    first_move: str | None = Field(
        default=None, description='The first main move as printed: "12...Bf3"'
    )
    switched: bool = Field(
        default=False, description="The side the user confirmed was changed to fit the moves"
    )
    suggested: Literal["w", "b"] | None = Field(
        default=None, description="The other side, when the book's moves fit it better"
    )


class PageReading(CamelModel):
    """The page text as it was read, in paragraphs of runs, and where each move of the
    lesson is printed in it. Lets the user fix a misread move in the text and read the page
    again (POST /reread) without reading the image again."""

    model_config = ConfigDict(json_schema_extra=lambda s: s["required"].remove("turn"))

    paragraphs: list[list[TextRun]]
    moves: list[MoveSpan] = []
    turn: TurnCheck | None = Field(
        default=None, description="Absent in lessons saved before the check existed"
    )


class BookMove(CamelModel):
    """A move the text names that is not in the lesson's tree."""

    number: int
    side: Literal["w", "b"]
    san: str
    from_: str | None = Field(
        alias="from", description="Null when it could have come from more than one square"
    )
    to: str


def _lesson_schema(s: dict[str, Any]) -> None:
    s["required"] = [k for k in s["required"] if k not in ("reading", "lastMove")]


class Lesson(CamelModel):
    model_config = ConfigDict(json_schema_extra=_lesson_schema)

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
    reading: PageReading | None = Field(
        default=None, description="The page text as read; absent in lessons saved before it"
    )
    last_move: BookMove | None = Field(
        default=None,
        description="The move played just before the start position, when the text names it",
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
