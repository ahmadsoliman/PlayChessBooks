# SPDX-License-Identifier: GPL-3.0-or-later
"""The app's latest log lines, kept in memory until the Worker in front collects them.

On Cloudflare (api/), a container's own output doesn't reach Workers Logs, so nobody would see an
error in here. With LOG_DRAIN=true the Worker asks for the lines after each answer and logs them
itself (api/src/server.ts); from there they reach the alerts and the dashboard."""

import logging
from collections import deque

MAX_LINES = 500
MAX_CHARS = 4000


class LogBuffer(logging.Handler):
    """Everything the app logs, and what uvicorn warns about (a crash in a request)."""

    def __init__(self) -> None:
        super().__init__()
        self.lines: deque[dict[str, str]] = deque(maxlen=MAX_LINES)

    def emit(self, record: logging.LogRecord) -> None:
        if record.name.startswith("uvicorn") and record.levelno < logging.WARNING:
            return
        try:
            text = self.format(record)
        except Exception:  # a log line must never break the request that wrote it
            self.handleError(record)
            return
        self.lines.append({"level": record.levelname, "text": text[:MAX_CHARS]})

    def drain(self) -> list[dict[str, str]]:
        """The lines since the last call, oldest first. Each is handed out once."""
        out: list[dict[str, str]] = []
        while self.lines:
            out.append(self.lines.popleft())
        return out
