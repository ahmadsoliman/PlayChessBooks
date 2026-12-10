# M11: Whole-book PDF import

**Goal:** open a whole chess book as a PDF, see every lesson outlined on its pages, and turn any of them into a Study lesson or an Explore position through the same import pipeline as a photo (PRD §24).

**Done when:** a PDF opens in the book viewer at `/book/:id`; lessons on visible pages get a border within a second or two; clicking one offers **Turn into a lesson** (position review → text → Study) and **Just load the position** (position review → Explore); born-digital PDFs skip OCR through the text layer; the landing page and library link to it; and the photo import and the PDF import run through one shared flow, with no copied code (part A below).

## Research notes (checked 2026-12-10)

- **PDF rendering in the browser: `pdfjs-dist` 6.5.438, Apache-2.0** (compatible with GPL-3.0). Use it directly with its worker, not a React wrapper (`react-pdf` 11.1 is MIT but only adds a component layer we don't need). `page.render()` to a canvas for display and for crops (render a region at a higher `scale` with a `transform` offset); `page.getTextContent()` gives text items with `fontName`, `transform` (position) and size; `page.commonObjs` / `getFontData` give the real font name for bold and figurine-font checks; `pdfDocument.fingerprints[0]` identifies a book for caching. The modern build targets the newest browsers; check iOS Safari 17 (PRD §18) early and switch to the `legacy/` build if it fails. Lazy-load it on the `/book` route only.
- **PDF on the server is not needed in v1.** If it is ever needed (batch import, server-side text layer): `pypdfium2` 5.15.2 (Apache-2.0 / BSD-3, PDFium) renders pages and gives per-character boxes and font info. **Do not use PyMuPDF**: it is AGPL-3.0 (or commercial), which would force publishing server code (same reason as `stockfish-web`, see `tasks/README.md`).
- **Diagram finding**: the M3 board finder (`backend/app/pipeline/layout.py`, Otsu threshold → contours → near-square quads → `checker_score`) already rejects non-boards; it only needs to keep every hit instead of the largest. Exercise pages with 6–12 small diagrams need the area floor (`0.03 * h * w`) lowered to about `0.008` of the page, with `checker_score` still ≥ 0.15.
- **Text grouping**: columns from a vertical projection of ink (gaps wider than ~3% of the page width over most of its height); text blocks from the PDF text layer when present, else from dilated connected components on the binarized page. Region rules in PRD §24.3.
- **Layout model, if rules aren't enough (later):** PP-DocLayout (PaddleOCR, Apache-2.0, ONNX exports on Hugging Face) detects text, title, image, table regions. Not in M11; keep a `RegionDetector` interface so it can be added. Avoid DocLayout-YOLO class models with AGPL code or weights.
- **Figurine fonts in text layers**: chess books set figurines with special fonts (e.g. Chess Merida/ChessBase "Figurine" fonts, TeX `skak`/`chessfss`). Their glyphs often come out as plain letters or private-use code points, and the `ToUnicode` map can be missing. A per-style font map (font name pattern → char → K/Q/R/B/N) plus the parser's legality check handles it; when the map is wrong the parse fails and the pipeline falls back to OCR.
- **Cost** (PRD §24.9): detection ~0.1–0.3 s CPU and ~200 KB upload per page; text layer < 0.1 s; board read and OCR as for photos. Only picked regions are read.

## Tasks

### A. Shared import pipeline (refactor first, no new feature; each its own PR)
Goal: the photo import keeps working exactly as today, but every part the PDF feature needs is reusable. Tests stay green after each task.

Backend
- [ ] **M11-01** `layout.find_boards(gray, min_area_frac) -> list[BoardHit]` (quad, box, score, area), sorted in reading order; `find_board` = largest hit. Tests: existing fixtures unchanged, a synthetic page with 2 and 6 diagrams.
- [ ] **M11-02** Split `split_page` into `detect_regions(img, text_blocks=None) -> list[LessonRegion]` and `split_region(img, region) -> Layout`; `split_page(img)` = largest-board region. `BookStyle.locate_regions` → `detect_regions` + `split_region`. Real-diagram and real-page tests must give the same crops as before.
- [ ] **M11-03** `LessonSource = {image, start_fen?, text_layer?}` and `analyze(source, readers, style, progress)`. Replace the inline Gemini retry with an ordered list of `TextSource`s tried by one loop with the `RETRYABLE` rule; job metadata records which one won. No behavior change for photos.
- [ ] **M11-04** Separate rate-limit buckets: reading (`RATE_LIMIT_PER_IP`) and detection (`REGIONS_RATE_LIMIT_PER_IP`, default 600/hour). `_read_upload` takes the limiter to use.

Frontend
- [ ] **M11-05** `lib/api.ts`: one `postForm(path, fields)` with shared error handling; `startExtract`, `readBoard` use it.
- [ ] **M11-06** `FileDrop` component (drag with depth counter, click, paste, optional camera, `accept`, size limit, error text) replacing the drop code in `ImportScreen` and `BoardImageDrop`. e2e for import and `/board` unchanged.
- [ ] **M11-07** `lib/importFlow.ts` state machine (`readingBoard → review → reading → done | error`, with cancel and retry from `partial.startFen`) and `useImportFlow(source)`. Unit tests for every transition with a mocked API.
- [ ] **M11-08** Split `ImportScreen` into `ReviewStep`, `ImportProgress`, `ImportError`; add `ImportSource` (image, preview, textLayer?, origin) held in memory like `lib/unsaved.ts`, and a `/import/review` route that runs the flow on it. The photo picker hands its file over and navigates there.
- [ ] **M11-09** Flow results: lesson → saved (in the origin's group) and opened in **Study** (`?mode=study`); position only → `openPosition(fen, 'explore', { title, backTo })`. `backTo` adds a "Back to the book" link in the lesson top bar.
- [ ] **M11-10** Schema: optional `source.book = {bookId, title, page, regionId}` on the Pydantic `LessonSource`, regenerate `lesson.schema.json` and TS types; Dexie v2 adds `books` and `bookFiles` stores (no migration of lessons needed, the field is optional).

### B. Region detection (backend)
- [ ] **M11-11** Column finder and text-block segmentation (image only), with tests on synthetic one- and two-column pages.
- [ ] **M11-12** Region grouping (PRD §24.3): diagram + marker + caption + text until next diagram/heading/column end; `kind` lesson vs position (move numbers present in the text layer, or text height under the diagram); `score`; `continues: "next-page"`. Use text-layer blocks when sent.
- [ ] **M11-13** `POST /api/v1/regions` (page image + optional `textBlocks` JSON) → regions and columns in 0..1 page coordinates; image in memory only; < 0.5 s on the reference server for a 1600 px page.
- [ ] **M11-14** Synthetic book generator: extend `pipeline/synth.py` to lay out multi-diagram, one- and two-column pages (with our own text), and render them to a PDF for e2e (public fixture).

### C. Text layer as a text source (backend)
- [ ] **M11-15** `TextLayerSource`: text runs → normalized markdown (paragraphs from line gaps, bold from font name/weight, `…`/`..` → `...`); figurine font map per book style (`styles.py`), starting with common figurine fonts. Unit tests with recorded text-layer JSON.
- [ ] **M11-16** `/extract` accepts `textLayer`; it is tried first, then OCR, then Gemini (M11-03 loop). Test: a broken text layer falls back to OCR and still gives the right lesson.

### D. Book viewer (frontend)
- [ ] **M11-17** `/book/:bookId` and **Open a PDF book** (FileDrop with `application/pdf`): load pdfjs-dist lazily with its worker; fingerprint; create or reopen the `books` record and its group; password prompt; clear errors for broken or DRM files.
- [ ] **M11-18** Virtualized page list (only visible pages rendered, others released), zoom, page jump, thumbnails on desktop, remembers the last page.
- [ ] **M11-19** Lazy detection queue: visible pages first, then 3 ahead, at most 2 requests at a time; render at detection size; send text-layer boxes; cache regions per page in the book record; resolve `continues` with the next page.
- [ ] **M11-20** Region overlay: bordered rectangles (solid for lesson, thin for position only, dashed for low score), hover/tap highlight, lessons-per-page badge, check mark and "Open lesson" for imported regions. Keyboard: Tab through regions, Enter opens the menu.
- [ ] **M11-21** Region menu: **Turn into a lesson**, **Just load the position**, **Adjust the border** (drag corners, saved per book), and **Draw a region** by hand on any page.
- [ ] **M11-22** Region crop: render the region's boxes at reading resolution (long side ≤ `MAX_SIDE`), stack continuation boxes, collect its text layer, build an `ImportSource` with `origin: pdf`, navigate to `/import/review`. After the flow, record `lessonByRegion` and return to the same page.
- [ ] **M11-23** Library: book groups show **Open book** (or "Choose the PDF again" when the file was not kept), **Keep this PDF in this browser** setting with its size, delete book (keeps or deletes its lessons, user's choice).

### E. Landing page and docs
- [ ] **M11-24** Landing page (PRD §23.2, §24.2): **Open a PDF book** call to action in the hero, "How it works" step 1 wording, **Read a whole book** section with an animated page (drawn from the public sample lesson) where borders appear and one lesson lifts out. Reduced motion shows the last frame. Coordinate with the current frontend redesign so the section uses its components.
- [ ] **M11-25** README, CHANGELOG, PRD §24 status notes.

### F. Tests and benchmark
- [ ] **M11-26** Backend: region detection on the synthetic book; real-book benchmark like `docs/benchmarks/board-reading.md`: the user sends a PDF (or page images), Claude makes `fixtures-private/books/<name>/` with page PNGs, expected region boxes (`regions.json`) and, for 3–5 regions, expected PGN. Metric: region recall and IoU ≥ 0.8 per region, plus lesson PGN equality.
- [ ] **M11-27** e2e: open the synthetic PDF, borders appear, Turn into a lesson → review → Study opens with the text, Back to the book returns to the page; Just load the position → review → Explore; adjust a border; reopen the book from the library; photo import e2e still passes.
- [ ] **M11-28** Performance check on a phone-sized viewport with a 300-page PDF: scrolling stays smooth, memory stays bounded, no page rendered twice.

## Order
Part A first (it is a pure refactor and keeps the current flow working), then B and C in parallel with D, then E and F. A first PR can ship the viewer with hand-drawn regions only (M11-17, 18, 21, 22) so the shared flow is proven before detection exists.

## Open questions (PRD §24.10)
1. "Just load the position" opens Explore (planned) or a Study screen with only the board?
2. Keep the PDF in the browser by default?
3. A "make lessons from every region on this page" button after M11?
