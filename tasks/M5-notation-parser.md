# M5: Notation parser, validation and the extract API

**Goal:** normalized text + start position → validated move tree (Lesson JSON), served by `POST /api/v1/extract`.

**Done when:** sample image → lesson whose PGN equals `sample-25c.pgn` (moves, NAGs, comment placement), and the whole request takes ≤ 60 s on the reference server.

## Research notes
- Build the tree with python-chess 2.0 (`chess.pgn.GameNode.add_variation`, `starting_comment` for pre-comments, `nags`), then convert with M0-11 `pgn_to_lesson` logic. Legality via `board.parse_san` (raises `IllegalMoveError` / `AmbiguousMoveError`).
- Parser rules are in PRD §7.5. They are deterministic; no LLM.

## Tasks

### Tokenizer
- [x] **M5-01** Tokens: `MOVE_NUMBER` (`5`, `5.`, `5...`), `SAN` (pieces, captures, promotions `e8=Q`/`e8Q`, castling, check/mate), `NAG` (`!`, `?`, `!!`, `??`, `!?`, `?!`, `+-`, `-+`, `±`, `∓`, `+=`/`⩲`, `=+`/`⩱`, `=`, `∞`), `RESULT`, `(`, `)`, `TEXT`, `PARA_BREAK`, each with `bold`.
- [x] **M5-02** Distinguish SAN from ordinary words (`a`, `Be` in "Black must not delay" etc.): SAN only when it matches the strict regex and either follows a move number, follows another SAN in a run, or starts with `...`. Tests for false positives in the sample text.

### Tree builder
- [x] **M5-03** Main line from bold move tokens.
- [x] **M5-04** Numbered runs in commentary → variations, anchored per PRD §7.5 rule 3 (search current line, then earlier lines, nearest first; first legal candidate wins).
- [x] **M5-05** Parentheses → nested variations relative to the enclosing run.
- [x] **M5-06** "and"/"or"/";" between runs with the same move number → sibling variations.
- [x] **M5-07** Unnumbered references stay as `moveRef`/`squareRef` segments in the comment (resolved in M6).
- [x] **M5-08** Text placement rules (pre-comment, trailing comment, between-move comment, intro) and NAG attachment.
- [x] **M5-09** Headers from the caption: "White – Black" line → `White`/`Black`; italic "Place Year" line → `Event`/`Date`; diagram label → `source.diagramLabel`. Result token → `Result`.
- [x] **M5-10** Errors with detail: `ILLEGAL_MOVE` (move, parent line, sentence), `VARIATION_UNANCHORED`, `TEXT_UNREADABLE` (no moves found).
- [x] **M5-11** Golden test: normalized text of the sample (hand-written, private) → PGN equal to fixture. Plus ~30 small public cases, one per rule and per edge case (e.g. `5 h6+ Kh7 and 5 f6+ Kh7 also draw`).

### Extract API and jobs
- [x] **M5-12** `POST /api/v1/extract` (multipart): size limit, content sniffing (Pillow open, allowed formats JPG/PNG/WebP/HEIC via `pillow-heif`), save to `TMP_DIR` (tmpfs in compose), create job, return `202 {jobId}`.
- [x] **M5-13** In-process job runner (`asyncio` task + a small thread pool for CPU work). Steps: layout → board → text → parse → annotate (M6). Progress `step` updated for the UI.
- [x] **M5-14** `GET /api/v1/jobs/{id}` (poll) and optional SSE stream. Results kept 10 min in memory, then dropped.
- [x] **M5-15** Image deletion in `finally` + background sweeper deleting files older than 10 min. Test that the temp dir is empty after success, failure and timeout.
- [x] **M5-16** Partial result: board read but text failed → `status: error` with `partial: {startFen}` so the frontend can open the board in Explore (PRD §5.1).
- [x] **M5-17** Rate limiting per IP (in-memory token bucket; Redis later). No image/text in logs.
- [x] **M5-18** `GET /api/v1/styles` returns `["figurine-wb"]`. `BookStyle` plugin protocol (PRD §17) with the one implementation.
- [ ] **M5-19** End-to-end timing test on the reference server; must be ≤ 60 s.

## Status notes
- Parser: `app/notation/` (tokens.py, tree.py). Public golden test: `tests/fixtures/bishop-vs-pawns.md` → `bishop-vs-pawns.pgn`. The private test runs when `fixtures-private/sample-25c.md` (the book text, transcribed) sits next to `sample-25c.pgn`.
- Jobs: `app/jobs.py` (in-memory store, 2 concurrent jobs, timeout `JOB_TIMEOUT_S`, upload deleted in `finally`, sweeper every 60 s). Polling only; SSE was optional and is left out.
- Errors carry `partial.startFen` once the board is read, so the app can open it in Explore.
- The Gemini retry on parse failure (M4-07) lives in `app/pipeline/run.py`.
- M5-19 (timing on the reference server) needs the real models: run it locally.
