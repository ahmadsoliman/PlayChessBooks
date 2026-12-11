# PlayChessBooks

Turn a photo of a chess book page into an interactive lesson: the diagram becomes a live board, the author's moves and variations become a navigable tree, and the author's notes appear at the right moment. Then play the position against Stockfish.

Features: a landing page at `/`, import a book page (with a check of the board before the text is read), Study, Explore, Play vs computer, a board editor to set up any position, and a library in the browser (`/library`).

Status: v1 feature complete; the reading models still need benchmarking on real pages. See the [PRD](docs/PRD.md), the [implementation tasks](tasks/README.md) and the [changelog](CHANGELOG.md).

## Run it locally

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
docker compose -f docker-compose.prod.yml run --rm --no-deps backend uv run python -m scripts.fetch_models
docker compose -f docker-compose.prod.yml up -d
```

- **Web:** Caddy serves the app, proxies `/api` and gets HTTPS certificates when `DOMAIN` is a real host name.
- **OCR:** the `ocr` service runs a small OCR vision model with llama.cpp; the first start downloads it (`OCR_HF_MODEL`).
- **Gemini:** optional. With `GEMINI_API_KEY` set and `LLM_FALLBACK=gemini`, a page whose text can't be parsed is read again with Gemini. Use a paid API key. Set `LLM_FALLBACK=none` to never send images to Google. `GEMINI_DAILY_CAP` limits calls per day.
- **Limits:** `RATE_LIMIT_PER_IP` (lessons read, default 20 per hour), `BOARD_RATE_LIMIT_PER_IP` (board checks before a lesson is read, default 60 per hour), `REGIONS_RATE_LIMIT_PER_IP` (finding lessons on PDF book pages, default 600 pages per hour), `MAX_UPLOAD_MB`, `JOB_TIMEOUT_S`.
- **Privacy:** uploads live in a RAM-only `tmpfs` and are deleted as soon as a page is read. PDF books never leave the browser: the server only gets page images to find lessons and the crop of the lesson being read. Lessons are stored in each user's browser only.
- **Benchmarks:** `backend/scripts/bench_board.py` and `bench_text.py` measure the models on your own pages; see `docs/benchmarks/`.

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
