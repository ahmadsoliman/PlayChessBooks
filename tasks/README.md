# PlayChessBooks: implementation tasks

These files are the build plan for the [PRD](../docs/PRD.md). There is one file per milestone. Work through them in order. M1 and M2 (frontend) only need the hand-made fixture, so they can be built before the AI pipeline (M3–M5) exists.

| File | Milestone | Depends on |
|---|---|---|
| [M0-foundation.md](M0-foundation.md) | Repo, tooling, CI, lesson schema, fixtures | none |
| [M1-lesson-screen.md](M1-lesson-screen.md) | Board, Explore and Study modes from fixture JSON | M0 |
| [M2-engine-and-play.md](M2-engine-and-play.md) | Stockfish WASM, eval bar, best-2 arrows, Play vs computer | M1 |
| [M3-board-recognition.md](M3-board-recognition.md) | Layout split, board → FEN (ChessQ Nano), side to move | M0 |
| [M4-text-reading.md](M4-text-reading.md) | Local OCR model, Gemini fallback, benchmark | M0 |
| [M5-notation-parser.md](M5-notation-parser.md) | Normalized text → move tree, validation, extract API | M3, M4 |
| [M6-author-ideas.md](M6-author-ideas.md) | Arrows and highlights from comments | M5 |
| [M7-library-and-release.md](M7-library-and-release.md) | Import flow, library, groups, export, PWA, deploy | M1–M6 |
| [M9-board-editor.md](M9-board-editor.md) | Board editor page and position review in the import flow | M3, M7 |
| [M10-landing-page.md](M10-landing-page.md) | Landing page with animated feature demos | M7, M9 |
| [M11-pdf-book-import.md](M11-pdf-book-import.md) | Whole-book PDF viewer with lesson outlines; shared import pipeline for photos and PDF regions | M9, M10 |
| [M12-library-editor-analysis.md](M12-library-editor-analysis.md) | Library sorting and collapsing, header tools, saved passwords, board photo camera and crop, drag from trays, Explore variations and Copy PGN, analysis board, full games, graded computer levels | M9–M11 |

## Conventions

- `[ ]` not started, `[~]` in progress, `[x]` done. Update the checkbox in the same PR that does the work.
- Each task should fit in one PR. Task IDs (e.g. `M1-07`) go in branch names and PR titles: `m1-07-fork-card`.
- Every PR keeps CI green: lint, type check, unit tests.
- Versions below were checked on 2026-12-09. Re-check before pinning if a milestone starts much later.

## Pinned stack (checked 2026-12-09)

| Area | Package | Version | License |
|---|---|---|---|
| Python | CPython | 3.12 | |
| Python tooling | uv / ruff / pytest | 0.13 / 0.17 / 9.2 | MIT/Apache |
| API | fastapi / uvicorn / pydantic / python-multipart | 0.166 / 0.56 / 2.14 / 0.0.34 | MIT/BSD |
| Chess (backend) | chess (python-chess) | 2.0.0 | GPL-3.0 |
| Imaging | opencv-python-headless / pillow | 5.1 / 13.0 | Apache-2.0 / MIT-CMU |
| Inference | onnxruntime | 1.32 | MIT |
| Gemini | google-genai | 3.8 | Apache-2.0 |
| Frontend | react / vite / typescript | 19.3 / 8.4 / 5.x | MIT |
| Board | @lichess-org/chessground | 10.5 | GPL-3.0 |
| Rules | chess.js | 1.4 | BSD-2 |
| Engine | stockfish (nmrugg stockfish.js, Stockfish 19) | 19.0.1 | GPL-3.0 |
| State | zustand | 5.1 | MIT |
| Storage | dexie | 4.4 | Apache-2.0 |
| Styling | tailwindcss | 4.3 | MIT |
| PWA | vite-plugin-pwa | 2.0 | MIT |
| Tests | vitest / @playwright/test | 5.1 / 1.65 | MIT / Apache-2.0 |
| PDF (M11, checked 2026-12-10) | pdfjs-dist | 6.5.438 | Apache-2.0 |

Do **not** use `@lichess-org/stockfish-web` or `lila-stockfish-web`: they are AGPL-3.0, which would force publishing server code. For the same reason do not use PyMuPDF (AGPL-3.0); use `pypdfium2` (Apache-2.0 / BSD-3) if PDFs ever need to be read on the server.

## Copyright rule for fixtures

Book pages and their text are copyrighted. Real book images and full transcriptions go in `fixtures-private/` (git-ignored, shared privately). The public repo only holds:
- synthetic pages rendered by our own generator (M3/M4), and
- short PGN fixtures where the author's comments are kept brief enough for testing, and
- pages of out-of-copyright books, free in the US, the EU and Egypt (`backend/tests/fixtures/public-domain/`, sources in its README).
