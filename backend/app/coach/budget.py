# SPDX-License-Identifier: GPL-3.0-or-later
"""How many coach questions an account has left today (docs/ai-coach.md, "Limits").

With accounts, `public.take_coach_call()` in Supabase counts per account and for the whole
app per UTC day, so restarts don't reset the counts (like `take_paid_read`). Without
accounts (local development) the counts are kept in memory per client.
"""

from __future__ import annotations

import logging
import threading
from datetime import UTC, datetime
from typing import Protocol

import httpx

from app.providers.budget import Post, _http_post

log = logging.getLogger(__name__)


class CoachBudgetError(Exception):
    """The count couldn't be checked: no question is asked (fail closed)."""


class CoachBudget(Protocol):
    async def take(self) -> int | None:
        """Count one question: the questions left today (None if unknown), or -1 when the
        limit is reached. Raises CoachBudgetError when it can't be checked."""
        ...


class MemoryCoachCounts:
    """Per-client counts in this process; they start again each UTC day."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.day = ""
        self.counts: dict[str, int] = {}
        self.lock = threading.Lock()

    def take(self, key: str) -> int:
        with self.lock:
            today = datetime.now(UTC).date().isoformat()
            if today != self.day:
                self.day, self.counts = today, {}
            used = self.counts.get(key, 0)
            if used >= self.limit:
                return -1
            self.counts[key] = used + 1
            return self.limit - used - 1


class MemoryCoachBudget:
    def __init__(self, counts: MemoryCoachCounts, key: str) -> None:
        self.counts = counts
        self.key = key

    async def take(self) -> int | None:
        return self.counts.take(self.key)


class SupabaseCoachBudget:
    """Counts in the database, through `take_coach_call`, as the signed-in user."""

    def __init__(
        self, url: str, publishable_key: str, access_token: str, post: Post | None = None
    ) -> None:
        self.endpoint = f"{url.rstrip('/')}/rest/v1/rpc/take_coach_call"
        self.key = publishable_key
        self.token = access_token
        self.post = post or _http_post

    async def take(self) -> int | None:
        headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        }
        try:
            status, body = await self.post(self.endpoint, headers, {})
        except httpx.HTTPError as e:
            log.warning("could not check the coach budget: %r", e)
            status, body = 0, None
        if status == 200 and isinstance(body, int) and not isinstance(body, bool):
            if body < 0:
                log.warning("DAILY_LIMIT_REACHED reader=coach scope=budget")
            return body
        log.warning("coach budget check answered %s: %.200r", status, body)
        raise CoachBudgetError("The coach can't be checked right now.")
