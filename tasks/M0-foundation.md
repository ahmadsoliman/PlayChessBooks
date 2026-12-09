# M0: Foundation

**Goal:** an empty but working monorepo with CI, the lesson schema shared by backend and frontend, and the sample fixture loading in a stub page.

**Done when:** `docker compose up` serves a stub frontend that loads `sample-25c` lesson JSON and prints the move tree; CI is green.

## Tasks

### Repo and licensing
- [x] **M0-01** Repo skeleton: `backend/`, `frontend/`, `models/`, `docs/`, `tasks/`, `fixtures-private/` (git-ignored). Move the PRD to `docs/PRD.md`.
- [x] **M0-02** `LICENSE` = GPL-3.0 full text. `README.md` with project pitch, license, "how to self-host" stub, third-party notices (Stockfish, chessground, python-chess, ChessQ = PolyForm Noncommercial optional download).
- [x] **M0-03** CLA: add `CLA.md` (Apache-style individual CLA, adapted) and the CLA Assistant GitHub Action (`contributor-assistant/github-action`) that asks first-time PR authors to sign by comment. Store signatures in a `cla-signatures` branch.
- [x] **M0-04** `CONTRIBUTING.md`: branch naming, task IDs, how to add a book style, fixture copyright rule. `CODE_OF_CONDUCT.md` (Contributor Covenant).
- [x] **M0-05** SPDX header `GPL-3.0-or-later` check in CI (a small script that fails on new source files without it).

### Backend skeleton
- [x] **M0-06** `backend/` with `uv init`, Python 3.12, `pyproject.toml`. Deps: fastapi, uvicorn[standard], pydantic, pydantic-settings, python-multipart, chess. Dev: pytest, pytest-asyncio, httpx, ruff, mypy.
- [x] **M0-07** App factory `app/main.py`, `GET /api/v1/health`, settings via `pydantic-settings` (`BOARD_READER`, `TEXT_READER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `MAX_UPLOAD_MB`, `RATE_LIMIT_PER_IP`, `TMP_DIR`).
- [x] **M0-08** Package layout: `app/api/`, `app/pipeline/{layout,board,side,text,parser,annotate}/`, `app/providers/`, `app/models/` (Pydantic schema), `tests/`.

### Lesson schema (single source of truth)
- [x] **M0-09** Pydantic models for `Lesson`, `MoveNode`, `TextBlock`, `Segment`, `BoardAnnotation`, `Group` exactly as PRD §8 (without `heroLine`). Include `schemaVersion: 1`.
- [x] **M0-10** Export JSON Schema from Pydantic (`model_json_schema`) to `docs/lesson.schema.json`; generate TypeScript types with `json-schema-to-typescript` into `frontend/src/types/lesson.ts`. CI fails if the generated file is out of date.
- [x] **M0-11** `pgn_to_lesson(pgn: str) -> Lesson` and `lesson_to_pgn(lesson) -> str` using python-chess (`chess.pgn.read_game`, comments → TextBlocks, NAGs kept, `starting_comment` → `preComment`). This lets the frontend milestones use fixtures before the pipeline exists, and gives the PGN export reference.
- [x] **M0-12** Fixture: `backend/tests/fixtures/bishop-vs-pawns.pgn` (the sample game's moves with comments written by us; the real transcription stays private) → `frontend/src/fixtures/sample-25c.lesson.json` via a `make fixtures` script. Round-trip test: PGN → Lesson → PGN gives the same moves, NAGs and comments.

### Frontend skeleton
- [x] **M0-13** `frontend/` with Vite 8 + React 19 + TypeScript 7, Tailwind 4, oxlint (the Vite template's linter, instead of ESLint), Prettier, Vitest, Playwright.
- [x] **M0-14** Stub page that loads the fixture lesson and prints the tree as indented text.

### Dev and CI
- [x] **M0-15** `docker-compose.yml`: `backend` (uvicorn), `frontend` (Vite dev server, later nginx). Dev proxy `/api` → backend.
- [x] **M0-16** GitHub Actions: backend (ruff, mypy, pytest), frontend (eslint, tsc, vitest), schema-drift check, SPDX check. Cache uv and npm.
- [x] **M0-17** Pre-commit hooks (ruff, prettier).

## Notes
- python-chess 2.0 requires Python ≥ 3.11. Its PGN reader keeps `starting_comment` on a variation's first node, which maps to `preComment`.
- Keep the schema in Pydantic and generate TS from it, never the other way round, so there is one source of truth.
