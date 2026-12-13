# PlayChessBooks

Turn a photo of a chess book page into an interactive lesson: the diagram becomes a live board, the author's moves and variations become a navigable tree, and the author's notes appear at the right moment. Then play the position against Stockfish.

Features: a landing page at `/`, import a book page (with a check of the board before the text is read), Study, Explore, Play vs computer, a board editor to set up any position, and a library in the browser (`/library`).

Status: v1 feature complete; the reading models still need benchmarking on real pages. What is left before v1.0.0 is in the [release checklist](docs/release-checklist.md). See the [PRD](docs/PRD.md), [how the app works](docs/architecture.md), the [implementation tasks](tasks/README.md) and the [changelog](CHANGELOG.md).

## Run it locally

You need an account to use the app ([docs/accounts.md](docs/accounts.md)): copy the Supabase
settings first.

```sh
cp .env.example .env                    # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (docker compose)
cp .env.example backend/.env            # the same, for uvicorn
cp frontend/.env.example frontend/.env  # VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
```

```sh
docker compose up --build
# frontend: http://localhost:5173  API: http://localhost:8000/api/v1/health
```

Or without Docker:

```sh
cd backend && uv sync && uv run uvicorn app.main:app --reload
cd frontend && npm install && npm run dev
docker compose up ocr   # the local text reader, on http://localhost:8080
```

On a Mac, the text reader is much faster run natively, on the GPU, than in Docker, which has
no GPU and keeps a 4 GB VM in memory. On an 8 GB Mac the Docker VM swaps, and a page can take
minutes and time out ("The local text reader failed"). Run it natively instead (same port, so
the backend finds it):

```sh
brew install llama.cpp
llama-server -hf noctrex/LightOnOCR-2-1B-GGUF:Q8_0 --port 8080 --ctx-size 8192 --temp 0 --parallel 1 --cache-ram 0
```

`make check` runs every linter and test. `make schema` regenerates the JSON Schema, TypeScript types and fixtures after a change to `backend/app/models/lesson.py`.

## Self-hosting

**Hardware:** 4 vCPU and 8 GB RAM, no GPU. A page takes up to about a minute with the local models.

```sh
git clone https://github.com/ahmadsoliman/PlayChessBooks && cd PlayChessBooks
cp .env.example .env            # set DOMAIN for HTTPS; see the comments in the file
docker compose -f docker-compose.prod.yml build
# Board model (ChessQ Nano, non-commercial license, see below):
docker compose -f docker-compose.prod.yml run --rm --no-deps --user root backend python -m scripts.fetch_models
docker compose -f docker-compose.prod.yml up -d
```

- **Web:** Caddy serves the app, proxies `/api` and gets HTTPS certificates when `DOMAIN` is a real host name.
- **OCR:** the `ocr` service runs a small OCR vision model with llama.cpp; the first start downloads it (`OCR_HF_MODEL`).
- **Gemini:** optional. With `GEMINI_API_KEY` set and `LLM_FALLBACK=gemini`, a page whose text can't be read (the main reader fails, or some moves can't be played) is read again with Gemini, and when neither reading is clean the two are combined move by move, keeping whichever version of each move python-chess can play. Use a paid API key. Set `LLM_FALLBACK=none` to never send images to Google. `GEMINI_DAILY_CAP` limits calls per day for the instance, `GEMINI_DAILY_CAP_PER_IP` (default 100) for each client.
- **A public instance:** one CPU server reads about one page a minute with the local OCR model, which is fine for a few users but not for a public site. Set `TEXT_READER=gemini` to read pages with Gemini Flash-Lite in a few seconds for a fraction of a cent each, and leave `COMPOSE_PROFILES` empty so the OCR model isn't started. PDFs with their own text layer skip the text reader either way. Say in your privacy policy that page images go to Google.
- **LlamaParse:** `TEXT_READER=llamaparse` reads pages with LlamaParse (LlamaIndex Cloud) using `LLAMA_CLOUD_API_KEY`; `LLAMAPARSE_TIER` (default `agentic`, 10 credits a page) and `LLAMAPARSE_DAILY_CAP` set cost and limits. Page images go to LlamaIndex; each job is deleted there once read.
- **Paid-read limits with accounts:** signed-in users' LlamaParse and Gemini reads are counted in Supabase (`public.take_paid_read`), so the daily limits survive restarts. The numbers are in the `private.limits` table (40 reads per account, 300 LlamaParse pages and 2000 Gemini calls for the whole app, per UTC day); change them with an `update`. `PAID_READ_BUDGET=memory` counts in memory instead (`GEMINI_DAILY_CAP_PER_IP`).
- **Hosted (Cloudflare Pages + Cloud Run):** no server to run; free tiers cover a small private instance. Every step is in [docs/deploy.md](docs/deploy.md).
- **Monitoring:** set `METRICS_TOKEN` and scrape `GET /api/v1/metrics` with `Authorization: Bearer <token>` (Prometheus text): reads by text source, reading notes per lesson, seconds per step, error codes, how the W/B marker was read. Each read is also logged as one JSON line (`docker compose logs backend`). No images, text or IP addresses are recorded.
- **Limits:** `RATE_LIMIT_PER_IP` (lessons read, default 20 per hour), `BOARD_RATE_LIMIT_PER_IP` (board checks before a lesson is read, default 60 per hour), `REGIONS_RATE_LIMIT_PER_IP` (finding lessons on PDF book pages, default 600 pages per hour), `MAX_UPLOAD_MB`, `JOB_TIMEOUT_S`.
- **Privacy:** uploads live in a RAM-only `tmpfs` and are deleted as soon as a page is read. A PDF book stays in the browser unless the user keeps it in their account (Supabase Storage); the server only gets page images to find lessons and the crop of the lesson being read. Lessons, books and kept PDFs are stored in each user's Supabase account, readable only by them, and users can delete their account from `/account`. LlamaParse jobs are deleted once read. The app's `/privacy` and `/terms` pages describe the hosted setup in docs/deploy.md: edit `frontend/src/components/LegalScreen.tsx` if yours differs, and set `VITE_CONTACT_EMAIL` so people can reach you.
- **Benchmarks:** `backend/scripts/bench_pages.py` measures the whole reading (board, side to move, main line, whole tree, seconds per page) on your own pages; `bench_board.py` and `bench_text.py` measure one model each. See `docs/benchmarks/`.

The ChessQ models are licensed for **non-commercial use only**. A commercial instance needs another board model (the `BoardReader` interface in `backend/app/pipeline/board.py` makes it swappable).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Contributors sign a [CLA](CLA.md) on their first pull request.

## License

PlayChessBooks is licensed under the [GNU General Public License v3.0 or later](LICENSE).

Third-party components:
- [chessground](https://github.com/lichess-org/chessground) (GPL-3.0) for the board.
- [python-chess](https://github.com/niklasf/python-chess) (GPL-3.0) for chess rules on the server.
- [pillow-heif](https://github.com/bigcat88/pillow_heif) (BSD-3-Clause; its wheels bundle libheif and libde265, LGPL-3.0, and x265, GPL-2.0+) to read iPhone HEIC photos on the server.
- [PDF.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, Apache-2.0) to show PDF books in the browser.
- [Stockfish](https://stockfishchess.org/) via [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0), added in milestone M2.
- [ChessQueries](https://github.com/JSeytre/chessqueries) board recognition models, PolyForm Noncommercial 1.0.0. These are an **optional download**, not part of this repository, and must not be used for commercial purposes.
