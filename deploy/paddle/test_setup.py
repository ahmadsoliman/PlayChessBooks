# SPDX-License-Identifier: GPL-3.0-or-later
"""python3 deploy/paddle/test_setup.py: setup.py against a stand-in for Paddle's API."""

from __future__ import annotations

import contextlib
import io
import unittest
from typing import Any

import setup


class FakePaddle(setup.Paddle):
    def __init__(self, prices: list[dict[str, Any]]) -> None:
        super().__init__("sandbox", "key", False)
        self.prices = prices

    def call(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        kind = path.split("?")[0].strip("/").split("/")
        if method == "GET":
            if kind[0] == "products":
                return [{"id": "pro_1", "name": setup.PLAN["product"]["name"]}]
            return self.prices if kind[0] == "prices" else []
        if kind[0] != "prices":
            return {"id": f"{kind[0]}_1"}
        if method == "PATCH":
            price = next(x for x in self.prices if x["id"] == kind[1])
            price.update(body or {})
            return price
        price = {"id": f"pri_new{len(self.prices)}", **(body or {})}
        self.prices.append(price)
        return price


def run(p: FakePaddle) -> dict[str, str]:
    with contextlib.redirect_stdout(io.StringIO()):
        return setup.setup(p, "https://ref.supabase.co")


class Prices(unittest.TestCase):
    def test_adds_the_prices_without_a_free_week_and_leaves_the_others(self) -> None:
        week = {"interval": "day", "frequency": 7}
        p = FakePaddle(  # as they are in Paddle before this change
            [
                {
                    "id": f"pri_{i}",
                    "trial_period": week,
                    "billing_cycle": {"interval": i, "frequency": 1},
                    "custom_data": {"interval": i},
                }
                for i in ("month", "year")
            ]
        )
        first = run(p)
        self.assertEqual((first["price_month"], first["price_year"]), ("pri_month", "pri_year"))
        self.assertEqual(len(p.prices), 4)
        self.assertEqual(run(p), first)  # again: updates the same four
        self.assertEqual(len(p.prices), 4)
        by_id = {x["id"]: x for x in p.prices}
        for i in ("month", "year"):
            trial, none = by_id[first[f"price_{i}"]], by_id[first[f"price_{i}_no_trial"]]
            self.assertEqual(trial["trial_period"], week)
            self.assertIsNone(none["trial_period"])
            for same in ("unit_price", "unit_price_overrides", "tax_mode", "name"):
                self.assertEqual(trial[same], none[same])
            self.assertEqual(trial["billing_cycle"], none["billing_cycle"])


if __name__ == "__main__":
    unittest.main()
