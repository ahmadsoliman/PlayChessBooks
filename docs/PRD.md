# PRD: PlayChessBooks

Turn a chess book page into an interactive lesson.

| | |
|---|---|
| **Status** | v1.0, approved for implementation (2026-12-09) |
| **Owner** | Soliman |
| **License** | GPL-3.0-or-later, with a Contributor License Agreement (see §15) |
| **Stack** | Python 3.12 + FastAPI backend, React + TypeScript frontend |
| **Repository** | [ahmadsoliman/PlayChessBooks](https://github.com/ahmadsoliman/PlayChessBooks) |

Items marked **[FUTURE]** are out of scope for v1 but the design must not block them.

---

## 1. Summary

Chess readers learn from books, but a printed page is passive. You have to set up the board yourself, keep track of nested variations in your head and can't ask an engine what happens if you play something else.

This app lets a user upload a photo or screenshot of **one book page** that has **one diagram**. The backend turns it into:

1. a **starting position** (FEN) read from the diagram, with the side to move, and
2. a **move tree** (PGN with variations, comments and annotation symbols) read from the text.

The frontend turns that into a **lesson** with three modes:

- **Explore**: a free interactive board with an optional engine.
- **Study**: the page "read by the author". The book's own text appears beside the board at the right moment, and the user can step in and out of variations.
- **Play vs computer**: a training ground. The user plays the position against Stockfish with either side, until the game ends.

A whole book can also be opened as a PDF (§24, M11): the app outlines every lesson on its pages, and each one goes through the same import as a photo.

It is open source. Anyone can self-host it with their own AI keys, and the maintainer will run a hosted instance with a shared key that may be monetized later.

## 2. Goals and non-goals

### Goals (v1)
- G1. Turn a clean, single-diagram page in the reference style (§4) into a correct lesson in under 60 seconds on a small server.
- G2. Study mode that is faster and clearer to learn from than the printed page.
- G3. A "Play vs computer" mode where the user tests what they learned against Stockfish and judges themselves with the engine's evaluation.
- G4. Works anonymously. Lessons are stored in the browser only.
- G5. Mobile friendly from day one. Desktop gets the full layout.
- G6. Self-hostable with `docker compose up`. Either light local models or a configured hosted API key.

### Non-goals (v1)
- User accounts, cloud sync, sharing links.
- Multiple diagrams per page, or a lesson that spans several pages. Designed for, not built (§19).
- A review/correction screen for extraction mistakes. v1 assumes extraction is correct (§19).
- Automatic repair of illegal moves. v1 shows an error.
- AI rewording of the author's text, text-to-speech, progress tracking, spaced repetition.
- Languages other than English. (English descriptive notation, P-K4, is read since 2026-12-28:
  §7.5.)
- Storing book images anywhere permanently.

## 3. Users

- **Club player studying a book** (primary). Has a physical book or an e-book, takes a phone photo or a screenshot, and wants to work through the example properly.
- **Coach** preparing material. Imports pages, groups them, and copies the PGN into other tools.
- **Self-hoster / contributor**. Runs their own instance and adds support for new book styles.

## 4. Reference input: the sample page

The first supported style is shown by the sample page (*Nakamura – Hillarp Persson, Malmö/Copenhagen 2005*, diagram "25c").

| Element on the page | What it is | How it is used |
|---|---|---|
| Diagram | 2D printed board, hatched dark squares, figurine pieces | → piece placement in FEN |
| "25c" next to diagram | Diagram label | → lesson title fallback |
| "B" next to diagram | Side to move (W/B) | → FEN side-to-move field |
| Bold caption under diagram | Players, event, year | → PGN headers |
| Intro paragraphs | Author's general explanation | → comment before the first move |
| **Bold move lines** (`1...♔e7`) | Main line actually played | → main line of the tree |
| Regular paragraphs after a bold line | Commentary with embedded variations | → comments and side variations |
| Figurines (♔♕♖♗♘) in text | Piece letters drawn as icons | → SAN letters K Q R B N |
| `!`, `?`, `!!`, `+` | Move annotations, check | → NAGs, SAN check |
| Parentheses `( … )` | Nested sub-variations | → nested variations |
| `1-0` | Result | → PGN `[Result]` |

The expected output for this page is in **`sample-25c.pgn`**, kept in `fixtures-private/` (not in the public repo, because it transcribes the book's text). It was checked with `python-chess`: every move is legal, the tree has 72 move nodes, and it ends in the position after 17 Kg6. It is the first golden test fixture.

Starting FEN: `8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1`

This page is a good test because it contains nearly every hard case:
- The printed main line contains a **mistake** (`2 ♔g5?`), and the winning move for White is only in a side variation (`2 ♔g6!`). Study mode must make this obvious with NAG badges and the fork card (§10.2).
- Variations inside variations, joined by "and": `(2...♗f7+ 3 ♔g7 ♗h5 4 g4 and 2...♗f3 3 ♔g7 ♗h5 4 g4 are also winning)`.
- Two alternatives in one sentence without parentheses: "5 h6+ ♔h7 and 5 f6+ ♔h7 also draw."
- A move reference that is **not** a variation: "Threatening to draw by ...♔f7." (a threat, see §11).
- A square reference: "5...♗e4!, preventing g5".
- Move numbering where Black moves first (`1...`), so ply counting starts at Black.

## 5. User flows

### 5.1 Import
1. User opens the app, taps **New lesson**, and picks or drops an image (JPG/PNG/WebP/HEIC, ≤ 10 MB). On mobile, the camera is offered directly.
2. Tip shown on the upload screen: "One diagram per image. Crop to the diagram and the text that belongs to it."
3. Optional: choose a group (§14) and the book style (only "Figurine algebraic, W/B marker" in v1, preselected).
4. The image is uploaded and the board is read first. The **position review** (§22) shows the board that was read, with unsure squares marked, next to the photo. The user fixes pieces, who is to move and castling rights, and confirms. Only a legal position can be confirmed.
5. The confirmed position and the image are sent for the rest of the reading. A progress view shows the steps: *Reading text → Building move tree*.
6. On success the lesson opens in **Study** mode and is saved in the browser. The server deletes the image (§13).
7. On failure the user sees a clear error with the reason (e.g. "Move 5...Bd1 is not legal in this position") and can retry or try another image. If the board was read but the text failed, the user can still open **the board only** in Explore mode, with the engine and Play vs computer available.

### 5.2 Learn
Library → open lesson → switch between Study, Play vs computer and Explore with tabs. Every mode shares the same board, engine toggle and flip button.

### 5.3 Export
A **Copy PGN** button in the lesson menu copies the full PGN (headers, FEN, variations, comments, NAGs) to the clipboard.

### 5.4 Set up a position
From the library, **Set up a position** opens the board editor (§22) on its own: type or paste a FEN, load a PGN with its moves (§22.5), start from an empty board or the starting position, or upload a photo of a board. When the position is legal, open it in **Explore** (with the engine) or **Play vs computer**.

### 5.5 Import from a PDF book
From the library or the landing page, **Open a PDF book** shows the whole book in a viewer with every lesson outlined. Clicking one turns it into a lesson (through the position review, then Study) or just loads its position (through the position review, then Explore). See §24.

## 6. Architecture

```
┌────────────────────────── Browser ─────────────────────────┐
│ React app (Vite, TS)                                        │
│  ├─ Board UI (chessground) + chess.js (rules)               │
│  ├─ Lesson engine (tree nav, study, play vs computer)       │
│  ├─ Stockfish WASM in a Web Worker (UCI)                    │
│  └─ IndexedDB (Dexie): lessons, groups, settings            │
└──────────────┬──────────────────────────────────────────────┘
               │ HTTPS  POST /api/v1/extract  (image)
┌──────────────▼──────────────────────────────────────────────┐
│ FastAPI                                                      │
│  ├─ Upload → temp file (tmpfs) → job                         │
│  ├─ Pipeline (§7)                                            │
│  │    1 layout split   2 board→FEN   3 text OCR              │
│  │    4 notation parse → tree   5 validate (python-chess)    │
│  ├─ Provider layer: local models | hosted API (config)       │
│  └─ Delete image in `finally` + TTL sweeper                  │
└──────────────────────────────────────────────────────────────┘
```

- **Stateless backend** in v1. No database. Jobs live in memory (or Redis if more than one worker process is run).
- Extraction is a background job because local models can take tens of seconds. The client polls `GET /api/v1/jobs/{id}`, or uses Server-Sent Events.
- The backend returns **lesson JSON** (§8). The frontend never needs to parse PGN from the server, but it can import and export PGN.

### 6.1 Do we need Postgres?
**Not for v1.** Lessons live in the user's browser, images are deleted after processing and there are no accounts, so the server has nothing durable to store. A database would add operations work for no benefit.

Add Postgres when the first of these arrives:
- user accounts and cloud sync of lessons,
- shareable lesson links,
- monetization (usage quotas, billing, per-user rate limits on the shared key),
- a feedback/correction dataset to improve the models (with explicit consent).

Until then, keep the lesson JSON schema versioned so it can be moved into a `lessons` table (JSONB column) without changes. Rate limiting for the shared key in v1 can be in-memory per IP, or Redis.

### 6.2 Repository layout (monorepo)
```
/backend      FastAPI app, pipeline, providers, tests, fixtures
/frontend     React app
/models       training scripts + model cards for the board classifier
/docs         this PRD, ADRs, book-style guides
docker-compose.yml
```

## 7. Extraction pipeline

Every step has a narrow input and output so it can be tested on its own and swapped for a better model later.

### 7.1 Step 1: Layout split
- Find the diagram: the largest square-ish region with an 8×8 grid. Classical CV (OpenCV: threshold, contours, Hough lines) is enough for printed diagrams.
- Everything else is the text region. The small text next to the diagram ("25c", "B") is cropped separately as the **side marker** region.
- Fix perspective for phone photos (four-corner warp of the board; deskew of the text).

### 7.2 Step 2: Board → FEN
**Since 2026-12-14: the chessimg2pos v2 board model** ([github.com/mdicio/chessimg2pos](https://github.com/mdicio/chessimg2pos), MIT; ConvNeXt-tiny + transformer, ONNX, 256 px input, `[64, 13]` logits) replaces ChessQ before monetizing. It reads the crop from step 1; its own board locator is not used. Results in [benchmarks/board-reading.md](benchmarks/board-reading.md). The text below is the original v1 decision, kept for history.

**v1 default (until 2026-12-14): ChessQ V6 Nano** from [ChessQueries](https://github.com/JSeytre/chessqueries) (decided 2026-12-09).
- 11.7M parameters, 23.6 MB checkpoint, runs on CPU. It takes a tight crop of the board (all 64 squares and the tops of the pieces) and returns a FEN placement plus per-square logits (`[64, 13]`), which give us a confidence per square.
- Step 1 (layout split) produces that tight crop.
- ONNX builds exist (FP32/INT8), so it can run with ONNX Runtime on the server, or later in the browser with `onnxruntime-web` (Lichess does this).
- **Risk: domain shift.** ChessQ is trained on photos of real 3D boards. Printed 2D book diagrams (hatched dark squares, figurine fonts) look very different. Milestone M3 starts by measuring it on ~50 book diagrams. If exact-board accuracy is below ~95%, fall back to the plan below.
- **License: PolyForm Noncommercial 1.0.0** (code and weights). Consequences:
  - It must **not** be used on the instance once it is monetized. It is fine for the free instance and for non-commercial self-hosters.
  - It is **not** vendored into the GPL repository. It is an optional dependency that the setup script downloads, behind the `BoardReader` interface, with the license notice shown in the README. This keeps the GPL code clean and makes the later swap a config change.

**Replacement plan (before monetizing, or if ChessQ fails on diagrams):** our own small per-square classifier.
- Cut the board into 64 squares and classify each into 13 classes (empty + 6 white + 6 black pieces) with a small CNN (~1 MB, milliseconds on CPU).
- Training data: synthetic diagrams rendered with many chess diagram fonts and square styles (hatched, grey, plain), plus augmentation (blur, noise, perspective, JPEG artifacts, paper tint). `chessimg2pos`, `board_to_fen` and `linrock/chessboard-recognizer` are baselines; check their licenses before reusing weights.

**For both readers:**
- Orientation: assume White at the bottom (book convention). Flag the position if it looks flipped (e.g. white pawns on rank 1 or more than 8 pawns per side).
- Sanity checks: exactly one king per side, no pawns on rank 1/8, the side not to move is not in check. Failure is an error in v1.
- Castling rights: none by default; set KQkq only where king and rook stand on their starting squares. En passant: none.

### 7.3 Step 3: Side to move
In order of priority:
1. **W/B marker** next to the diagram (OCR of the small side-marker crop).
2. **First move in the text**: `1...` / `..` / `…` before the first move means Black to move.
3. Legality check: if only one side has a legal first move matching the parsed text, use that side.
4. If 1 and 2 disagree, trust 2 when its first move is legal for that side and not for the other. Otherwise show an error.

### 7.4 Step 4: Text recognition (the hard part)
The output of this step is **normalized markdown**: paragraphs kept, **bold** kept, figurines replaced with English letters (♔→K, ♕→Q, ♖→R, ♗→B, ♘→N), `…`/`..` normalized to `...`.

Bold matters: in this style it is the main signal for the main line.

**v1 default: a local OCR vision model** (decided 2026-12-09). **Gemini Flash-Lite** with an API key is the LLM option when an LLM is needed.

| Provider | How | Role in v1 |
|---|---|---|
| **Local OCR vision model** | A small open OCR vision model (~1B parameters, e.g. LightOnOCR-2-1B or GLM-OCR class) served by vLLM/Ollama/transformers, prompted to output markdown with bold kept and figurines as letters | **Default** text reader |
| **Gemini (small model)** | Gemini Flash-Lite (currently `gemini-3.5-flash-lite`, set in config) via the Gemini API with a shared key | Used when the local OCR output fails parsing or validation (one retry with Gemini), and for anything that needs real language understanding (e.g. future LLM-assisted structuring). Can also be set as the main reader. |
| **Tesseract/PaddleOCR + glyph classifier** | Plain OCR for text, a small classifier for figurine glyphs | Lightweight fallback for self-hosters without the RAM for a vision model **[FUTURE]** |

Other providers (Claude, OpenAI) can be added behind the same interface later. The provider is an interface:

```python
class TextReader(Protocol):
    async def read(self, image: Image, hints: ReadHints) -> NormalizedText: ...

class BoardReader(Protocol):
    async def read(self, board_crop: Image) -> BoardResult: ...  # placement + per-square confidences
```

Configuration (env vars):
```
TEXT_READER=local_ocr | gemini
TEXT_READER_MODEL=...                       # local model id
LLM_FALLBACK=gemini | none
GEMINI_API_KEY=...                          # shared key for a hosted instance
GEMINI_MODEL=gemini-3.5-flash-lite
MAX_UPLOAD_MB=10
RATE_LIMIT_PER_IP=20/hour                    # lessons read (/extract)
BOARD_RATE_LIMIT_PER_IP=60/hour              # board checks for the review step (/board)
GEMINI_DAILY_CAP_PER_IP=100                  # Gemini calls per client per day
METRICS_TOKEN=...                            # enables GET /api/v1/metrics (counts only)
```

Users of a hosted instance never see or enter a key in v1. A "bring your own key" option can come with monetization.

**Reference server and time budget** (confirmed): the whole analysis must take **60 seconds or less** on a 4 vCPU / 8 GB RAM server without a GPU. Rough budget: layout < 2 s, board < 3 s, text ≤ 45 s, parse + validate < 1 s. If no local OCR model meets ≤ 45 s on that server, use Gemini as the main text reader on the hosted instance and keep the local model as the self-host default.

**Open task**: benchmark 2–3 local OCR models on 30 real pages (SAN token accuracy, bold detection, seconds per page on the reference server) before picking the default. Models in this area change monthly, so the choice is a config value, not code.

### 7.5 Step 5: Notation parser → move tree
A deterministic parser, not an LLM. This keeps it testable and free.

**Tokenizer** turns normalized text into: `MOVE_NUMBER` (`5`, `5.`, `5...`), `SAN` (`Kg6`, `exd5`, `e8=Q`, `O-O`), `NAG` (`!`, `?`, `!?`, `?!`, `!!`, `??`, `+-`, `±`, `=`, `∞`, …), `RESULT`, `(`, `)`, `TEXT`, `PARA_BREAK`, plus a `bold` flag on every token.

**Tree building rules:**
1. **Main line** = bold move tokens, in order, starting from the diagram position. Commentary before a bold move may name other moves for the same turn, or that very move: the others are side lines, and the bold move stays the main line.
2. **Commentary** = the non-bold text after a bold block. It belongs to the last main-line move before it.
3. **Anchoring a variation.** When commentary contains a numbered move run like `2 Kg6! Kf8 …` or `4...Be2? …`, the run is an alternative to the move with the same number and color. It is attached as a **sibling** of that node: a child of the position *before* it. The parser searches for the anchor:
   - first on the line being discussed (the current main line, or the enclosing variation if inside parentheses),
   - then on earlier lines, nearest first,
   - and accepts the first candidate where the first move is **legal**.
   - Example: "White could have won by 2 Kg6!" is read after `2 Kg5?`, so it becomes the sibling of `2 Kg5`.
4. **Parentheses** open a nested variation relative to the run they are inside, using the same anchoring rule (e.g. `(2...Bf7+ …` inside the `2 Kg6!` line is a sibling of `2...Kf8`).
5. **"and" / "or" / ";" between two runs that start with the same move number** make them separate siblings, not one continuous line ("5 h6+ Kh7 and 5 f6+ Kh7 also draw").
6. **Unnumbered move references** (`...Kf7`, `g5`) inside sentences are **not** variations. They are kept in the comment text as **move links** (§11).
7. **Text placement:**
   - Text before the first move of a run → *pre-comment* of that run's first node ("White could have won by").
   - Text after the last move of a run → comment on that last node ("and the g-pawn promotes.").
   - Text between two moves of a run → comment on the earlier move.
   - Intro paragraphs before the first bold move → lesson intro (root comment).
8. **NAGs** directly after a SAN token are attached to that move.
9. **Validation**: every SAN is played with `python-chess` from its parent position. An illegal or ambiguous move stops the job with an error that names the move, its parent line and the source sentence (v1 behavior, per decision 6).

**Descriptive notation** (2026-12-28, `notation/descriptive.py`). Pages printed in English descriptive notation (`1 P-K4, P-K4; 2 Kt-KB3`, `19. ...... QxKt`, Staunton's `R. to K. B's 6th (ch.)`) are told from the text: a page reads this way only when its descriptive moves outnumber its algebraic ones, so a page in today's notation reads as before. Each move keeps its printed text and gets a short form (`N-KB3`, `RxN+`, `R(Q2)-K2`). The tree builder parses the short form on the board: files are named from each side (White's K4 is e4, Black's is e5), `Kt` is a knight, `ch`/`mate` is a check, `Castles` either side the board allows, a missing rank is the first (`QR-Q`). Every reading of an ambiguous move (`Kt-B3`, `PxP`, `R-Q1`) is legal-move checked and the search over the run (`resolve_lookalikes`) keeps the one the moves after it allow, the likeliest first: a quiet move for `-`, a queen for a promotion, a piece by the wing it started on (`QR`), else the wing it stands on. Old move tables: a black move after a row of dots (`7. ........ KtxKt`) or after its white move's number repeated (`1. P to K's 4th. 1. P to K's 4th.`), and punctuation between moves (`;`, `.`) is a gap. The move tree is always in modern notation. German, Italian, Spanish and French notation are not read yet.

Lines that would be ambiguous to the rules above (e.g. a numbered run whose anchor can't be found) are errors in v1 and are logged (without the image) as test cases for the next parser version.

**[FUTURE] LLM-assisted structuring**: for book styles without bold main lines, an LLM can be asked to produce the tree as JSON, then the same legality validation runs.

### 7.6 Output
The job returns lesson JSON (§8). The backend also returns PGN text for debugging.

### 7.7 Quality targets
- Board: ≥ 99% of squares correct and ≥ 95% of diagrams fully correct on the test set of printed diagrams.
- Text: ≥ 98% of SAN tokens correct; ≥ 90% of pages producing a fully legal tree with no manual fixes.
- Speed: ≤ 60 s per page on the reference small server with local models; ≤ 20 s with a hosted provider.

## 8. Data model

The frontend stores lessons as JSON in IndexedDB. The schema is versioned.

```ts
type Lesson = {
  schemaVersion: 1;
  id: string;                 // uuid, created in the browser
  groupId: string | null;     // one level of grouping
  title: string;              // "Nakamura – Hillarp Persson" or diagram label
  createdAt: string;
  source: {
    diagramLabel?: string;    // "25c"
    bookStyle: "figurine-wb"; // style plugin that produced it
  };
  headers: Record<string, string>;  // PGN headers: White, Black, Event, Date, Result
  startFen: string;
  intro: TextBlock[];         // paragraphs before the first move
  root: MoveNode;             // virtual node for the start position
};

type MoveNode = {
  id: string;
  ply: number;                // half-move count from the start position
  san: string;                // "Kg6"
  uci: string;                // "h5g6"
  fenAfter: string;
  nags: number[];             // standard PGN NAG codes ($1 = !, $2 = ?, …)
  preComment?: TextBlock[];   // shown before this move (e.g. "White could have won by")
  comment?: TextBlock[];      // shown after this move
  annotations: BoardAnnotation[]; // arrows/highlights derived from comments (§11)
  children: MoveNode[];       // children[0] = main continuation, others = variations
  isMainLine: boolean;        // printed in bold in the book
};

type TextBlock = { segments: Segment[] };   // one paragraph
type Segment =
  | { kind: "text"; text: string }
  | { kind: "moveRef"; text: string; san: string; fromNodeId: string; legal: boolean } // "...Kf7"
  | { kind: "squareRef"; text: string; square: string };                               // "g5"

type BoardAnnotation =
  | { kind: "arrow"; from: string; to: string; style: AnnotationStyle; source: AnnotationSource }
  | { kind: "square"; square: string; style: AnnotationStyle; source: AnnotationSource };

type AnnotationStyle = "threat" | "idea" | "prevented" | "target" | "good" | "bad";
type AnnotationSource = { segmentIndex: number; rule: string };  // for debugging and toggling
```

**NAG display** (standard PGN codes):

| Symbol | NAG | Meaning shown | Color |
|---|---|---|---|
| `!!` | $3 | Brilliant | teal |
| `!` | $1 | Good move | green |
| `!?` | $5 | Interesting | light green |
| `?!` | $6 | Dubious / inaccuracy | yellow |
| `?` | $2 | Mistake | orange |
| `??` | $4 | Blunder | red |
| `=` `+=` `=+` `±` `∓` `+-` `-+` `∞` | $10–$19, $13 | Evaluation (equal, slight/clear/decisive edge, unclear) | shown as text badge |

Decided: the usual convention (`?!` inaccuracy, `?` mistake, `??` blunder, `!` good, `!!` brilliant).

**Grouping:**
```ts
type Group = { id: string; name: string; createdAt: string; order: number };
```

## 9. Frontend: shared lesson screen

### Layout
- **Desktop (≥ 1024 px)**: board on the left (as large as the height allows), explainer panel on the right, optional eval bar left of the board, move tree / engine lines below the explainer. Mode tabs above the panel.
- **Tablet**: board on top, panel below.
- **Mobile**: board fills the width; panel is a bottom sheet with three heights (peek, half, full). Prev/next buttons sit under the board within thumb reach. Swiping the board left/right steps moves.

### Shared controls
- **Flip board** (F key).
- **Engine on/off** (E key). Shows the evaluation bar beside the board, the evaluation and depth, the top 2 lines as text, and **arrows for the best 2 moves** (best move thicker than the second). Same behavior in every mode.
- **Step**: ← → (prev/next), ↑ (back to the last split), ↓ (enter the next variation), Home/End.
- **Move tree** view: compact, book-like inline notation, every move clickable.
- **Copy PGN** in the menu.

### Engine
- Stockfish 19 compiled to WebAssembly (npm `stockfish`, nmrugg/stockfish.js, GPL-3.0), running in a Web Worker so the UI never blocks.
- Default build: **lite, single-threaded** (~1.7 MB, no special server headers, still far stronger than any human). The 94 MB full builds are too large for a mobile PWA. The multi-threaded lite build is an option later; it needs `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Do not use the Lichess `stockfish-web` packages: they are AGPL-3.0.
- The engine analyses whatever position is on the board, including user moves outside the book.
- Engine files are loaded lazily when first turned on.

### Explore mode
- Free play from any position in the lesson. User moves that are not in the book are added to the move tree as "your moves", shown in a different color; every variation tried is kept (§25.4).
- **Play from here** starts Play vs computer from the current position.
- "Back to book" button returns to the last book position.

## 10. Study mode (main feature)

The goal: the page reads like the book, but the board always shows exactly what the text talks about.

### 10.1 Explainer panel
- The panel shows the author's text **in book order**: the intro, then each bold main-line block with its commentary, like on the page.
- Moves inside the text are **chips**. The chip of the current position is highlighted. Clicking any chip jumps the board there.
- Text the user has not reached yet is **hidden**, so the user can think for themselves first. This matters most at the start: the lesson opens on the diagram with the intro hidden behind a "Read the author's intro" button, so the user can study the position and guess the first move before reading anything. A "Reveal all" option is in the panel menu.
- As the user steps forward, the panel scrolls so the current move sits near the top third.
- NAGs are shown as colored badges on chips, and also briefly on the board's destination square after the move is played (e.g. a red `?` marker on g5 after 2 Kg5?).

### 10.2 Variations
- When the current position has variations, a **fork card** appears under the text: "Main: 2 Kg5? · Alternative: 2 Kg6!" with the NAG colors. Next (→) follows the book's main line; ↓ or a tap enters an alternative.
- Inside a variation, a **breadcrumb** at the top shows the path: `Main › 2 Kg6! › 2...Bf7+`. Each crumb is clickable.
- **"Back to split"** button (↑) returns to the position where the current variation started, and the panel scrolls back to the main text.
- At the end of a variation the panel shows its closing comment ("and the g-pawn promotes.") and offers "Back to main line" and, if any, "Next alternative".
- Each nesting depth has its own subtle color, used both in the panel and in the move tree.
- **Hide side lines** (study options, and above the moves in Explore; off by default, kept in the browser): the text shows the main line and its comments only. The fork card, ↓, "Next alternative" and Key moments leave the side lines out too. Turning it on takes the board from a side line to the main move beside it. A side line still shows while the board is in it (a move played on the board can open it), and when it holds your own moves. In Guess the move, a side line move is answered with "is a side line in the book, not the main move" and guessed again. While lines are hidden, the end of lesson banner has a "Show side lines" button that turns the option off. Copy PGN and share links keep every line.

### 10.3 Learning-focused extras (v1)
- **Guess the move**: a toggle, on by default (the side to move at the start is the default side). Before each main-line move of the side the user chose, the board waits for the user to try the move. The main move is shown with its comment and a "you found it" note. A move the author gives as a side line opens that line (highlighted in the text, with a note that it isn't the main line); the main move stays hidden, and "Back to main line" returns to guess it. A move in no line of the book is taken back with "This move isn't mentioned in the book. Guess again." "Show the move" reveals the main move. Nothing is scored or stored.
- **Auto-play**: plays through the current line at a chosen speed, pausing on every comment.
- **Threat preview**: move references in comments ("Threatening to draw by ...Kf7") are clickable; tapping one shows the move as a ghost arrow, and a second tap plays it on a temporary branch (§9, Explore).
- **Key moments**: moves marked `!!`, `!`, `?`, `??` are listed as jump targets in a small "Key moments" strip.

### 10.4 [FUTURE]
AI rewording or "explain simpler", narration (TTS), flash cards from key moments, progress tracking, spaced repetition.

## 11. Automatic arrows and highlights from comments

Comments often mention moves and squares. Showing them on the board helps a lot, but a wrong arrow is worse than none. The rule is **draw only what we can prove from the position; otherwise show nothing**.

### 11.1 Pipeline
For every comment (and pre-comment):
1. Find references with the tokenizer: SAN-like tokens (`...Kf7`, `g5`, `Bxf7`), bare squares (`g5`, `the f7-square`), files/ranks ("the h-file", "the seventh rank"), piece+square phrases ("the bishop on d5").
2. Decide **which position** the reference belongs to (§11.3).
3. Classify the **intent** from the words around it (§11.2).
4. Resolve it into a concrete arrow or square with `chess.js`/`python-chess`. If that fails or is ambiguous, keep it as plain text.
5. Store the result on the node as `annotations` with the rule that made it, so each rule can be tested and turned off.

Resolution runs in the backend with `python-chess` and the result is stored in the lesson, so the frontend only draws.

### 11.2 Intent classes and how they are drawn

| Trigger words (examples) | Intent | Drawn as |
|---|---|---|
| threatening, threat, intending, with the idea, planning, aiming for, hoping for | `threat` / `idea` of the side that just moved | dashed arrow, side's color, shown on the node after the move |
| preventing, stopping, to stop, ruling out, avoiding, against | `prevented` (a move of the **opponent**) | dashed arrow with a ⊘ end, grey |
| controls, covers, attacks, weak, hole, outpost, the X-square | `target` square | ringed square |
| wins, is winning, decisive, promotes | `good` | solid green arrow |
| loses, fails, is a mistake, is refuted by | `bad` | red arrow |
| no trigger word, but a legal move | neutral | thin arrow, shown only on hover/tap of the reference |

### 11.3 Edge cases and how each is handled

| # | Case | Example | Handling |
|---|---|---|---|
| 1 | Reference to the **side that moves next**, not the side that just moved | After 1...Ke7, "Threatening to draw by ...Kf7" | `...` marks a Black move. Since Black just moved, it's a *threat*: play a null move for White, then resolve `Kf7` for Black (e7→f7). Arrow e7→f7. |
| 2 | Move of the opponent that is **prevented** | After 5...Be4!, "preventing g5" | White pawn move `g5` resolved in the position after 5...Be4 with White to move: g4→g5. Drawn as a prevented arrow. |
| 3 | Bare square vs pawn move | "g5" could mean the square or the pawn move | If a pawn of the relevant side can legally move there → pawn move arrow. Else if a trigger word says square ("the g5-square", "controls g5") → square highlight. Else → square highlight with neutral style. |
| 4 | Reference that is **not legal** in the position (null move gives check, piece pinned, wrong side) | | Try both sides; if still not legal, try the position *before* the current move (authors often talk about the last move's alternative). If nothing works, keep it as text. Never draw an illegal arrow. |
| 5 | **Ambiguous** piece | "the knight" when there are two knights | Only resolve if exactly one candidate fits. Otherwise text only. |
| 6 | Reference to a **future position** in a long sentence | "after 5 h6 Bc4 6 Kf4 the king reaches e5" | Numbered runs are variations, not annotations (§7.5). Square references after a run belong to that run's end position. |
| 7 | **Hypothetical** moves (would, could, if) | "if White plays g5, …" | Draw as `idea` style, never as `good`. |
| 8 | **Negated** statements | "not ...Kf7", "…Kf7 is impossible", "does not threaten g5" | Negation words within 3 tokens before the reference → no arrow (or a `bad`/`prevented` style if the verb says so). Better nothing than the opposite. |
| 9 | Several references in one sentence | "5 h6+ ♔h7 and 5 f6+ ♔h7" | Numbered → variations. For unnumbered lists ("…Kf7 or …Kg7"), draw all, max 3 arrows per comment; more → text only. |
| 10 | Long multi-move plans | "with the idea ...Bc4, ...Bf7 and ...Kg7" | Resolve each step in sequence from the current position (with null moves for the other side). Draw the first two arrows; the rest stay as chips. |
| 11 | Files, ranks, diagonals | "the h-file", "the long diagonal" | v1: highlight the file/rank/diagonal faintly, only when the text names it exactly. Phrases like "the long diagonal" map to a1–h8 or h1–a8 based on which one the mentioned piece stands on; otherwise skip. |
| 12 | Pieces by square | "the bishop on d5" | Highlight d5 if a bishop is there. |
| 13 | Capture without target | "…Bxf7" | Resolve normally; the capture square gets a red ring. |
| 14 | Promotion | "the g-pawn promotes" | If one g-pawn exists for the side, arrow from it to its promotion square, `good` style. |
| 15 | Check/mate signs, NAGs on references | "…Bf7+" | Strip `+ # ! ?` before resolving; keep them in the text. |
| 16 | Squares inside general text | "a 3–1 majority", "1-0", "f-pawn" | Only tokens that match a square, SAN or named file/rank pattern **and** aren't part of a score, a date or a number like "1-0". |
| 17 | References to *other* games or general theory | "as in the famous Réti study" | No board reference found → nothing drawn. |

### 11.4 User controls
- A toggle "Show author's ideas on the board" (on by default).
- Tapping a reference in the text always shows its arrow, even if it was not drawn automatically.
- Arrows from comments and the engine's best-move arrow use different styles so they're never confused.
- The user can also draw their own arrows with right-click drag (desktop) or long press (mobile). Not saved in v1.

### 11.5 Testing
- A table-driven test file of (FEN, side just moved, sentence) → expected annotations. Start with every reference on the sample page plus ~50 hand-written cases covering the table above.
- Precision matters more than recall. Target: ≥ 95% of drawn arrows correct; recall is not a v1 target.

## 12. Play vs computer

A training ground, not a test. The user usually plays it after the Study lesson, already knows what the position is about, and judges themselves against the engine's evaluation. There is **no grading and no book line to follow**.

### 12.1 Starting a game
- Starts from the lesson's diagram position by default, or from any position via **Play from here** (Study and Explore).
- The user picks **which side to play**: White or Black, independent of who moves first. If the computer's side is to move, it moves first.
- Computer strength: a slider from easy to full strength, using Stockfish's skill level with a depth limit (graded levels, §25.4). Default: full strength, because the point is to test the position.
- The board is oriented to the user's side by default, and can be flipped at any time.

### 12.2 During the game
- The computer replies after a short delay (~0.5 s, so the move is visible).
- **Engine analysis toggle** (off by default): evaluation bar, evaluation number, and arrows for the **best 2 moves** for the side to move. The analysis engine runs at full strength, separate from the opponent's strength setting, in its own worker.
- **Take back** undoes the user's last move and the computer's reply.
- A compact move list shows the game so far. Book moves are marked with a small book icon while the game still follows the lesson's tree, so the user sees where they left the book.
- The author's ideas (§11) are not shown during the game, to keep it a clean test.

### 12.3 End of the game
- The game runs until it ends by the rules: checkmate, stalemate, threefold repetition, 50-move rule or insufficient material. The user can also resign or stop at any time.
- End card: the result, the final evaluation, and buttons for **Copy game PGN**, **Play again** (same start and side), **Switch sides**, and **Back to lesson**.
- Games are not saved in v1 .

### 12.4 [FUTURE]
Endgame tablebase lookups for positions with ≤ 7 pieces (e.g. the Lichess tablebase API) so the evaluation shows exact "win in N" / "draw" in endgames like the sample.

## 13. Privacy, images and safety

- Images are **never stored permanently**. They are written to a temp directory (tmpfs where possible) and deleted in a `finally` block when the job ends, whether it succeeds or fails. A sweeper deletes anything older than 10 minutes as a safety net.
- Images and extracted text are not logged. Logs hold job id, timings, error codes only.
- The hosted instance documents that, when the Gemini fallback runs, the image is sent to Google. Use a **paid** Gemini API tier: Google's terms let it use free-tier API data to improve its products, which would break the "images are private" promise. Re-check the terms before launch.
- Lessons stay in the user's browser. Clearing browser data deletes them. The UI says this, and offers **Export all (JSON)** and **Import** for backup.
- Uploads: size limit, image type sniffing (not just extension), decompression-bomb limit (Pillow `MAX_IMAGE_PIXELS`), EXIF stripped, per-IP rate limits to protect the shared key.
- Copyright: users upload pages they own for personal study; nothing is published or shared by the app in v1. Add a short note in the upload screen and in the README.

## 14. Library and grouping

- Library home lists groups (one level, like folders) and ungrouped lessons. Each card shows a mini board of the start position, title, side to move and date.
- Create, rename, delete groups; move lessons between groups by drag (desktop) or a "Move to" menu (mobile).
- Rename and delete lessons.
- Sort by name or date, collapse groups, icon actions (§25.2).
- Storage: IndexedDB via Dexie. One store each for `lessons`, `groups`, `settings`.

## 15. Tech stack and licensing

| Area | Choice | License | Note |
|---|---|---|---|
| API | FastAPI, Pydantic v2, Uvicorn | MIT/BSD | |
| Chess logic (backend) | python-chess | **GPL-3.0** | See note below |
| Imaging | OpenCV, Pillow | Apache-2.0 / HPND | |
| Board classifier | PyTorch for training, ONNX Runtime for inference | BSD / MIT | Small model, CPU |
| Board reader | chessimg2pos v2 board model (downloaded, pinned SHA-256); ChessQ V6 Nano until 2026-12-14 | MIT (ChessQ was PolyForm Noncommercial) | Not vendored; replaced ChessQ before monetizing (§7.2) |
| OCR | Local OCR vision model; Gemini Flash-Lite via API | varies | Check the local model's license before making it a default |
| Frontend | React, TypeScript, Vite | MIT | |
| Board UI | chessground (Lichess board, React wrapper) | GPL-3.0 | Best mobile/touch handling, arrows and highlights built in |
| Chess logic (frontend) | chess.js | BSD-2 | PGN in/out, legal moves |
| Engine | Stockfish 19 WASM, lite single-threaded (npm `stockfish`) | **GPL-3.0** | Shipped as a separate worker file |
| Storage | Dexie (IndexedDB) | Apache-2.0 | |
| Styling | Tailwind CSS | MIT |  |

**License decision: GPL-3.0 for the whole project** (decided 2026-12-09).

Why GPL-3.0 and not MIT:
- The best chess libraries are GPL-3.0: Stockfish, python-chess and chessground (the Lichess board). An MIT project can't freely build on them, while a GPL-3.0 project can use all of them plus any MIT/BSD/Apache library.
- GPL is the usual license for open source chess software (Lichess is AGPL, Stockfish and python-chess are GPL).

What GPL-3.0 means for the monetized hosted version:
- **Charging money is allowed.** GPL does not restrict selling, subscriptions or paid features.
- **Running it as a website does not count as distributing it.** You can run a modified version on your own server without publishing your server-side changes. Only AGPL would require that, and this project is deliberately not AGPL.
- **The frontend is sent to users' browsers**, which counts as distribution, so the frontend code of the hosted version must be available under GPL-3.0. Since the frontend is the open source app anyway, this is fine. Keep anything you want to keep private (billing, quotas, admin) on the server side.
- Anyone else may also host it and charge for it. That's the trade-off of any open source license, MIT included.

**Contributor License Agreement (CLA).** Contributors sign a short CLA (e.g. the Apache-style individual CLA, collected automatically on pull requests with CLA Assistant). It keeps the owner able to relicense the code later, for example to sell a closed-source self-hosted edition or a commercial license, without asking every contributor. It is not needed for running the paid hosted site itself.

Other notes:
- Stockfish is shipped as a separate worker file with its license and a link to its source.
- Each repo file gets an SPDX header `GPL-3.0-or-later` ; the README and the app's "About" page link to the source code.
- Check the license of any AI model before making it a default. Model weights are loaded at runtime, not part of the code license, but some model licenses limit commercial use.

## 16. API (v1)

```
POST /api/v1/extract                 multipart: image, style="figurine-wb"
  → 202 { jobId }

GET  /api/v1/jobs/{jobId}?step=text  answers when there is news, or after 40 s; step (optional):
                                     the step the client already shows
  → { status: "queued"|"running"|"done"|"error",
      step: "layout"|"board"|"text"|"tree",
      lesson?: Lesson, pgn?: string,
      error?: { code, message, detail: { move?, line?, sentence? } } }

GET  /api/v1/health
GET  /api/v1/styles                  → supported book styles
```

Error codes: `BOARD_NOT_FOUND`, `BOARD_INVALID` (e.g. two white kings), `SIDE_TO_MOVE_UNKNOWN`, `TEXT_UNREADABLE`, `ILLEGAL_MOVE`, `VARIATION_UNANCHORED`, `RATE_LIMITED`, `PROVIDER_ERROR`.

Reading is lenient (2026-12-10): `ILLEGAL_MOVE`, `VARIATION_UNANCHORED` and a page with no moves (`TEXT_UNREADABLE`) no longer fail the job. The lesson keeps everything read up to that point, keeps the unread text as a comment on the last move read, and lists the problem in `Lesson.readingNotes`. The app shows a notice with a link to each spot and a mark next to the move. If a fallback reader is configured, it is tried and the reading with fewer notes is kept. The strict parser (`parse_notation(strict=True)`) is still used by the tests.

Job results are kept in memory for 10 minutes, then dropped. They contain no image.

## 17. Book style plugins

To support other book styles later without rewriting the pipeline, each style is a plugin:

```python
class BookStyle(Protocol):
    id: str                                   # "figurine-wb"
    def locate_regions(self, img) -> Regions  # diagram, side marker, text
    def side_to_move(self, marker_text, first_move_text) -> Color | None
    def main_line_signal(self) -> Literal["bold", "own-paragraph", "llm"]
    def normalize(self, text: NormalizedText) -> NormalizedText
```

v1 ships one style. Contributors add more with a fixture page and its expected PGN.

## 18. Non-functional requirements

- **Performance**: lesson screen interactive in < 1 s after open; stepping a move < 16 ms; engine starts in < 2 s on desktop.
- **Accessibility**: keyboard control for everything, screen-reader text for moves ("Black king to e7"), color is never the only signal for NAGs, WCAG AA contrast.
- **PWA from v1**: installable (manifest, icons, splash screen) so it can be added to a phone's home screen. The service worker caches the app shell and engine files; a signed-in library can be read offline from a copy in the browser, but changes and imports need a connection.
- **Browsers**: latest two versions of Chrome, Firefox, Safari, Edge; iOS Safari 17+, Android Chrome.
- **Self-hosting**: one `docker compose up` brings up frontend + backend with the local OCR model and ChessQ Nano; setting `GEMINI_API_KEY` enables the Gemini fallback.
- **Tests**: backend unit tests per pipeline step, golden-page tests (image → PGN must equal fixture), frontend unit tests for tree navigation and play-vs-computer game flow, a Playwright smoke test for import → study → play vs computer.

## 19. Scope

### v1 (MVP)
- Import one image with one diagram, reference style only.
- Board → FEN (ChessQ Nano), side to move (marker + "..." rule), text → normalized markdown (local OCR model, Gemini fallback), deterministic tree parser, legality validation with clear errors.
- Lesson screen with Explore, Study (with hidden-until-reached text and Guess the move), Play vs computer; engine toggle with eval bar and best-2 arrows; flip; variation navigation with breadcrumbs and back-to-split.
- Comments placed at the right moves; NAG badges; auto arrows/highlights with the conservative rules in §11.
- Play vs computer from any position, either side, until the game ends.
- Browser storage, one-level groups, Copy PGN, JSON backup export/import.
- Mobile-friendly layout, installable PWA.
- Temp-only images, rate limiting, hosted-key config.

### Later (in rough order)
1. Review/correction screen before the lesson is built (board editor, FEN, tree editor).
2. Lessons from several images (continue a lesson across pages) and several diagrams per page.
3. Automatic repair of misread moves using legal-move matching.
4. More book styles (letter algebraic, other diagram fonts, two-column layouts).
5. AI rewording / "explain simpler", then narration (TTS).
6. Accounts and cloud sync (Postgres), share links, Lichess study export.
7. Progress tracking and spaced repetition.
8. Bring-your-own-key and billing on the hosted instance.

## 20. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Repo, CI, docker compose, lesson schema, sample fixture | Fixture PGN loads in a stub frontend |
| M1 | Frontend lesson screen from fixture JSON (Explore + Study) | Sample page fully navigable, incl. variations |
| M2 | Stockfish WASM + Play vs computer | Sample position playable as either side to the end, eval bar and best-2 arrows work |
| M3 | Board → FEN (ChessQ Nano) + side to move | ChessQ benchmarked on ~50 book diagrams; sample diagram correct |
| M4 | Text reader providers + benchmark | Default local model chosen with numbers |
| M5 | Notation parser + validation | Sample image → PGN equals fixture |
| M6 | Arrow/highlight resolver | Annotation test table passes |
| M7 | Library, groups, export, mobile polish, PWA | v1 release |
| M9 | Board editor and position review (§22) | A position can be set up by hand, from a FEN or from a board photo, and opened in Explore or Play; every import is reviewed in the editor before the text is read |
| M10 | Landing page (§23) | `/` explains the app with animated demos built from the real board and sample lesson, and every call to action opens a working part of the app; the library moves to `/library` |
| M11 | Whole-book PDF import (§24) | A PDF opens in the book viewer with every lesson outlined; one click turns a region into a Study lesson or loads its position in Explore, both through the position review; photos and PDF regions share one import pipeline |
| M12 | Library, editor and analysis upgrades (§25) | Library sorts and collapses groups; header has Analysis, Play and Set up a position; saved passwords fill; board photos can be taken and cropped; tray pieces drag onto the board; Explore keeps every variation with Copy PGN; computer levels are graded |

Detailed tasks for each milestone are in `tasks/M0-…M12-….md`. (There is no M8: the number was kept free for v1 hardening work.) Doing the frontend first (M1–M2) against a hand-made fixture lets the learning experience be tested before the AI pipeline is ready.

## 21. Decisions log and remaining questions

Decided 2026-12-09:
- Quiz mode replaced by **Play vs computer**: no grading, either side, open until the game ends; engine toggle with eval bar and best-2 arrows.
- **Guess the move** is in v1. "Practice all book replies" is dropped.
- Failed text extraction → the board alone opens in Explore with the engine and Play vs computer.
- Unreached Study text is **hidden**, including the intro.
- **PWA** from v1; the library is readable offline, changes need a connection.
- Text: **local OCR vision model**; LLM when needed: **Gemini Flash-Lite** with an API key.
- Board: **ChessQ V6 Nano** for now (non-commercial license, to be replaced before monetizing).
- Reference server 4 vCPU / 8 GB, no GPU; analysis ≤ 60 s.
- License GPL-3.0-or-later + CLA; usual annotation symbols.

- Play vs computer: full strength by default, take back allowed, games not saved.
- The default local OCR model is picked by the M4 benchmark.
- App name: **PlayChessBooks**.

No open questions remain. The implementation plan is in `tasks/` (one file per milestone).

## 22. Board editor and position review (M9)

Added 2026-12-09. One **board editor** component, used in two places:

1. **Its own page** (`/board`, "Set up a position" in the library): set up any position, then open it in **Explore** (analysis with the engine) or **Play vs computer**.
2. **Position review in the import flow** (§5.1): after the board is read from the photo, the user checks and fixes it before the text is read. The text is then parsed from the confirmed position, so a misread piece can no longer break the move tree.

### 22.1 What the editor can do
| Feature | Details |
|---|---|
| Move pieces | Drag pieces on the board. Drag a piece off the board to remove it. |
| Add pieces | A palette with all 12 pieces: pick one, then tap or click squares to place it (it stays selected until tapped again). |
| Remove pieces | An eraser tool in the palette, or drag off the board. |
| Clear / Start | **Clear board** (kings stay off, so the position is not legal until both are placed) and **Starting position**. |
| Flip | Flip the board (doesn't change the position). |
| FEN | A FEN field always shows the current position; typing or pasting a FEN loads it when it parses. |
| Who is to move | White / Black. |
| Castling | Four checkboxes (White O-O, O-O-O; Black O-O, O-O-O), enabled only when the king and that rook are on their home squares. |
| En passant | Not editable in v1; set to "-" (a book diagram rarely needs it). |
| Board photo | Upload or take a photo of a diagram; the board is read (§7.2) and loaded into the editor with unsure squares ringed. |

### 22.2 Legal positions only
The "Continue" actions (Explore, Play, Confirm) are disabled until the position passes every check, and the editor lists what is wrong in plain words:
- exactly one white king and one black king;
- no pawns on the first or last rank;
- at most 8 pawns and 16 pieces per side, and no more extra pieces than missing pawns allow (e.g. 3 queens need at least 2 missing pawns);
- the side **not** to move is not in check;
- the side to move is not checked by three or more pieces, or by two pieces in an impossible way (e.g. two pawns);
- castling rights match the king and rook squares.

### 22.3 Review step in the import flow
- `POST /api/v1/board` (image) reads only the board and the side marker, and returns `{fen, lowConfidence: [squares], flipped}` within a few seconds. The image is kept in memory only and dropped after the response.
- The review screen shows the photo next to the editor, rings the unsure squares, and says how many there are ("2 squares were hard to read: check e4 and g7").
- **Looks right, read the text** sends the image again with `startFen` to `POST /api/v1/extract`; the server skips board reading and trusts the confirmed position (side to move included).
- "Open in Explore" and "Play vs computer" are also offered at this step, for a user who only wants the position.

### 22.4 Not in v1
Editing en passant and move counters, a position search ("find this position in my library"), and reviewing the text (moves) before the tree is built.

### 22.5 Load a PGN
Added 2026-12-26, on `/board` only (not in the import review). A PGN field under the FEN field takes a pasted PGN, a chosen `.pgn` file or a dropped one.
- The board goes to the **last position** of the main line. **Analyse in Explore** opens there with the whole game: moves, variations, comments and symbols. **Play vs computer** starts from that position.
- Editing the board afterwards leaves the moves out, since they no longer lead to it. The field says so and offers **Load the PGN again**.
- Reading is lenient (`lib/pgnRead.ts`): a move that can't be played ends its line, the moves before it are kept, and the field says where it stopped. Of several games, the first is loaded.
- The game opens as an unsaved lesson, so **Save to library** keeps it, and Study with Guess the move works on it.

## 23. Landing page (M10)

Added 2026-12-09. A first-time visitor lands on `/` and should understand in a few seconds what the app does, then try it without signing up.

### 23.1 Routes
- `/` is the landing page. The library moves to `/library`; the logo goes to `/`, and every "Library" link goes to `/library`.
- The PWA `start_url` becomes `/library`, so an installed app opens straight to the user's lessons.
- For a signed-in reader, **Open Library** takes the place of **Start free**, on the landing page and on every other public page. (Changed Jan 2027.)

### 23.2 Content
| Section | What it shows | Call to action |
|---|---|---|
| Hero | Headline and one-line pitch next to the main animation: a printed book diagram with its notation comes alive. The board gains colour, the moves in the text are highlighted one by one as they are played, and the author's idea is drawn as an arrow. | **Try the sample lesson**, **Import a book page** |
| How it works | Three steps, in order: photograph a page, check the board, study the lesson. | |
| Study | Author's text stays hidden until the move is reached; guess the move first. Animated: a wrong guess is rejected, the right one is played, then the author's comment appears. | **Try the sample lesson** |
| Play vs computer | Play the position against Stockfish from either side, with the eval bar and best-move arrows. Animated: moves played, eval bar moves, engine arrows. | **Play the sample position** |
| Set up a position | Board editor: pieces placed one by one until the position is legal. | **Set up a position** |
| Read a whole book (M11, §24) | A PDF page scrolls by and lesson borders are drawn around each diagram and its notes, one is clicked, its board lifts out into the position review, then the Study lesson. | **Open a PDF book** |
| Private and open source | Lessons stay in the browser, photos are deleted after reading, GPL-3.0 source on GitHub. | **View the source** |

### 23.3 Animation rules
- Every animation uses the real chessground board and positions from the public sample lesson, so what the visitor sees is what the app does.
- Demos play only while on screen and loop. The hero has a visible pause button (WCAG 2.2.2).
- With `prefers-reduced-motion`, each demo shows its final frame and nothing moves.
- Animations are decorative: the text next to each one says the same thing, and the boards are hidden from screen readers.

### 23.4 Look
- Ink-on-paper theme taken from chess books: ink blue text on a cool page white, and a highlighter yellow to mark moves (as a reader marks a book). Boards and arrows use the app's own colours, so the demos match the app.
- Literata (open source book typeface, SIL OFL, self-hosted through Fontsource, so no third-party font requests) for headings and book text; the app's system font for buttons and small text.
- Mobile first: one column on phones, the hero board above the fold.

### 23.5 Not in M10
Screenshots or video of the import flow, testimonials, pricing (comes with the hosted version), translations.

## 24. Whole-book PDF import (M11)

Added 2026-12-10. A user opens a whole chess book as a PDF, sees its pages in a viewer, and the app outlines every lesson on each page. One click on a lesson turns it into an interactive lesson. It is the same import as a photo of one page (§5.1), only the page and the crop come from the PDF.

Status 2026-12-10: implemented (tasks M11-01 to M11-25 and M11-27). Still open: the real-book benchmark (M11-26) and the 300-page phone performance check (M11-28).

### 24.1 What counts as a lesson on a page
A **lesson region** is one diagram plus the text that belongs to it: the label and W/B marker beside the diagram, the caption, and the explanation with moves below it, down to the next diagram or heading in the same column. This matches the reference style (§4).

| Case | Region |
|---|---|
| One diagram with text below | Diagram top to the next diagram (or the end of the column) |
| Text continues in the next column or on the next page | The region has a box for each column; each is cut out on its own (docs/split-lessons.md). At most 20 parts |
| A title over two columns, with the game under it in both | A box for each column, under the title: the left one, then the right |
| Exercise pages (several diagrams, short captions, answers elsewhere) | One region per diagram, marked **position only** |
| A game with a title and no diagram ("Game 12", players' names over move 1), on a page with text | From its title to the next title, heading or diagram that isn't part of it. Read from the starting position |
| Diagrams printed among the moves of such a game | Inside the game's region, not lessons of their own. The next page's diagrams too, while the move numbers go on |
| Several diagrams in a lesson that starts at a diagram | One region per diagram; **Join with the lesson above** makes them one |
| Intro text, chapter titles | No region. The reader can start a lesson anywhere with **Start a border here** |

### 24.2 User flow
1. **Library → Open a PDF book** (and on the landing page). The user picks or drops a PDF. The PDF is opened **in the browser** with pdf.js; the whole file is never uploaded.
2. The **book viewer** (`/book/:bookId`) shows the pages in a scrolling, virtualized list (only visible pages are drawn), with a page jump field, zoom, and thumbnails on desktop.
3. As pages come into view, lessons are found (§24.3) and outlined with a **rectangular border**. A small badge counts lessons per page; the thumbnail strip shows which pages have lessons. Already imported regions get a check mark and open the saved lesson.
4. Hover (desktop) or tap (mobile) highlights a region. Clicking it opens a small menu where the reader clicked, on any page of the lesson, without moving the page (from the keyboard: at the border's top left corner). It stays on screen near the edges, and scrolls and zooms with the page. A click anywhere outside it, or Escape, closes it:
   - **Turn into a lesson**: the full import. Read the board → **position review** (§22.3, the same screen as a photo import, with the region crop next to the editor) → read the text → the lesson is saved in the book's group and opens in **Study**.
   - **Just load the position**: read the board → **position review** → the position opens in **Explore** (with the engine and Play vs computer), not saved unless the user saves it. Position-only regions offer only this.
   - **Adjust the border**: drag the corners when the region is wrong (missed text, two lessons merged). On a lesson with several parts this is the part the menu was opened on. Enter or **Save the border** keeps the new size, Escape or **Cancel** leaves the old one; a click elsewhere on the page changes nothing. The new box is remembered for this book, and no earlier split cuts it again.
5. After a lesson is made, or opened from its border, **Back to the book** opens the book with that lesson's border in view (from its start when it is taller than the screen). Opened any other way, a lesson's back button goes to the library, and "Next lesson in the book" keeps whichever of the two the lesson before it had.
6. A user can also draw a region by hand (drag a rectangle) where nothing was found.
7. **Split here** (in a border's menu) and **Start a border here** (on a click on text outside every border) starts a lesson at the clicked line, at the first line of the title it is in, or above the diagram that was clicked. The border it was in ends there and keeps its lesson; the new one gets the text from there on. On a page with text the app then looks through the book for titles like it (the same label, two players, or the same font and size) and offers to start lessons at all of them. On a scan without text the line is found from the page's picture. **Join with the lesson above** does the opposite, also for borders drawn by hand. Where it can't be used it is greyed out, with the reason under it: a lesson was already made from the border, no lesson is above it on this page or the one before, or the two have more than 20 parts together. Both have an **Undo**.

**Landing page (§23):** the hero gets a second call to action, **Open a PDF book**, next to **Import a book page**; "How it works" step 1 becomes "Photograph a page or open a PDF"; a new **Read a whole book** section (see the §23.2 table) shows the outlining with a `ScriptedBoard`-style animation over a page drawn from the public sample lesson (no real book page, for copyright). The landing page detects nothing itself.

Decided 2026-12-10: both choices go through the position review page; only "Turn into a lesson" reads the text and ends in Study, "Just load the position" ends in Explore (board, engine and Play vs computer, like board-only lessons from M9).

### 24.3 Finding lesson regions
Detection runs **per page, lazily**: the pages on screen first, then a few pages ahead. Results are cached in the browser by the PDF's fingerprint, so a book is never scanned twice.

Steps for one page:
1. **Render** the page in the browser with pdf.js at a detection size (long side ~1600 px, grey JPEG, ~150–250 KB).
2. **Text layer** (born-digital PDFs only): `page.getTextContent()` gives text runs with font names and positions. This is free and exact, and is used three ways: text block boxes for grouping, a "has bold moves" signal (position only vs lesson), and the text itself (§24.5).
3. **Find diagrams** on the server: `POST /api/v1/regions` with the page image. It uses the M3 board finder, generalized to return **every** board on the page (`find_boards`), each with its box and checker score. This is classical OpenCV, ~0.1–0.3 s per page on one CPU core, no model.
4. **Group text with diagrams** (deterministic, in the backend so photos and PDFs share it):
   - find columns with a vertical white-space projection;
   - in reading order (column by column, top to bottom) each diagram starts a region that takes the side marker and label beside it, the caption, and every text block below it until the next diagram, a heading (larger or centered line, from the text layer when present) or the end of the column;
   - a region that reaches the end of the last column continues at the top of the next page, until the first diagram or heading there (needs the next page's result, so the viewer asks for it);
   - text blocks come from the text layer when present, otherwise from a morphological line/block segmentation of the image (dilate, connected components), the same way §7.1 finds the text part today.
   - on a page with text, a game's title starts a region too (added 2026-12-27): a short centred line, or several, with White's first move or a "White / Black" header under it, or a label like "Game No. 12" (`pipeline/titles.py`). No model is used. A title right over a diagram is the diagram's caption.
5. **Score** each region: high (diagram + text with move numbers), position only (diagram + a short caption), low (unusual layout). Low regions are drawn with a dashed border and the menu says "Check the border first".

**Option for later, not v1:** a document layout model (e.g. PP-DocLayout, Apache-2.0, ONNX builds exist) for books where rule-based grouping fails. It would sit behind a `RegionDetector` interface like `BoardReader`. Avoid DocLayout-YOLO class models with AGPL code or weights.

**Option for later, not v1:** run detection in the browser (it is only thresholds and contours) so no page image leaves the device until the user picks a lesson. v1 keeps it in Python so there is one implementation of the board finder.

### 24.4 From a region to a lesson: the same pipeline as a photo
When the user picks a region, the browser renders **only that region** at reading resolution (~300 dpi equivalent, long side ≤ 2500 px, the same `MAX_SIDE` as photos), stacks continuation boxes into one image, and hands it to the **existing import flow**:

```
photo ──────────────────────────────┐
                                    ├─► ImportSource ─► POST /board ─► review (§22.3) ─┬─► POST /extract ─► Study
PDF region crop (+ text layer) ─────┘                                                   └─► Explore (position only)
```

Nothing after the crop knows whether it came from a camera or a PDF. That is the main design rule of this milestone (§24.7).

One exception: a border may hold only text. When `POST /board` answers `BOARD_NOT_FOUND` for a PDF region, the review says that there is no board and offers **Read from the starting position** and **Set up the board by hand** (the §22 editor). `POST /extract` then gets the chosen `startFen` and reads the whole image as text. Every other board that can't be read (any photo, or `BOARD_INVALID`, `TIMEOUT`, `MODEL_MISSING` or `PROVIDER_ERROR` for a PDF region) opens the §22 editor on the normal starting position, with a note to set it up by hand. Errors that aren't about the board (no connection, signed out, rate limit, not an image) keep **Try again**, next to **Set up the board by hand**.

### 24.5 Text layer as a text source
A born-digital PDF already contains the text, so OCR (≤ 45 s per lesson on the reference server) can be skipped:
- The browser sends the region's text runs (`textLayer`: text, font name, bold flag, box) with the crop to `/extract`.
- The backend turns them into the same **normalized markdown** as OCR (§7.4): bold from the font name/weight, paragraphs from line gaps, figurines through a **font map**. Chess books often draw figurines with a special font whose characters are plain letters or private-use code points; each book style keeps a table of known figurine fonts (e.g. fonts whose name contains "Chess", "Figurine", "Merida", "Diagram") and their character → K/Q/R/B/N mapping.
- The normal parser and validation run. If the text-layer reading fails (`ILLEGAL_MOVE`, `VARIATION_UNANCHORED`, `TEXT_UNREADABLE`) the pipeline falls back to OCR, then Gemini, with the same retry rule as today. So a bad text layer costs time, never correctness.
- Scanned PDFs (no text layer, or only an OCR layer of poor quality) use OCR as today. An OCR text layer from a scanner is **not** trusted for moves; it is only used for block boxes.

Diagrams drawn with a diagram font (the board is text in the PDF) could be read exactly from the text layer as well. That is a later step; v1 always reads the rendered board with the board reader, then the user reviews it.

### 24.6 Storage, library and privacy
- **The PDF stays in the browser.** Only page images (for detection) and region crops (for reading) are sent, under the same rules as photos (§13): memory or tmpfs only, deleted after the response or job.
- A **book** record is kept in IndexedDB: `{ id, fingerprint, title, pageCount, groupId, regions (cached per page), lessonByRegion, lastPage, file? }`. The PDF file itself is stored only if the user ticks **Keep this PDF in this browser** (books can be hundreds of MB; the UI shows the size). Otherwise reopening asks for the file again and checks the fingerprint.
- Each book gets its own **group** (§14) named after the book; lessons made from it land there. The library shows book groups with an **Open book** button.
- Lessons get an optional `source.book = { bookId, title, page, regionId }` so the lesson menu can say "From *Title*, page 112" and link back.
- Limits: PDF up to 500 MB opened locally; password-protected PDFs ask for the password (pdf.js); DRM e-books (Kindle, Adobe DRM ePub) are not supported. Copyright note as in §13.

### 24.7 Architecture: one pipeline for photos and PDF regions
Today the photo import works, but it was built for exactly one image with one diagram. These are the places that must change so the PDF feature reuses it instead of copying it.

**Backend**

| Today | Problem for PDFs | Change |
|---|---|---|
| `layout.find_board` returns the largest board | A page has many boards | `find_boards(gray) -> list[BoardHit]`; `find_board` becomes "the largest of `find_boards`" |
| `layout.split_page` guesses marker and text boxes from the whole image | Needs to work on a region, and the region grouping needs the same rules | Split into `detect_regions(page) -> list[LessonRegion]` (§24.3) and `split_region(img, region) -> Layout`. A photo is a page with one region, so `split_page(img) = split_region(img, detect_regions(img)[0])` |
| `BookStyle.locate_regions` returns one `Layout` | | `BookStyle.detect_regions` + `BookStyle.split_region`, plus `font_map` for text layers |
| `analyze(data, readers, style, progress, start_fen)` reads text with one hard-coded fallback | A third text source (the text layer) would add another branch | `analyze(source: LessonSource, ...)` where `LessonSource = {image, start_fen?, text_layer?}`, and an ordered list of **text sources** (`TextLayerSource`, `LocalOcrReader`, `GeminiReader`) tried by one loop with the `RETRYABLE` rule |
| Routes: `/board` and `/extract` | | Add `/regions`. `/extract` accepts an optional `textLayer` JSON field. Upload checks stay in `_read_upload` |
| One rate limiter (20/hour) | Detection is cheap and called per page | Separate buckets: `RATE_LIMIT_PER_IP` for reading, `REGIONS_RATE_LIMIT_PER_IP` (e.g. 600/hour) for detection |

**Frontend**

| Today | Problem for PDFs | Change |
|---|---|---|
| `ImportScreen` (320 lines) holds the file picker, board reading, review, job polling and errors in one component | The book viewer needs the review, progress and error parts without the picker | Move the flow into `lib/importFlow.ts` (a small state machine: `readingBoard → review → reading → done | error`) and `useImportFlow(source)`. UI parts become `ReviewStep`, `ImportProgress`, `ImportError`. `ImportScreen` keeps only the picker |
| The import state lives inside `ImportScreen` | The PDF viewer must hand a crop to the review page | An `ImportSource = { image: Blob, preview: string, textLayer?, origin: {kind:'photo'} | {kind:'pdf', bookId, page, regionId} }` kept in memory (like `lib/unsaved.ts`), and a route `/import/review` that runs `useImportFlow` on it. Photo and PDF both navigate there |
| Two drop zones (`ImportScreen`, `BoardImageDrop`) with their own drag, paste and file checks | A third one for PDFs | One `FileDrop` component (drag, click, paste, camera, `accept`, size limit); the three screens configure it |
| `startExtract` and `readBoard` repeat the `FormData` + error handling | `detectRegions` would repeat it again | One `postForm(path, fields)` helper in `lib/api.ts` |
| `openPosition` saves an unsaved board-only lesson | "Just load the position" needs it with a return link | `openPosition(fen, mode, { title, backTo })` |
| After import, `navigate('/lesson/:id')` | Must open Study and remember the book | Flow result decides: Study for a lesson, Explore for a position, with `?back=/book/:id#page-112` |
| `Lesson.source` has `bookStyle` and `diagramLabel` | | Add optional `book` (additive, `schemaVersion` stays 1; Pydantic model is the source of truth, regenerate TS types) |
| Dexie v1: `lessons`, `groups`, `settings` | | Dexie v2 adds `books` (and `bookFiles` for kept PDFs) |

Shared rule: the region grouping lives in the backend only; the frontend only draws boxes it gets back, so the photo path (which also calls `detect_regions`) and the PDF path can't drift apart.

### 24.8 API additions
```
POST /api/v1/regions                multipart: image (one page), style, textBlocks? (JSON: boxes from the text layer)
  → 200 { regions: [ { id, boxes: [ {x0,y0,x1,y1} ], boardBox, markerBox?, kind: "lesson"|"position", score,
                       continues: "next-page"|null } ],
          columns: [ {x0,x1} ] }      # coordinates in 0..1 of the page, so any render size works

POST /api/v1/extract                + textLayer? (JSON: [{text, font, bold, box}]) from a PDF region
```
Since 2026-12-27 `boardBox` is null for a game that starts at its title, and the answer has `gameLead` (`{parts, continues}`: how such a game from the page before goes on here, past the diagrams that belong to it) and `rest` (text that belongs to no lesson).

The `/regions` image is never stored, like `/board`. Cross-page continuation is resolved in the browser: when a region of page N says `continues: "next-page"`, the viewer takes the first text boxes of page N+1 above its first diagram.

### 24.9 Cost and performance
| Step | Where | Cost |
|---|---|---|
| Open and render pages | Browser (pdf.js in a worker) | Free for the server. pdfjs-dist is Apache-2.0, loaded only on the book route (~1.5 MB with its worker) |
| Find regions | Server, OpenCV | ~0.1–0.3 s CPU and ~200 KB upload per page. A 300-page book scanned fully: ~1–1.5 CPU-minutes, ~60 MB upload. Lazy scanning means most users scan far less |
| Read the board | Server, ChessQ ONNX | Same as a photo: < 3 s |
| Read the text, born-digital PDF | Server, text layer | < 0.1 s, no model, no Gemini cost |
| Read the text, scanned PDF | Server, local OCR or Gemini | Same as a photo: ≤ 45 s local, or one Gemini Flash-Lite call |

So a PDF import is usually **cheaper** than a photo import, because text layers skip OCR. The work is only done for lessons the user picks; there is no "convert the whole book" in v1 (it would be hours of OCR on a scanned book and a large Gemini bill on the hosted instance).

Mobile: pdf.js renders one page at a time at screen size, pages off screen are released. Big scanned books (300 dpi images) can still be slow on old phones; the viewer shows a spinner per page rather than blocking.

### 24.10 Open questions
1. Keep the PDF in the browser by default, or ask each time? The plan asks, unchecked by default, because of size.
2. A "Turn every lesson on this page into lessons" button: useful for born-digital books (cheap), expensive for scanned ones. Proposed for after M11.

### 24.11 Not in M11
Whole-book batch conversion, EPUB, reading diagram fonts from the text layer, a layout model, detection in the browser, other book styles (the region rules are tuned for the reference style; two-column books are handled, but unusual layouts may need manual borders).

## 25. Library, editor and analysis upgrades (M12)

Added 2026-12-12 at the user's request. Fourteen changes in four areas. The rule for all of them: **build on code that already exists** rather than adding new components; each item below names what it reuses. Tasks are in `tasks/M12-library-editor-analysis.md`.

### 25.1 Navigation
- The signed-in header (`TopBar`) has, next to the logo, **Library** (in the primary colour, filled on the library) and a **Tools** dropdown: Play vs Stockfish, Analyze, Set up position (with image), Upload a book page, Open a PDF book. On the right, the account as a circle with its initials, and the theme toggle. About is in the footer. (Changed Dec 2026; it used to be links with a phone Menu.)
- The signed-out header shows **none** of these app links (no Library, no Set up a position, no Analysis, no Play): only About and Sign in. The landing page header shows only **Library** of these, and only when signed in. The landing page body links to `/library` only for a signed-in reader (**Open Library**, §23.1), and never to `/board`.
- New routes: `/analysis` (Explore on the starting position, §25.4) and `/play` (a full game against Stockfish from the starting position, §25.4). Both need an account like every other app screen; both accept `?fen=` to start from another position.
- Reuses: `TopBar`, `NAV_LINK`, the router, `openPosition`/`boardOnlyLesson` and the existing lesson screen.

### 25.2 Library page (`/library`)
| Change | Detail | Reuses |
|---|---|---|
| Top buttons | Only **Import a page** and **Open a PDF book**, the same size side by side. "Set up a position" moves to the header (§25.1) | `Link`, button tokens |
| Search row | The search field, then **New group** to its right. New group opens an inline name field with **Create** and **Cancel** (Esc also cancels) | `NewGroup` |
| Continue | Under the search row, right-aligned, a real button: "Continue: *lesson title*" | `lastLessonId()` |
| Sort | One **Sort** menu for groups and the lessons inside them: Newest first (default), Oldest first, Name A–Z, Name Z–A. Groups sort by `createdAt` and name; "Not in a group" always comes last. The choice is kept in the account settings (`library:sort`) | `repo().putSettings` |
| Collapse | Each group heading has a chevron that hides or shows its lessons; one **Collapse all / Expand all** button next to Sort. Collapsed groups are kept in the account settings (`library:collapsed`). A search expands every group while it is active, so matches are never hidden | |
| Hide done | A **Hide done** checkbox next to Sort leaves finished lessons out of the cards and the book's contents. Group counts, progress bars, PGN files and share links still include them, and each group says how many are hidden. The choice is kept in the account settings (`library:hideDone`). A search shows done lessons too. **Mark as done** / **Mark as not done** under **More** on a card sets it by hand; Guess the move scores are kept | |
| Group actions | **Open book** (for a book's group), **Rename** and **Delete** become icon buttons at the right end of the group heading, with tooltips and aria-labels. Delete still asks once ("Delete group? Lessons are kept") | `renameGroup`, `deleteGroup` |
| Lesson actions | **Rename** and **Delete** become small icon buttons right-aligned on the lesson's title row. "More" keeps **Move to** and **Copy PGN** | `renameLesson`, `deleteLesson` |

### 25.3 Accounts, import and board photos
- **Saved passwords:** the sign-in and sign-up forms must let the browser's password manager fill and save the email and password. The email field gets `name="email"`, `id`, and `autocomplete="username"` (password managers key on *username*, an email works as one); the password gets `name="password"`, `id`, and `current-password` / `new-password`. The form gets `method="post"` and `action` (never used: submit is handled in JS) so Safari treats it as a login form, and the email field keeps its value when switching between sign in and sign up.
- **New group while importing:** the Group menu on `/import` gets a last option **New group…**. Choosing it shows an inline name field with Create and Cancel; Create makes the group (`createGroup`) and selects it. Reuses `NewGroup` from the library (moved to a shared `GroupPicker`/`NewGroupForm` component).
- **Camera for board images:** the board image box on `/board` gets **Take a photo** (`<input capture="environment">`, as on `/import`) next to choosing a file. After any image is picked (photo, file, drop or paste), the **crop frame** appears first, as on the page import, and **Read the board** sends only the cropped part. Reuses `PhotoCropper`, `lib/crop.ts` (`cropImage`) and `readBoard`.

### 25.4 Board editor, Explore and Play
- **Drag pieces from the trays** (§22): a piece in a tray can be dragged straight onto a square, as well as tapped to pick it and then tapping squares. A dropped or tapped piece **replaces** whatever stands on the square. Reuses chessground's own `dragNewPiece` (the way the Lichess editor does it), so no drag code of our own. This reverses the M9 note that dragging from the palette was dropped.
- **Explore keeps every variation:** moves played in Explore that are not in the book are no longer one throw-away "your line". They are added to the lesson's move tree as **your moves**: every line you try is kept, alternatives branch like the book's variations, and the move tree shows the book moves and your moves together (yours in violet, as before). Clicking any move goes there; ← → and the other step keys work in your lines too. **Delete this line** removes the variation from the current move onward; **Clear my moves** removes them all.
  - Saved lessons keep your moves in the account settings (`explore:<lessonId>`: a flat list of `{id, parentId, uci}`), so they come back when the lesson opens again. Unsaved positions, the sample and the analysis board keep them until the page is left (Copy PGN keeps them).
  - Study mode is unchanged: it uses the book's tree only, and off-book moves there stay a temporary line.
  - Reuses the lesson tree (`indexTree`, `node`, `pathTo`), `MoveTree`/`InlineLine`, the step keys and `useGameEnd`.
- **Copy PGN in Explore:** a button under the move tree copies the book moves and your moves as one PGN, your lines as variations. Reuses `lessonToPgn` on the lesson with the merged tree.
- **Game result banner:** in Explore the result banner (checkmate, stalemate, draw) moves from the top of the panel to the end, after the moves and the "Your line" box. Reuses `GameEndNotice`.
- **Analysis board:** **Analysis** in the header opens Explore on the starting position (`/analysis`), with the engine, the move tree and Copy PGN. Reuses `boardOnlyLesson` and the lesson screen.
- **Full game vs Stockfish:** **Play** in the header opens Play vs computer from the starting position (`/play`): pick a side and a strength, play a whole game. At the end, **Analyse in Explore** opens the game's moves in Explore as your line, so it can be checked with the engine. Reuses `playStore`, `PlayPanel` and the end card.
- **Computer strength:** checked on 2026-12-12 with `frontend/scripts/engine-strength.mjs` (Stockfish 19 lite, the app's own build; every level picks a move in test positions from engine self-play, and each move is scored by a depth-12 search). The old levels changed the engine's moves but were not graded (42 positions): Beginner (skill 0, 100 ms) lost 69 centipawns a move on average, about the same as Expert 2000 (63), and Club 1400 (`UCI_Elo`) lost more (83) than Beginner. The levels now use **skill level plus a depth limit** (as Lichess does), which grades them (140 positions):

| Level | Stockfish settings | Avg loss per move | Moves losing > 2 pawns |
|---|---|---|---|
| Beginner | Skill 0, depth 1 | 87 cp | 15 / 140 |
| Casual | Skill 3, depth 3 | 58 cp | 8 / 140 |
| Club | Skill 6, depth 5 | 54 cp | 7 / 140 |
| Strong club | Skill 10, depth 8 | 34 cp | 2 / 140 |
| Expert | Skill 14, depth 10 | 21 cp | 1 / 140 |
| Master | Skill 18, depth 14, ≤ 0.9 s | 13 cp | 0 / 140 |
| Full strength | Skill 20, 1.5 s | 10 cp | 0 / 140 |

  Each label shows a rough Elo estimate, e.g. "Club (1400)": Beginner 800, Casual 1100, Club 1400, Strong club 1700, Expert 2000, Master 2300, Full strength 2800+. They are not measured against people. They follow Lichess's ratings for its own skill-plus-depth levels (these levels search a little deeper at the same skill) and the average loss per move above. The setup card says they are rough estimates.
- **Reset board and Edit position** (Play vs computer): **Reset board** goes back to the starting position of a game with the same side and strength; during or after a game it starts a new game there at once. **Edit position** opens the board editor (`/board?fen=`) on the position the board shows, from where **Play vs computer** comes back to a game.

### 25.5 Not in M12
Saving your Explore moves into the lesson itself (they live in the settings), sharing them in share links, renaming or annotating your moves, saving Play games to the library, clocks.

## 26. Guided tours
The first time a reader opens the PDF view (§24.2) or Study mode (§10), a short tour shows them around: one card a step, beside what it is about, which is lit while the rest of the screen is dimmed.

- **Short on purpose:** at most six steps, in the order a new reader needs them. A step has one idea; related controls share it. What is worth finding but not worth a step is a tip on the screen's **?** sheet, which also has the keys and **Take the tour of this screen**. The last step points at the **?**.
- **When it opens:** once the screen shows what its first step points at, no dialog is open, nobody is typing, and the reader isn't in the middle of something (an open border menu, a drawing, on the way to the next lesson). On a lesson that opens in another mode it waits for Study.
- **What is missing:** a step whose things aren't on screen is left out and not counted (the coach, for example). A border may still be being looked for, so its two steps then say what will come, and light the border when it appears.
- **What remembers it:** Skip, Escape or the last card set `tour:book` or `tour:study` in `user_settings` and `pcb-tour:...` in the browser's storage. Signed in, no other device shows it again. Signed out (the sample, famous games) only the browser remembers. Leaving the screen half way doesn't count as seen.
- **The page under it waits:** the tour is a modal `<dialog>`, so clicks, Escape and the lesson's keys don't reach the page. Focus is on **Next**, and a screen reader hears each step.
- **One more tour:** its id and steps in `frontend/src/content/tours.ts` (every word is there, for translation), `data-tour="name"` on what the steps point at, and `<Tour id ready />` on the screen.

Pictures of every step: [screenshots/tour](screenshots/tour).

### 26.1 What each screen can do, and where a new reader learns it

| PDF view | Where |
|---|---|
| Borders found as you scroll; press one, **Turn into a lesson** | Step 1 |
| A border's menu: Split here, Adjust, Add where it goes on, Join, Remove | Step 2 (shows the menu) |
| **Start a border here** at a title; **Draw a border** | Step 3 |
| Page number, bookmarks, the list of pages with lessons, opening where you left off | Step 4 |
| **Book** menu: keep the PDF, look for lessons again, remove the book | Step 5 |
| Just load the position; the same start at similar titles; dashed borders; Started and Done marks; Enter and Escape | ? sheet |
| Undo, Retry, Look for lessons again, saving | Said by the page when they matter |
| Zoom, theme, back to the library | Not explained |

| Study mode | Where |
|---|---|
| Hidden text, guessing on the board, Hint, Show the move | Step 1 |
| Moves in the text, the hover board, underlined moves and squares | Step 2 |
| The move buttons, side lines, arrow keys or swiping, flip, engine | Step 3 |
| Guess on or off and as which side, auto-play, hide side lines, author's ideas, reveal all | Step 4 |
| Play vs computer, Explore, the AI coach | Step 5 |
| Lesson menu: PGN, share link, Lichess, edit the position, save | Step 6 |
| Rename, Fix move, Restart lesson, the score and Retry mistakes, sounds, the hover board's switch, all keys | ? sheet |
| Key moments, Choose a line, Back to main line, Check the moves, Next lesson | Said by the page when they matter |
