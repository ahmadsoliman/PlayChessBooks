# Text reading benchmark (M4)

Status: **not yet measured.** The model download hosts are blocked in the
environment that built M4, so the numbers below must be filled in by running
the benchmark on the reference server (4 vCPU, 8 GB RAM, no GPU).

## How to run

```sh
docker compose up -d ocr                       # starts llama.cpp with OCR_HF_MODEL
cd backend
uv run python -m scripts.bench_text ../fixtures-private/text --reader local_ocr
GEMINI_API_KEY=... uv run python -m scripts.bench_text ../fixtures-private/text --reader gemini
```

Each page is a `name.png` (the text crop) plus `name.md` (expected markdown,
bold kept, pieces as K Q R B N).

## Candidates

| Model | Quant | SAN acc | Bold F1 | s/page | Notes |
|---|---|---|---|---|---|
| LightOnOCR-2-1B | Q8_0 | – | – | – | default (`OCR_HF_MODEL`) |
| LightOnOCR-2-1B | Q4_K_M | – | – | – | |
| GLM-OCR | – | – | – | – | set `TEXT_READER_MODEL` + `OCR_HF_MODEL` |
| Gemini Flash-Lite | API | – | – | – | fallback |

Pick the default from this table and update `text_reader_model` in
`backend/app/settings.py` and PRD §7.4.
