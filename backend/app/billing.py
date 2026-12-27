# SPDX-License-Identifier: GPL-3.0-or-later
"""Managing the signed-in account's Paddle subscription (docs/billing.md).

The subscription row comes from Supabase with the user's own token (RLS shows only their
row), so a user can only ever act on their own subscription. Paddle is called with the
server-side API key.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import httpx

from app.settings import Settings

log = logging.getLogger(__name__)

PADDLE_API = {"sandbox": "https://sandbox-api.paddle.com", "production": "https://api.paddle.com"}


class BillingError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass
class Subscription:
    id: str
    customer_id: str | None
    status: str
    cancel_at_period_end: bool


class Billing:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        if settings.paddle_api_key is None or not settings.supabase_url:
            raise BillingError(503, "BILLING_OFF", "Billing isn't set up on this server.")
        self.settings = settings
        self.paddle = PADDLE_API[settings.paddle_env]
        self.key = settings.paddle_api_key.get_secret_value()
        self.transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=15, transport=self.transport)

    async def _rows(self, token: str, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
        """The account's rows of a billing table, read as the user."""
        s = self.settings
        url = f"{(s.supabase_url or '').rstrip('/')}/rest/v1/{table}"
        headers = {"apikey": s.supabase_publishable_key or "", "Authorization": f"Bearer {token}"}
        try:
            async with self._client() as c:
                r = await c.get(url, params=params, headers=headers)
        except httpx.HTTPError as e:
            log.warning("could not read the subscription: %r", e)
            raise BillingError(503, "PROVIDER_ERROR", "Billing can't be reached right now.") from e
        rows = r.json() if r.status_code == 200 else None
        if not isinstance(rows, list):
            log.warning("subscription read answered %s: %.200r", r.status_code, r.text)
            raise BillingError(503, "PROVIDER_ERROR", "Billing can't be reached right now.")
        return rows

    async def subscription(self, token: str) -> Subscription:
        """The account's subscription, read as the user."""
        rows = await self._rows(
            token,
            "subscriptions",
            {"select": "provider_subscription_id,provider_customer_id,status,cancel_at_period_end"},
        )
        if not rows:
            raise BillingError(404, "NO_SUBSCRIPTION", "This account has no subscription.")
        row = rows[0]
        return Subscription(
            id=row["provider_subscription_id"],
            customer_id=row.get("provider_customer_id"),
            status=row["status"],
            cancel_at_period_end=bool(row.get("cancel_at_period_end")),
        )

    async def _paddle(
        self, path: str, body: dict[str, Any], method: str = "POST"
    ) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"}
        try:
            async with self._client() as c:
                r = await c.request(method, f"{self.paddle}{path}", json=body, headers=headers)
        except httpx.HTTPError as e:
            log.warning("Paddle %s failed: %r", path, e)
            raise BillingError(503, "PROVIDER_ERROR", "Paddle can't be reached right now.") from e
        try:
            data = r.json()
        except ValueError:
            data = None
        if r.status_code >= 300 or not isinstance(data, dict) or "data" not in data:
            log.warning("Paddle %s answered %s: %.300r", path, r.status_code, r.text)
            raise BillingError(
                502, "PROVIDER_ERROR", "Paddle didn't accept that. Please try again."
            )
        result: dict[str, Any] = data["data"]
        return result

    async def cancel(self, token: str) -> str | None:
        """Cancels at the end of the paid period (or the free week). Returns when access ends."""
        sub = await self.subscription(token)
        if sub.status == "canceled":
            raise BillingError(409, "ALREADY_CANCELED", "This subscription has already ended.")
        # Paused subscriptions can only be cancelled right away.
        when = "immediately" if sub.status == "paused" else "next_billing_period"
        data = await self._paddle(f"/subscriptions/{sub.id}/cancel", {"effective_from": when})
        change = data.get("scheduled_change") or {}
        ends: str | None = change.get("effective_at") or data.get("canceled_at")
        return ends

    async def keep(self, token: str) -> str | None:
        """Takes back a cancel that hasn't happened yet: the plan goes on as if it had never been
        cancelled. Returns when the next payment is taken."""
        sub = await self.subscription(token)
        if sub.status not in ("trialing", "active") or not sub.cancel_at_period_end:
            raise BillingError(409, "NOT_CANCELED", "This plan has no cancellation to take back.")
        data = await self._paddle(f"/subscriptions/{sub.id}", {"scheduled_change": None}, "PATCH")
        renews: str | None = data.get("next_billed_at")
        return renews

    async def cancel_repeat_trials(self, token: str) -> None:
        """Ends a second free week (public.repeat_trials) at once: it gives no access, so there is
        nothing to keep until its end, and nothing has been charged."""
        rows = await self._rows(
            token,
            "repeat_trials",
            {
                "select": "provider_subscription_id",
                "status": "in.(trialing,past_due,paused)",
                "activated_at": "is.null",
            },
        )
        if not rows:
            raise BillingError(404, "NO_SUBSCRIPTION", "There is nothing to cancel.")
        for row in rows:
            await self._paddle(
                f"/subscriptions/{row['provider_subscription_id']}/cancel",
                {"effective_from": "immediately"},
            )

    async def portal_url(self, token: str) -> str:
        """A signed-in link to Paddle's customer portal: card, invoices, plan, cancel."""
        sub = await self.subscription(token)
        if not sub.customer_id:
            raise BillingError(404, "NO_SUBSCRIPTION", "This account has no subscription.")
        data = await self._paddle(
            f"/customers/{sub.customer_id}/portal-sessions", {"subscription_ids": [sub.id]}
        )
        url = (data.get("urls") or {}).get("general", {}).get("overview")
        if not isinstance(url, str):
            raise BillingError(502, "PROVIDER_ERROR", "Paddle didn't return a portal link.")
        return url
