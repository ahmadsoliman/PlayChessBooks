# SPDX-License-Identifier: GPL-3.0-or-later
"""How many coach explanations an account has left today (docs/ai-coach.md, "Limits").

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


# What `take` answers when no explanation is allowed. Only LIMIT_REACHED is the daily limit
# (logged as DAILY_LIMIT_REACHED, which deploy/monitoring.sh alerts on); the other two are an
# account without a free week or subscription and a caller who isn't signed in.
LIMIT_REACHED = -1
NO_ACCESS = -2
SIGNED_OUT = -3


class CoachBudgetError(Exception):
    """The count couldn't be checked: nothing is asked (fail closed)."""


class CoachBudget(Protocol):
    async def take(self) -> int | None:
        """Count one explanation: the ones left today (None if unknown), or a negative
        answer when none is allowed (LIMIT_REACHED, NO_ACCESS, SIGNED_OUT). Raises
        CoachBudgetError when it can't be checked."""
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
                return LIMIT_REACHED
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
            if body == NO_ACCESS:
                log.info("COACH_NO_ACCESS reader=coach: no free week or subscription")
            elif body == SIGNED_OUT:
                log.info("COACH_SIGNED_OUT reader=coach: no signed-in account")
            elif body < 0:
                # LIMIT_REACHED, or any other refusal an older database answers with -1.
                log.warning("DAILY_LIMIT_REACHED reader=coach scope=budget")
                body = LIMIT_REACHED
            return body
        log.warning("coach budget check answered %s: %.200r", status, body)
        raise CoachBudgetError("The coach can't be checked right now.")
