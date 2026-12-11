# Changelog

## 1.0.0 (unreleased)

First feature-complete version (milestones M0 to M7 of the [PRD](docs/PRD.md)).

- **Study mode:** the author's lines as a move tree, text revealed as you reach it, fork cards at variations, breadcrumbs, key moments, guess the move, auto-play, NAG badges on the board.
- **The author's ideas on the board:** threats, plans, prevented moves, targets, good and bad moves from the comments, drawn only when the position proves them.
- **Explore** your own moves off the book, and **Play vs computer** (Stockfish in the browser) from any position, as either side, with an optional evaluation bar and best-move arrows.
- **Import:** photo of a book page → board recognition (ChessQ), text reading (local OCR model, Gemini fallback), deterministic notation parser with clear errors, and "Open the board in Explore" when only the board was read.
- **Board editor** (`/board`): set up a position by hand, from a FEN or from a board photo, with legality checks, then analyse it or play it. The same editor reviews the board of every imported page before the text is read.
- **Landing page** at `/` with animated demos of a book page coming alive, guess the move, play vs computer and the board editor. The library moved to `/library`, and the installed app opens there.
- **Library** in the browser: groups, rename, move, delete, Copy PGN, backup export and import.
- **PWA:** installable, mobile friendly.
- **PDF books** (`/book/:id`): open a whole PDF in the browser, lessons on each page get a border (diagram + the text under it, across columns and pages), then **Turn into a lesson** (review the board, then Study) or **Just load the position** (review, then Explore). Text comes from the PDF's own text layer when it has one, so OCR is skipped. Borders can be adjusted, removed or drawn by hand; books live in the library as groups.
- **Accounts (Supabase):** sign up and sign in to use the app (the landing and about pages stay open). Each user's lessons, groups, PDF books, bookmarks, reading positions and the PDFs they keep are saved in their account, guarded by Row Level Security; the backend accepts page reads only with a signed-in user's token, and rate limits count per account. A library saved in the browser before accounts can be moved into the account in one click. See [docs/accounts.md](docs/accounts.md).
- **Self-hosting:** production Docker Compose with Caddy (HTTPS), the backend and the OCR model.
- **Audit fixes:** the PDF screen says which pages are sent to the server; the app asks the browser to keep the library, and tells iPhone Safari users how to keep it; reading a page survives a short network drop; iPhone HEIC photos are read on the server; checking the board no longer uses up the lesson limit (`BOARD_RATE_LIMIT_PER_IP`); the production OCR model is kept across restarts and the backend waits for it; darker small text in the light theme (WCAG AA); screens load on demand and Stockfish is cached only once a lesson uses it.
- **More audit fixes:** share a lesson as a link (moves and variations, never the book's text); the library has search and "Continue where you left off", and each lesson opens where it was left; the board check reads the W/B marker from the letter's shape instead of waiting for the OCR model; Gemini is capped per client too (`GEMINI_DAILY_CAP_PER_IP`); reading metrics at `/api/v1/metrics` (`METRICS_TOKEN`) and one JSON log line per read; Content-Security-Policy and HSTS headers; link previews (`SITE_URL`); the OCR model can be left out for a Gemini-only public instance (`COMPOSE_PROFILES`); `bench_pages` reports the whole reading per page; iPhone (WebKit) end-to-end tests; a release checklist for v1.0.0.
