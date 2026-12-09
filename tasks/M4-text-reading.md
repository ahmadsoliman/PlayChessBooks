# M4: Text reading (local OCR + Gemini fallback)

**Goal:** text region image → normalized markdown (paragraphs, **bold** kept, figurines → K/Q/R/B/N, `...` normalized).

**Done when:** a default local model is chosen by benchmark, the sample page text is read correctly, and the Gemini fallback works behind a config flag. Text reading takes ≤ 45 s on the reference server.

## Research notes
- **Local candidates** (~1B parameter OCR vision models):
  - **LightOnOCR-2-1B** (LightOn): end-to-end OCR to markdown, GGUF builds exist, so it can run on CPU with llama.cpp (`llama-server` with the mmproj file) and be called through an OpenAI-compatible HTTP API. Check the license on the model card before shipping (expected permissive).
  - **GLM-OCR** (Z.ai, ~0.9B): strong document benchmarks; check CPU runtime options and license.
  - Whichever wins, run it as a **separate container** (`ocr` service) with an HTTP API, so the backend just calls a URL and the model can be swapped.
- Figurines are the hard part. Ask the model to output letters directly; if it outputs Unicode figurines (♔♕♖♗♘ / ♚♛♜♝♞) or garbage glyphs, post-process. Measure both.
- **Gemini:** `google-genai` 3.8 SDK, model from config (`gemini-3.5-flash-lite` at time of writing). Send image bytes as a `Part`, ask for markdown with bold and letter notation. Use a **paid** API tier (free-tier data may be used by Google).

## Tasks

### Interface and normalization
- [x] **M4-01** `TextReader` protocol, `NormalizedText` model (paragraphs → runs with `bold: bool`). Markdown → runs parser (`**…**`).
- [x] **M4-02** Normalizer: figurine Unicode → letters (both colors), `…`/`..`/`. . .` → `...`, dash variants in results (`1–0` → `1-0`), `0-0`/`O-O` unify, ligature/hyphenation fixes at line ends (`ex-\nchange`), smart quotes. Unit tests with the sample's tricky tokens.

### Local OCR
- [x] **M4-03** `ocr` service in docker compose: llama.cpp server with LightOnOCR-2-1B GGUF (Q4/Q8 variants) + mmproj; health check.
- [x] **M4-04** `LocalOcrReader`: calls the service with the text crop and a fixed prompt ("Transcribe as markdown. Keep bold. Write chess pieces as K Q R B N."), timeout, retries.
- [x] **M4-05** Same for GLM-OCR behind the same reader (config selects the model) for the benchmark.

### Gemini
- [x] **M4-06** `GeminiReader` using `google-genai`: image part + prompt; temperature 0; returns markdown. Optional: response schema `{paragraphs: [{runs: [{text, bold}]}]}` to avoid markdown parsing errors.
- [x] **M4-07** Fallback logic: if the M5 parser fails (illegal move, unanchored variation, no moves found) on local output, retry text reading once with Gemini when `LLM_FALLBACK=gemini` and a key is set. Record which reader produced the lesson (in job metadata, not stored with the image).
- [x] **M4-08** Cost/usage guard: per-IP rate limit (shared with the extract endpoint), daily global cap on Gemini calls via config.

### Benchmark
- [ ] **M4-09** Ground truth for ~30 real pages (private) + synthetic pages (public) rendered from PGN with figurine fonts and bold main lines (reuse M3 generator).
- [x] **M4-10** `models/bench_text.py`: SAN token accuracy, figurine accuracy, bold-run F1, NAG accuracy, seconds/page on the reference server, for each model and quantization.
- [ ] **M4-11** Write results to `docs/benchmarks/text-reading.md`, set the default in config, update PRD §7.4.

## Status notes
- M4-07 (fallback on parse failure) needs the M5 parser; it is wired in M5.
- M4-08: the daily Gemini cap is done here; the per-IP limit lands with the extract endpoint in M5.
- M4-09/M4-11 need real pages and the model weights; run `scripts/bench_text.py` locally and fill `docs/benchmarks/text-reading.md`.
