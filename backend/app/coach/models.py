# SPDX-License-Identifier: GPL-3.0-or-later
"""The coach's request and answer (frontend/src/lib/coach.ts is the client)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

CoachKind = Literal[
    "why_move", "why_not_guess", "position", "explain_text", "hint", "summary", "plan", "review"
]
PositionId = Field(pattern=r"^[a-z0-9_-]{1,16}$")


class Camel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, serialize_by_alias=True, extra="ignore"
    )


class EngineLineIn(Camel):
    """One Stockfish line, from White's point of view."""

    pv: list[str] = Field(max_length=10)
    cp: int | None = Field(default=None, ge=-100_000, le=100_000)
    mate: int | None = Field(default=None, ge=-500, le=500)
    depth: int = Field(default=0, ge=0, le=245)


class PositionIn(Camel):
    id: str = PositionId
    fen: str = Field(max_length=100)
    label: str = Field(default="", max_length=200)
    engine: list[EngineLineIn] = Field(default=[], max_length=3)


class MoveIn(Camel):
    from_: str = Field(alias="from", pattern=r"^[a-z0-9_-]{1,16}$")
    uci: str = Field(pattern=r"^[a-h][1-8][a-h][1-8][qrbn]?$")


class CoachRequest(Camel):
    """What the app asks about. There is no free text from the user: the coach only explains
    moves and positions the app picks, so it can't be used as a chatbot. Unknown fields
    (such as an old client's typed question) are ignored."""

    kind: CoachKind
    positions: list[PositionIn] = Field(min_length=1, max_length=12)
    focus: str = Field(default="", max_length=16)
    move: MoveIn | None = None
    guess: MoveIn | None = None
    book_move: MoveIn | None = None
    book_text: list[str] = Field(default=[], max_length=8)
    lesson_text: str | None = Field(default=None, max_length=20_000)
    missed: list[str] = Field(default=[], max_length=30)
    side: Literal["w", "b"] | None = None

    @model_validator(mode="after")
    def _limits(self) -> CoachRequest:
        if any(len(t) > 2000 for t in self.book_text):
            raise ValueError("A piece of book text is too long.")
        if any(len(m) > 12 for m in self.missed):
            raise ValueError("A missed move is too long.")
        ids = [p.id for p in self.positions]
        if len(set(ids)) != len(ids):
            raise ValueError("Two positions have the same id.")
        return self


class LineMove(Camel):
    san: str
    uci: str
    fen_after: str


class TextSegment(Camel):
    kind: Literal["text"] = "text"
    text: str


class LineSegment(Camel):
    kind: Literal["line"] = "line"
    from_: str = Field(alias="from")
    moves: list[LineMove]
    source: Literal["engine", "book", "game"] | None = None


Segment = TextSegment | LineSegment


class CoachReply(Camel):
    paragraphs: list[list[Segment]]
    remaining: int | None = None
    dropped: int = 0


class CoachStatus(Camel):
    enabled: bool
