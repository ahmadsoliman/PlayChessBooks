# SPDX-License-Identifier: GPL-3.0-or-later
"""Pipeline errors with the codes from PRD §16."""

from typing import Any, Literal

ErrorCode = Literal[
    "BAD_IMAGE",
    "BOARD_NOT_FOUND",
    "BOARD_INVALID",
    "SIDE_TO_MOVE_UNKNOWN",
    "TEXT_UNREADABLE",
    "ILLEGAL_MOVE",
    "VARIATION_UNANCHORED",
    "RATE_LIMITED",
    "PROVIDER_ERROR",
    "MODEL_MISSING",
    "TIMEOUT",
    "NOT_FOUND",
    "NO_ACCESS",
    "REREAD_USED",
    "AUTH_REQUIRED",
]


class PipelineError(Exception):
    def __init__(self, code: ErrorCode, message: str, **detail: Any) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail
        self.partial: dict[str, Any] | None = None  # e.g. {"startFen": ...} when the board was read
