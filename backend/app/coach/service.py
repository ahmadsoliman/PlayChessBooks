# SPDX-License-Identifier: GPL-3.0-or-later
"""Ask Gemini for a coach answer, check it, and ask once more if it breaks a rule."""

from __future__ import annotations

import json
import logging
import time
from typing import TYPE_CHECKING, Any, Protocol

from app.coach.facts import Facts
from app.coach.models import CoachReply, CoachRequest, TextSegment
from app.coach.prompts import RETRY, SYSTEM, build_user_message
from app.coach.validate import Checked, check

if TYPE_CHECKING:
    from google.genai import types

log = logging.getLogger(__name__)

# About 8,000 input tokens at 4 characters a token (docs/ai-coach.md, "Cost").
MAX_INPUT_CHARS = 32_000
FALLBACK = "I couldn't explain this one reliably. The engine lines are the best guide here."


class CoachProviderError(Exception):
    """Gemini failed or answered nothing."""


class CoachModel(Protocol):
    async def generate(self, system: str, turns: list[tuple[str, str]]) -> str:
        """Answer the conversation `turns` ((role, text); role "user" or "model")."""
        ...


class GeminiCoachModel:
    """Gemini via google-genai, answering JSON {"paragraphs": [...]}. Paid tier only."""

    def __init__(
        self,
        api_key: str,
        model: str,
        temperature: float = 0.2,
        max_output_tokens: int = 600,
        thinking_level: str | None = "minimal",
    ) -> None:
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = model
        self.temperature = temperature
        self.max_output_tokens = max_output_tokens
        self.thinking_level = thinking_level

    def _thinking(self) -> types.ThinkingConfig | None:
        from google.genai import types

        if not self.thinking_level or self.thinking_level == "none":
            return None
        if self.model.startswith("gemini-2"):
            return (
                types.ThinkingConfig(thinking_budget=0)
                if self.thinking_level == "minimal"
                else None
            )
        return types.ThinkingConfig(thinking_level=types.ThinkingLevel(self.thinking_level.upper()))

    async def generate(self, system: str, turns: list[tuple[str, str]]) -> str:
        from google.genai import types

        schema = types.Schema(
            type=types.Type.OBJECT,
            properties={
                "paragraphs": types.Schema(
                    type=types.Type.ARRAY, items=types.Schema(type=types.Type.STRING)
                )
            },
            required=["paragraphs"],
        )
        contents = [
            types.Content(role=role, parts=[types.Part.from_text(text=text)])
            for role, text in turns
        ]
        start = time.monotonic()
        try:
            resp = await self.client.aio.models.generate_content(
                model=self.model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system,
                    temperature=self.temperature,
                    max_output_tokens=self.max_output_tokens,
                    response_mime_type="application/json",
                    response_schema=schema,
                    thinking_config=self._thinking(),
                ),
            )
        except Exception as e:  # noqa: BLE001 - the SDK raises many error types
            log.warning("Gemini coach failed: %r", e)
            raise CoachProviderError("The coach couldn't answer right now.") from e
        usage = getattr(resp, "usage_metadata", None)
        # Counts and time only: never the prompt or the answer (book text is copyrighted).
        log.info(
            "COACH_CALL model=%s in=%s out=%s thinking=%s ms=%d",
            self.model,
            getattr(usage, "prompt_token_count", None),
            getattr(usage, "candidates_token_count", None),
            getattr(usage, "thoughts_token_count", None),
            (time.monotonic() - start) * 1000,
        )
        if not resp.text:
            raise CoachProviderError("The coach gave no answer.")
        return resp.text


def parse_answer(text: str) -> list[str] | None:
    """The paragraphs of a JSON answer; None if it isn't one."""
    try:
        data: Any = json.loads(text)
    except ValueError:
        return None
    paras = data.get("paragraphs") if isinstance(data, dict) else None
    if not isinstance(paras, list) or not all(isinstance(p, str) for p in paras):
        return None
    out = [p.strip() for p in paras if p.strip()]
    return out or None


def conversation(req: CoachRequest, facts: Facts, max_chars: int) -> list[tuple[str, str]]:
    """The turns to send: the earlier conversation (oldest dropped first) and the facts."""
    user = build_user_message(req, facts, max_chars=max_chars - len(SYSTEM))
    history = [("user" if t.role == "user" else "model", t.text) for t in req.history]
    budget = max_chars - len(SYSTEM) - len(user)
    while history and sum(len(t) for _, t in history) > budget:
        history.pop(0)
    # Gemini wants the conversation to start with the user.
    while history and history[0][0] != "user":
        history.pop(0)
    return [*history, ("user", user)]


async def answer(
    req: CoachRequest, facts: Facts, model: CoachModel, max_chars: int = MAX_INPUT_CHARS
) -> CoachReply:
    """Ask, check, ask once more on a broken rule, then drop what still breaks one."""
    turns = conversation(req, facts, max_chars)
    first = await model.generate(SYSTEM, turns)
    paras = parse_answer(first)
    checked: Checked | None = check(req, facts, paras) if paras else None
    if checked is None or checked.problems:
        problems = (
            checked.problems[:12]
            if checked
            else ['The answer was not JSON of the form {"paragraphs": ["..."]}.']
        )
        log.info("COACH_RETRY kind=%s problems=%d", req.kind, len(problems))
        retry = RETRY.format(problems="\n".join(f"- {p}" for p in problems))
        second = await model.generate(SYSTEM, [*turns, ("model", first), ("user", retry)])
        paras2 = parse_answer(second)
        if paras2:
            checked = check(req, facts, paras2)
    if checked is None:
        return CoachReply(paragraphs=[[TextSegment(text=FALLBACK)]], dropped=0)
    kept, dropped = checked.kept()
    if dropped:
        log.info("COACH_DROPPED kind=%s sentences=%d", req.kind, dropped)
    if not kept:
        return CoachReply(paragraphs=[[TextSegment(text=FALLBACK)]], dropped=dropped)
    return CoachReply(paragraphs=kept, dropped=dropped)
