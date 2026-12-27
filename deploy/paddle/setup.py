#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes a Paddle account (sandbox or live) match deploy/paddle/plan.json (docs/billing.md).

    PADDLE_API_KEY=... python3 deploy/paddle/setup.py --env sandbox|production \
        --supabase-url https://<ref>.supabase.co [--dry-run]

Creates or updates, by name, so it can run again safely:
- the product, and its monthly and yearly prices, each with the free week and without it (for
  readers who have had theirs), tax included, with the country prices,
- the notification destination for the Supabase Edge Function billing-webhook,
- a client-side token for Paddle.js.

At the end it prints the IDs and the settings to copy into Cloudflare, Supabase and Cloud Run.
It never prints secrets: copy the webhook's secret key from Paddle > Developer tools >
Notifications (destination > Edit) straight into Supabase.

Paddle has no API for the default payment link or for approving the site's domain: set those
in the dashboard (Checkout > Checkout settings).

Needs only Python's standard library. Behind a proxy with its own CA, set SSL_CERT_FILE.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

API = {"sandbox": "https://sandbox-api.paddle.com", "production": "https://api.paddle.com"}
PLAN = json.loads((Path(__file__).parent / "plan.json").read_text())
INTERVALS = ("month", "year")


class Paddle:
    def __init__(self, env: str, key: str, dry_run: bool) -> None:
        self.base = API[env]
        self.key = key
        self.dry_run = dry_run

    def call(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        if self.dry_run and method != "GET":
            print(f"  (dry run) {method} {path} {json.dumps(body)[:200]}")
            parts = path.split("?")[0].strip("/").split("/")
            return {"id": parts[1] if method == "PATCH" else f"<new {parts[0]}>"}
        req = urllib.request.Request(
            self.base + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())["data"]
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")
            sys.exit(f"Paddle {method} {path} answered {e.code}: {detail[:800]}")

    def all(self, path: str) -> list[dict[str, Any]]:
        sep = "&" if "?" in path else "?"
        items: list[dict[str, Any]] = []
        after = ""
        while True:
            page = self.call("GET", f"{path}{sep}per_page=200{after}")
            items += page
            if len(page) < 200:
                return items
            after = f"&after={page[-1]['id']}"


def overrides(interval: str) -> list[dict[str, Any]]:
    return [
        {
            "country_codes": tier["countries"],
            "unit_price": {"amount": tier[interval], "currency_code": tier["currency"]},
        }
        for tier in PLAN["tiers"]
    ]


def price_body(interval: str, free_week: bool) -> dict[str, Any]:
    """A price as Paddle should have it. With and without the free week: the same amounts."""
    amount, currency = PLAN["prices"][interval]["base"]
    if free_week:
        name = description = PLAN["prices"][interval]["name"]
        trial = {"interval": "day", "frequency": PLAN["trial_days"]}
    else:
        name = PLAN["prices_without_free_week"][interval]["name"]
        description = PLAN["prices_without_free_week"][interval]["description"]
        trial = None
    return {
        "description": description,  # for us, in the dashboard
        "name": name,  # what the reader sees at checkout
        "unit_price": {"amount": amount, "currency_code": currency},
        "unit_price_overrides": overrides(interval),
        "trial_period": trial,
        "tax_mode": "internal",
        "quantity": {"minimum": 1, "maximum": 1},
        "custom_data": {"interval": interval, "free_week": "yes" if free_week else "no"},
    }


def find_price(
    existing: list[dict[str, Any]], interval: str, free_week: bool
) -> dict[str, Any] | None:
    """The price to update. Prices made before there were two of each don't say free_week: they
    are told apart by their trial, so one is never turned into the other."""

    def matches(x: dict[str, Any]) -> bool:
        data = x.get("custom_data") or {}
        has = data.get("free_week") or ("yes" if x.get("trial_period") else "no")
        cycle = (x.get("billing_cycle") or {}).get("interval") or data.get("interval")
        return cycle == interval and has == ("yes" if free_week else "no")

    return next((x for x in existing if matches(x)), None)


def check_plan() -> None:
    """Each country in one tier only, and no tier more than 50% below the base price (a cent of
    rounding allowed: $2.49 against $4.99)."""
    seen: dict[str, str] = {}
    for tier in PLAN["tiers"]:
        for cc in tier["countries"]:
            if cc in seen:
                sys.exit(f"plan.json: {cc} is in both '{seen[cc]}' and '{tier['name']}'")
            seen[cc] = tier["name"]
        for interval in INTERVALS:
            base = int(PLAN["prices"][interval]["base"][0])
            if tier["currency"] == "USD" and int(tier[interval]) * 2 < base - 2:
                sys.exit(f"plan.json: '{tier['name']}' {interval} is more than 50% off")


def setup(p: Paddle, supabase_url: str) -> dict[str, str]:
    out: dict[str, str] = {}
    spec = PLAN["product"]

    print("Product")
    product = next((x for x in p.all("/products?status=active") if x["name"] == spec["name"]), None)
    body = {**spec, "custom_data": {"app": "playchessbooks"}}
    if product:
        product = p.call("PATCH", f"/products/{product['id']}", body)
        print(f"  updated {product['id']}")
    else:
        product = p.call("POST", "/products", body)
        print(f"  created {product['id']}")
    out["product"] = product["id"]

    print("Prices")
    existing = (
        []
        if product["id"].startswith("<")
        else p.all(f"/prices?product_id={product['id']}&status=active")
    )
    for free_week in (True, False):
        for interval in INTERVALS:
            key = f"price_{interval}" if free_week else f"price_{interval}_no_trial"
            label = interval if free_week else f"{interval}, no free week"
            body = price_body(interval, free_week)
            price = find_price(existing, interval, free_week)
            if price:
                # Paddle keeps a price's billing cycle for good; everything else can change.
                price = p.call("PATCH", f"/prices/{price['id']}", body)
                print(f"  {label}: updated {price['id']}")
            else:
                body["product_id"] = product["id"]
                body["billing_cycle"] = {"interval": interval, "frequency": 1}
                price = p.call("POST", "/prices", body)
                print(f"  {label}: created {price['id']}")
            out[key] = price["id"]

    print("Webhook")
    hook = PLAN["webhook"]
    url = supabase_url.rstrip("/") + hook["path"]
    dest = next((x for x in p.all("/notification-settings") if x["destination"] == url), None)
    body = {
        "description": hook["description"],
        "destination": url,
        "subscribed_events": hook["events"],
        "active": True,
        "api_version": 1,
        "include_sensitive_fields": False,
    }
    if dest:
        dest = p.call("PATCH", f"/notification-settings/{dest['id']}", body)
        print(f"  updated {dest['id']}")
    else:
        body["type"] = "url"
        body["traffic_source"] = "all"
        body.pop("active")
        dest = p.call("POST", "/notification-settings", body)
        print(f"  created {dest['id']}: copy its secret key into Supabase (see below)")
    out["notification_setting"] = dest["id"]

    print("Client-side token")
    want = PLAN["client_token"]
    token = next(
        (x for x in p.all("/client-tokens?status=active") if x["name"].startswith(want["name"])),
        None,
    )
    if token:
        print(f"  kept {token['id']}")
    else:
        token = p.call("POST", "/client-tokens", want)
        print(f"  created {token['id']}")
    out["client_token_id"] = token["id"]
    out["client_token"] = token.get("token", "<from the dashboard>")
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--env", choices=sorted(API), required=True)
    ap.add_argument("--supabase-url", required=True, help="https://<ref>.supabase.co")
    ap.add_argument("--dry-run", action="store_true", help="read only; show what would change")
    args = ap.parse_args()
    key = os.environ.get("PADDLE_API_KEY")
    if not key:
        sys.exit("Set PADDLE_API_KEY (Paddle > Developer tools > Authentication).")
    check_plan()
    ids = setup(Paddle(args.env, key, args.dry_run), args.supabase_url)

    print(
        f"""
Done. Now:
- Cloudflare build variables, then rebuild:
    VITE_PADDLE_ENV={args.env}
    VITE_PADDLE_CLIENT_TOKEN={ids["client_token"]}   (public, safe in the site)
    VITE_PADDLE_PRICE_MONTH={ids["price_month"]}
    VITE_PADDLE_PRICE_YEAR={ids["price_year"]}
    VITE_PADDLE_PRICE_MONTH_NO_TRIAL={ids["price_month_no_trial"]}
    VITE_PADDLE_PRICE_YEAR_NO_TRIAL={ids["price_year_no_trial"]}
- Supabase > Edge Functions > Secrets: PADDLE_WEBHOOK_SECRET = the secret key of notification
  destination {ids["notification_setting"]}, and PADDLE_API_KEY + PADDLE_ENV={args.env}.
- Cloud Run: the API key in secret paddle-api-key, and PADDLE_ENV={args.env}.
- Paddle dashboard: default payment link {PLAN["default_payment_link"]}, and the domain approved."""
    )


if __name__ == "__main__":
    main()
