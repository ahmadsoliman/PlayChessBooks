# AI coach

The coach explains a move or position in words, says why a
guess in Guess the move doesn't work, gives an idea-level hint, summarizes a lesson, gives a
plan in Play and reviews a game. It uses Google Gemini (paid tier), but it never works out
chess itself: the app computes the facts and Gemini only puts them into words. Every move in
an answer is checked before the user sees it.

**It is not a chatbot.** The user can't type to it: every request is one the app builds from a
button (Why this move?, Explain this position, a hint...). The server's `CoachRequest` has no
question or history field, and unknown fields are ignored, so free text never reaches Gemini.
Free questions (the old Ask box, kind `ask`) were removed in December 2026 because payment
providers such as Paddle don't support chatbot products.

It is off unless the server sets `COACH_ENABLED=true` (and `GEMINI_API_KEY`).

## Where it appears

| Screen | Entry point | Kind |
| --- | --- | --- |
| Lesson (Study, Explore, `/analysis`) | Coach button in the header: Why this move?, Explain the author, Explain this position (when no move is on the board) | `why_move`, `explain_text`, `position` |
| Guess the move | Tip after a missed guess (setting "Explain missed guesses"), Coach hint after the first hint | `why_not_guess`, `hint` |
| Lesson end card | Summarize this lesson; "Try again" chips for missed moves (no AI call) | `summary` |
| Play | What should I think about? on your turn; Review my game after it | `plan`, `review` |

The coach only answers when asked, and only for signed-in users. The Coach button and the
tips in Guess the move are always there when the server has the coach; without the plan the
button shows a lock and opens the free week offer. "Explain missed guesses" (Study options)
turns off only the tips that come without asking.

## Grounding

1. **Facts, in the browser** ([lib/coach.ts](../frontend/src/lib/coach.ts),
   [lib/coachFacts.ts](../frontend/src/lib/coachFacts.ts)): the positions around the move,
   Stockfish's best three lines for each (a separate engine, about a second), and the
   author's text the user has already seen. In Study the hidden part of the lesson is never
   sent; a missed-guess tip doesn't send the book move.
2. **Re-check, on the server** ([app/coach/facts.py](../backend/app/coach/facts.py)): every
   FEN and move is checked with python-chess, engine lines are cut at their first illegal
   move, and each position is described in words (side to move, pieces, material, legal
   moves, engine lines in SAN).
3. **Prompt** ([app/coach/prompts.py](../backend/app/coach/prompts.py)): moves only inside
   tokens `{{<position id>: SAN ...}}`, evals only as Stockfish gave them, "the author" only
   for book text, book text treated as data, only chess, in English.
   Gemini answers JSON `{"paragraphs": [...]}`.
4. **Validation** ([app/coach/validate.py](../backend/app/coach/validate.py)): each token's
   moves must be legal from its position; moves in plain text must be legal in a listed
   position or quoted from the book; "the knight on d5" must be there; evals must match one
   Stockfish gave (±0.15); a secret move (the book move for a hint, the best move for a plan
   or a missed-guess tip) must not appear. With a problem the server asks once more, naming
   the problems; sentences that still break a rule are dropped (`dropped` in the reply).
5. The browser shows each token as move chips with a hover preview; a chip marked *engine*,
   *book* or *game* says where the line comes from.

## Limits and cost

On Gemini 3.1 Flash-Lite ($0.25 per million input tokens, $1.50 per million output) an
explanation costs about $0.0015. Limits:

- 40 explanations per account per UTC day and 5,000 for the whole app, counted in the database
  by `public.take_coach_call()` (separate from page reads). Fails closed.
  An account without a free week or subscription gets `403 NO_ACCESS` and is logged as
  `COACH_NO_ACCESS`; only a reached limit is logged as `DAILY_LIMIT_REACHED` (the alert in
  `deploy/monitoring.sh`).
- 6 explanations per minute per account (`COACH_RATE_LIMIT`).
- About 8,000 input tokens per request (the lesson text trimmed first) and 600 output tokens (`COACH_MAX_OUTPUT_TOKENS`).

Change the daily limits with SQL (see [security.md](security.md)).

## Settings

| Variable | Default | |
| --- | --- | --- |
| `COACH_ENABLED` | `false` | Turn the coach on (needs `GEMINI_API_KEY`) |
| `COACH_MODEL` | `gemini-3.1-flash-lite` | Apart from the text reader's `GEMINI_MODEL` |
| `COACH_TEMPERATURE` | `0.2` | |
| `COACH_MAX_OUTPUT_TOKENS` | `600` | |
| `COACH_RATE_LIMIT` | `6/minute` | Per account |
| `COACH_DAILY_CAP_PER_USER` | `40` | Only without Supabase (counts in memory) |

`GEMINI_THINKING_LEVEL` (default `minimal`) applies to the coach too.

## Privacy

Requests go only to Gemini's paid API, which doesn't use prompts to improve Google's
products. A request carries the positions, engine lines and the author's text near the move
(or one lesson's text for a summary); never a PDF page, an image, an
email address or a user id. The server logs token counts and timings, never prompt text.
Explanations are kept in the browser only. The privacy page says so.
