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

Each page is a `name.png` (a full page, or just its text) plus `name.md` (the expected
markdown of the text below the diagram, bold kept, figurines or K Q R B N).

## Real pages (fixtures-private/pages)

Four full book pages, transcribed and checked by hand. Each page also has a `name.pgn` with the
move tree it must give, and `answers.json` holds the starting FENs. Measured 2026-12-10:

| Check | Result |
|---|---|
| ChessQ reads the page diagram | 4 / 4 |
| Side to move from the first bold move (no marker) | 4 / 4 |
| Parser: hand transcription → expected tree | 4 / 4 (after fixing brackets without moves and leading punctuation) |
| Whole page with LightOnOCR-2-1B Q8_0 (Mac, Docker CPU), 1 page so far | 51 s per page; every king (♔) read as a bishop (♗), bold lines written as headings |
| Parser on that saved OCR output (after the fixes below) | main line and whole tree match |

What the first OCR run taught us (2026-12-10):
- **Speed:** about 51 s for one page on a laptop CPU, just over the old 50 s reader timeout. The timeout is now `OCR_TIMEOUT_S` (default 150 s), and the job timeout went up to 240 s.
- **Kings read as bishops:** the parser now repairs a misread piece letter when the move as printed is illegal and exactly one lookalike (B↔K, K↔Q) is legal. The prompt also describes the two icons.
- **Headings instead of bold:** a markdown heading is now read as bold text, so the main line is kept.

Second run, the other three pages (LightOnOCR-2-1B Q8_0, one page at a time): 45–75 s per
page when the server has nothing else to do. Under load the same requests ran past the
client timeout. What the model wrote, and what the parser does about it now:

- **No bold at all** (two pages): the main line is found from the layout instead. A paragraph
  that opens with the next move of the game is the main line, up to the first word that is
  not a move or a move number that doesn't continue the game (`app/notation/main_line.py`).
- **Kings read as bishops on pages that also have bishops:** often both readings are legal
  for one move. The parser now reads the whole line (the main line, and each variation from
  its anchor) with a backtracking search over the readings, so a later move decides. When
  the reader never prints a king and some "bishop" move can only be a king's, a bishop move
  that a king could also make towards the centre is tried as a king move first.
- **Every piece as a LaTeX letter** (`$\mathfrak{K}g6$`, one page): the piece becomes unknown
  and is found by legality, the check sign, and the same search. A lone piece in a sentence
  ("the ending of Q vs R") can't be recovered. A promotion whose piece was dropped ("17 d8")
  is read as a queen unless the moves after say otherwise.
- **NAGs set apart** (`Rh8 ?`): joined back to the move.
- **Long runs:** requests now cap the output at 2,048 tokens, so a reader that loops on a
  line can't hold the server for minutes.

### LlamaParse (agentic tier, 2026-12-12)

| Page | SAN accuracy | Bold F1 | Seconds |
|---|---|---|---|
| bacrot-chabanon | 1.000 | 0.889 | 12.5 |
| bishop-wrong-rook-pawn | 0.167 | 0.000 | 7.9 |
| dublan-jobava | 1.000 | 0.889 | 7.3 |
| mikhalevski-matikozian | 1.000 | 1.000 | 10.9 |
| pavia-vilanova | 0.967 | 0.750 | 7.2 |

Far better than local OCR on four pages. Its quirks, all handled now:

- **Only the square bold** (`**1** K**g6** K**h8**`): the piece letter is pulled back into
  the bold and touching bold runs are merged. This alone made the bishop page score 0.167.
- **A bold move inside brackets** (`(or 3 **Bd5+ Kh8**)`): bold inside brackets is plain text.
- **A king read as a rook** (`8...Rd7?` with the rook pinned): R and K are lookalikes now.
- **A made-up piece on a pawn move** (`10 Kd6` for `10 d6`): a pawn move to the same square
  is tried last when the piece move is illegal.
- **A made-up diagram caption** and a dropped `1-0`: the prompt now asks it not to.

Saved readings go in `fixtures-private/pages/<reader>-out/<name>.md` (`ocr-out`,
`llamaparse-out`); write them with `uv run python -m scripts.bench_text DIR --reader llamaparse
--save DIR/llamaparse-out`. `test_saved_reading_gives_the_main_line` checks every saved
reading without running the reader.

`backend/tests/test_real_pages.py` runs these checks. The whole-page test needs a text reader:

```sh
docker compose up -d ocr
cd backend
READ_PAGES=local_ocr uv run pytest tests/test_real_pages.py
```

## Whole-page report (`bench_pages`)

`scripts/bench_pages.py` runs the whole reading on every page in a folder and prints, per page
and in total: exact board, side to move, main line, whole tree, reading notes and seconds.
Pages whose names start with `photo` (phone photos) are summed apart from scans.

```sh
cd backend
uv run python -m scripts.bench_pages ../fixtures-private/pages                     # board model + hand text
uv run python -m scripts.bench_pages ../fixtures-private/pages --reader saved      # saved OCR output
uv run python -m scripts.bench_pages ../fixtures-private/pages --reader local_ocr  # live OCR
uv run python -m scripts.bench_pages ../fixtures-private/pages --board answers     # no model needed
```

Measured 2026-12-11 with the answer boards (`--board answers`): 4 / 4 pages give the exact tree
with the hand text and with the saved OCR output.

Measured 2026-12-14 with the answer boards on 9 real book pages: 8 / 9 give the exact tree with
the hand text (`--reader truth`). The miss, `bishop-wrong-rook-pawn`, is a crop that cuts off the
diagram's top edge (`BOARD_NOT_FOUND`), not a reading error. The saved OCR output covers only 5 of
the 9 pages, so `--reader saved` needs `ocr-out/` for the rest before it runs on the whole set.

### Growing the set

The set is 9 clean scans. Real use is mostly phone photos, so the next pages to add are:

- at least 10 phone photos (`photo-<book>-<page>.png`): at an angle, a curved page near the
  spine, low or yellow light, a shadow across the diagram;
- 2 or 3 real PDF books (scanned and born-digital), a few lesson regions each;
- for each page: `name.md` (hand transcription), `name.pgn` (checked move tree) and its FEN in
  `answers.json`. Copies stay in `fixtures-private/` (copyright).

Run `bench_pages` before and after each change to the reading and paste the summary line here.

## Candidates

| Model | Quant | SAN acc | Bold F1 | s/page | Notes |
|---|---|---|---|---|---|
| LightOnOCR-2-1B | Q8_0 | – | – | – | default (`OCR_HF_MODEL`) |
| LightOnOCR-2-1B | Q4_K_M | – | – | – | |
| GLM-OCR | – | – | – | – | set `TEXT_READER_MODEL` + `OCR_HF_MODEL` |
| Gemini Flash-Lite | API | – | – | – | fallback |

Pick the default from this table and update `text_reader_model` in
`backend/app/settings.py` and PRD §7.4.
