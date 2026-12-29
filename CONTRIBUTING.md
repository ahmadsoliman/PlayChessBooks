# Contributing to PlayChessBooks

Thanks for helping! Please read this first.

## Before your first pull request
- Sign the [CLA](CLA.md). The CLA bot asks you on your first pull request; reply with the sentence it gives you. Maintainers: the CLA workflow needs a repository Actions policy, see [docs/cla-workflow.md](docs/cla-workflow.md).
- Read the [PRD](docs/PRD.md) and pick a task from [tasks/](tasks/README.md).

## Workflow
- One task per pull request. Use the task ID in the branch (`m1-07-fork-card`) and the PR title (`M1-07: Fork card`).
- Tick the task's checkbox in `tasks/` in the same PR.
- CI must be green: lint, type check, unit tests, schema/fixture drift, SPDX headers.

## Development
```sh
# backend
cd backend && uv sync && uv run uvicorn app.main:app --reload
# frontend
cd frontend && npm install && npm run dev
# the local text reader (OCR model) the backend calls at http://localhost:8080
docker compose up ocr
# or all of it
docker compose up
```

- Every source file starts with `SPDX-License-Identifier: GPL-3.0-or-later`.
- The lesson schema lives in `backend/app/models/lesson.py`. After changing it run `make schema` (regenerates `docs/lesson.schema.json`, `frontend/src/types/lesson.ts` and the fixtures).

## Fixtures and copyright
Book pages and their text are copyrighted. Never commit real book images or transcriptions of a book's prose. Put them in `fixtures-private/` (git-ignored). Public fixtures use game moves (facts) with comments written by us, synthetic pages we render, or pages of out-of-copyright books (`backend/tests/fixtures/public-domain/`). The one place for a whole book's text is `backend/books/`, for books whose copyright has ended everywhere its README names.

## Adding a book style
See PRD §17. A new style needs a `BookStyle` implementation, a public synthetic fixture page and its expected PGN.
