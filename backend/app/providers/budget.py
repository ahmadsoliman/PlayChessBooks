# SPDX-License-Identifier: GPL-3.0-or-later
"""How many paid reads (LlamaParse, Gemini) an account may still make today.

With accounts (Supabase), the counts live in the database, so they survive restarts and
deploys: `public.take_page_read(reader)` (supabase/migrations) checks the account's daily
limit and the reader's daily limit for the whole app, checks the account may read (a paid
plan, the free week, or free lessons still to make), and counts the read. It runs as the
signed-in user, with their own access token, so a user calling it directly only uses up
their own budget. Without accounts (local development), counts are kept in memory per client.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

import httpx

from app.pipeline.errors import PipelineError

log = logging.getLogger(__name__)


class PaidBudget(Protocol):
    async def take(self, reader: str, new_page: bool = True) -> bool:
        """Count one read by `reader`; False when a limit is reached or the account has no
        access. `new_page` False: a second read of a page already counted this month."""
        ...


class DailyCounter(Protocol):
    def take(self, key: str) -> bool: ...


class MemoryBudget:
    """Per-client counts in this process (they restart with it)."""

    def __init__(self, counter: DailyCounter, key: str) -> None:
        self.counter = counter
        self.key = key

    async def take(self, reader: str, new_page: bool = True) -> bool:
        return self.counter.take(self.key)


class RereadLedger:
    """Which reading (`run`) took each lesson's one re-read, in this process."""

    def __init__(self) -> None:
        self.runs: dict[tuple[str, str], str] = {}

    def take(self, key: str, lesson_id: str, run: str) -> bool:
        return self.runs.setdefault((key, lesson_id), run) == run


REREAD_USED_MESSAGE = "This page was already read again. Fix the moves by hand here."


class MemoryRereadBudget:
    """MemoryBudget for reading a lesson's page again: once per lesson."""

    def __init__(self, inner: PaidBudget, ledger: RereadLedger, key: str, lesson_id: str) -> None:
        self.inner = inner
        self.ledger = ledger
        self.key = key
        self.lesson_id = lesson_id
        self.run = uuid.uuid4().hex

    async def take(self, reader: str, new_page: bool = True) -> bool:
        if not self.ledger.take(self.key, self.lesson_id, self.run):
            raise PipelineError("REREAD_USED", REREAD_USED_MESSAGE)
        return await self.inner.take(reader, new_page)


Post = Callable[[str, dict[str, str], dict[str, Any]], Awaitable[tuple[int, Any]]]


async def _http_post(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, Any]:
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post(url, headers=headers, json=body)
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, None


NO_ACCESS_MESSAGE = (
    "You've used your free lessons. Start your free week to keep turning pages into lessons."
)


class SupabaseBudget:
    """Counts in the database, through the `take_page_read` function, as the signed-in user.

    `take_page_read` answers 0 or more (reads left today), -1 (a limit is reached), -2 (no
    plan or free week, and no free lessons or free reads left) or -3 (signed out). A database
    that predates it (the migration not yet run) has only `take_paid_read`, a yes or no, so
    the old function is used then and a deploy can go out in either order."""

    def __init__(
        self, url: str, publishable_key: str, access_token: str, post: Post | None = None
    ) -> None:
        base = f"{url.rstrip('/')}/rest/v1/rpc"
        self.endpoint = f"{base}/take_page_read"
        self.legacy_endpoint = f"{base}/take_paid_read"
        self.key = publishable_key
        self.token = access_token
        self.post = post or _http_post

    async def take(self, reader: str, new_page: bool = True) -> bool:
        headers = self._headers()
        args = {"p_reader": reader, "p_new_page": new_page}
        status, body = await self._call(self.endpoint, headers, args)
        if status == 404:  # take_page_read isn't in this database yet
            status, body = await self._call(self.legacy_endpoint, headers, args)
            if status == 200 and isinstance(body, bool):
                return body
        elif status == 200 and isinstance(body, int) and not isinstance(body, bool):
            if body == -2:
                log.warning("READ_NO_ACCESS reader=%s", reader)
                raise PipelineError("NO_ACCESS", NO_ACCESS_MESSAGE)
            if body == -3:
                raise PipelineError("AUTH_REQUIRED", "Please sign in again to read pages.")
            return body >= 0
        # Fail closed: without the count, a paid read could run up costs unchecked.
        log.warning("paid-read budget check answered %s: %.200r", status, body)
        raise PipelineError("PROVIDER_ERROR", "AI reading can't be checked right now.")

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self.key,
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        }

    async def _call(
        self, url: str, headers: dict[str, str], body: dict[str, Any]
    ) -> tuple[int, Any]:
        try:
            return await self.post(url, headers, body)
        except httpx.HTTPError as e:
            log.warning("could not check the paid-read budget: %r", e)
            return 0, None


class SupabaseRereadBudget(SupabaseBudget):
    """Reading a lesson's page again, once per lesson: `take_page_reread` counts like
    `take_page_read`, and also answers -4 (this lesson was already read again) or -5 (no such
    lesson in the account). One reading may count several pages, all under the same `run`,
    which never leaves the server."""

    def __init__(
        self,
        url: str,
        publishable_key: str,
        access_token: str,
        lesson_id: str,
        post: Post | None = None,
    ) -> None:
        super().__init__(url, publishable_key, access_token, post)
        self.reread_endpoint = f"{url.rstrip('/')}/rest/v1/rpc/take_page_reread"
        self.lesson_id = lesson_id
        self.run = str(uuid.uuid4())

    async def take(self, reader: str, new_page: bool = True) -> bool:
        args = {
            "p_reader": reader,
            "p_lesson_id": self.lesson_id,
            "p_run": self.run,
            "p_new_page": new_page,
        }
        status, body = await self._call(self.reread_endpoint, self._headers(), args)
        if status == 200 and isinstance(body, int) and not isinstance(body, bool):
            if body == -4:
                raise PipelineError("REREAD_USED", REREAD_USED_MESSAGE)
            if body == -5:
                raise PipelineError("REREAD_USED", "Only a lesson in your library can be re-read.")
            if body == -2:
                log.warning("READ_NO_ACCESS reader=%s", reader)
                raise PipelineError("NO_ACCESS", NO_ACCESS_MESSAGE)
            if body == -3:
                raise PipelineError("AUTH_REQUIRED", "Please sign in again to read pages.")
            return body >= 0
        # Also a database without the function yet (404): no count, no read.
        log.warning("re-read budget check answered %s: %.200r", status, body)
        raise PipelineError("PROVIDER_ERROR", "Pages can't be read again right now.")
