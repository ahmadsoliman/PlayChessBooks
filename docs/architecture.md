# How PlayChessBooks works

This page walks through the app from an uploaded photo or PDF to a lesson you can study, and
explains the parts that are not obvious from the code alone: finding diagrams and lesson
borders on a page, cutting lessons out of a PDF, telling lessons from bare positions,
repairing OCR mistakes, and turning a page of commentary into a move tree with variations.

Links go to the files that do the work; function names are given so you can jump to them.
The product requirements are in [PRD.md](PRD.md) (sections are cited as "PRD §n").

- [1. The big picture](#1-the-big-picture)
- [2. Services and libraries](#2-services-and-libraries)
- [3. The import flow, step by step](#3-the-import-flow-step-by-step)
- [4. PDF books](#4-pdf-books)
- [5. Finding diagrams and lesson borders](#5-finding-diagrams-and-lesson-borders)
- [6. Reading the board](#6-reading-the-board)
- [7. Who is to move](#7-who-is-to-move)
- [8. Reading the text](#8-reading-the-text)
- [9. Repairing OCR output](#9-repairing-ocr-output)
- [10. From text to a move tree](#10-from-text-to-a-move-tree)
- [11. Misread pieces: the lookalike search](#11-misread-pieces-the-lookalike-search)
- [12. Lenient reading and reading notes](#12-lenient-reading-and-reading-notes)
- [13. Arrows and highlights from the author's words](#13-arrows-and-highlights-from-the-authors-words)
- [14. The lesson format](#14-the-lesson-format)
- [15. The lesson screen: Study, Explore, Play](#15-the-lesson-screen-study-explore-play)
- [16. Accounts and storage](#16-accounts-and-storage)
- [17. Deployment](#17-deployment)
- [18. Tests and benchmarks](#18-tests-and-benchmarks)

---

## 1. The big picture

```
 Browser (React)                                   Backend (FastAPI on Cloud Run)
 ───────────────                                   ──────────────────────────────
 Photo ─┐                                          POST /regions  find lessons on a page
        ├─► crop ─► POST /board ─────────────────► read diagram → FEN (board model, ONNX)
 PDF ───┘   (pdf.js renders the region)                 ▲
            │                                           │
            ▼                                           │
     Position review (board editor) ── confirmed FEN ───┘
            │
            ▼
     POST /extract (image + FEN + PDF text) ─────► job: text → notation → move tree
            │                                       → arrows → Lesson JSON + PGN
            ▼
     GET /jobs/{id} (kept open) ◄──────────────────
            │
            ▼
     Lesson saved to Supabase → Study / Explore / Play
     (Stockfish runs in the browser)
```

The key choices behind this split:

- **The PDF never leaves the browser.** pdf.js renders pages locally. The server only gets a
  page image (to find lessons) and the crop of one lesson (to read it). See PRD §24.
- **The board is confirmed before the text is read.** Reading the text depends on the
  position (every move is checked for legality), so a wrong square from the board model
  would break the whole lesson. The user fixes the board first, in the same editor as
  `/board`.
- **The server keeps no images.** Uploads stay in memory or in a temp file that is deleted
  when the job ends ([jobs.py](../backend/app/jobs.py), `JobManager.sweep_files`). Results
  live for 10 minutes. A deploy or a scale-down therefore loses a reading in progress; the
  browser then sends the page again, once (`extractAndWait` in
  [lib/api.ts](../frontend/src/lib/api.ts)).
- **The library is readable offline.** Each read of the cloud library keeps a copy in the
  browser, per account, and offline reads answer from it; writes need the network
  ([lib/offlineRepo.ts](../frontend/src/lib/offlineRepo.ts)). Signing out deletes the copy.

## 2. Services and libraries

| Part | What | Where |
| --- | --- | --- |
| Board reading | **chessimg2pos v2** board model (MIT) via ONNX Runtime (CPU), downloaded from its GitHub release with a pinned SHA-256. | [pipeline/board.py](../backend/app/pipeline/board.py), [scripts/fetch_models.py](../backend/scripts/fetch_models.py) |
| Image work | OpenCV (contours, thresholds), Pillow, pillow-heif (iPhone photos) | [pipeline/](../backend/app/pipeline/) |
| Chess rules | python-chess on the server, chess.js in the browser | [notation/tree.py](../backend/app/notation/tree.py), [lib/game.ts](../frontend/src/lib/game.ts) |
| Text reading | One of: **LlamaParse** (production), a **local OCR model** (LightOnOCR through llama.cpp's `llama-server`), or **Gemini Flash-Lite**. Gemini can also be the fallback. | [providers/text_readers.py](../backend/app/providers/text_readers.py), [settings.py](../backend/app/settings.py) |
| API | FastAPI, Pydantic models, in-memory job queue and rate limits | [api/routes.py](../backend/app/api/routes.py), [jobs.py](../backend/app/jobs.py) |
| Auth | Supabase Auth access tokens checked on every request | [auth.py](../backend/app/auth.py), [lib/auth.ts](../frontend/src/lib/auth.ts) |
| Frontend | React 19, Zustand stores, Tailwind 4, Vite | [frontend/src/](../frontend/src/) |
| Board UI | chessground (Lichess) | [components/Board.tsx](../frontend/src/components/Board.tsx) |
| Engine | Stockfish (WASM) in a Web Worker, spoken to over UCI | [lib/engine/](../frontend/src/lib/engine/) |
| PDF | pdfjs-dist (Apache-2.0), loaded on first use | [lib/pdf.ts](../frontend/src/lib/pdf.ts) |
| Storage | Supabase Postgres with row-level security, plus a private Storage bucket for PDFs. IndexedDB (Dexie) for tests and for moving an old local library. | [lib/cloudRepo.ts](../frontend/src/lib/cloudRepo.ts), [supabase/migrations/](../supabase/migrations/) |
| Hosting | Frontend on Cloudflare Workers (static assets); backend on Google Cloud Run, deployed by GitHub Actions | [deploy.md](deploy.md), [.github/workflows/deploy-backend.yml](../.github/workflows/deploy-backend.yml) |

PyMuPDF is deliberately not used (AGPL). If the server ever needs to open PDFs itself,
pypdfium2 is the planned choice.

### Book styles

Everything that depends on how a book is printed goes through a `BookStyle`
([styles.py](../backend/app/styles.py)). v1 ships one style, `figurine-wb`: figurine
algebraic notation, a "W"/"B" marker beside each diagram, and the moves played printed in
bold. A style decides how to split a lesson image, how to find regions on a page, how to
decide the side to move, and how to normalize text (for `figurine-wb`, that includes
inferring the bold main line when OCR lost it). A new book layout would be a new style, not
changes spread through the pipeline.

## 3. The import flow, step by step

Photos and PDF regions go through the same flow. The only differences are where the image
comes from and where "back" goes ([lib/importSource.ts](../frontend/src/lib/importSource.ts)).

The flow is a small state machine, `importReducer` in
[lib/importFlow.ts](../frontend/src/lib/importFlow.ts):

```
reading-board ──boardRead──► review ──readText──► working ──(job done)──► lesson opens in Study
      │                        │                     │
      └────── failed ──────────┴──────── failed ─────┴──► error (with the start FEN if known)
```

[hooks/useImportFlow.ts](../frontend/src/hooks/useImportFlow.ts) drives it:

1. **Prepare the image.** A photo is scaled once to at most 2500 px on its long side
   (`MAX_SIDE` in [lib/api.ts](../frontend/src/lib/api.ts)) and reused for every request.
   The user can crop it first ([components/import/PhotoCropper.tsx](../frontend/src/components/import/PhotoCropper.tsx),
   math in [lib/crop.ts](../frontend/src/lib/crop.ts)). A crop is stored as fractions of the
   photo as displayed, with EXIF rotation applied.
2. **Read the board:** `POST /board` → `read_board` in
   [pipeline/run.py](../backend/app/pipeline/run.py). It returns the FEN, the squares the
   model was unsure about, whether the board looked upside down, whether the side to move
   is known, and where the board is in the image (so the review can show just that part of
   the photo, [lib/boardPhoto.ts](../frontend/src/lib/boardPhoto.ts)).
3. **Review** ([components/import/ReviewScreen.tsx](../frontend/src/components/import/ReviewScreen.tsx)).
   The position opens in the board editor
   ([components/editor/BoardEditor.tsx](../frontend/src/components/editor/BoardEditor.tsx)).
   Squares below 60% confidence are ringed in yellow. The side to move, castling rights and
   legality are checked live ([lib/boardEdit.ts](../frontend/src/lib/boardEdit.ts)). For a
   PDF, if the server couldn't tell who is to move, the "W"/"B" read from the PDF's own
   text is used (`sideHint`).
4. **Then one of two things:**
   - **Just load the position** opens the board in Explore with no book text
     ([lib/positionOnly.ts](../frontend/src/lib/positionOnly.ts)).
   - **Turn into a lesson** sends `POST /extract` with the image, the confirmed `startFen`,
     any `continuations` (a PDF region's other parts, or photos added in the review with
     **The lesson goes on: add a photo**) and, for PDFs, the region's text layer. The browser
     asks `GET /jobs/{id}`, which stays open until there is news (on Cloud Run the open request
     keeps the reading going), retries through short network drops (`waitForJob` in
     [lib/api.ts](../frontend/src/lib/api.ts)), and shows the job's current step: layout → board → text → tree.
5. **Save and open.** The lesson is saved to the user's library and opens in Study.
   If some moves could not be read (`readingNotes`), it opens first in the **move review**
   (`/lesson/:id/review`, [components/review/](../frontend/src/components/review/)): the
   page images in a carousel, a small board, and the text as read (`Lesson.reading`, with
   where each move is printed). A fix replaces the printed move in that text and
   `POST /reread` builds the lesson again from it (notation parser only, no reader), so
   every move is checked again ([lib/moveReview.ts](../frontend/src/lib/moveReview.ts)).

## 4. PDF books

Code: [components/book/](../frontend/src/components/book/),
[lib/pdf.ts](../frontend/src/lib/pdf.ts), [lib/books.ts](../frontend/src/lib/books.ts).
Plan: PRD §24 and [tasks/M11-pdf-book-import.md](../tasks/M11-pdf-book-import.md).

### Opening and viewing

`openPdf` loads the file with pdf.js and asks for a password if needed. The viewer
([BookViewer.tsx](../frontend/src/components/book/BookViewer.tsx),
[PageView.tsx](../frontend/src/components/book/PageView.tsx)) draws pages into canvases at
screen resolution. The page counter follows the scroll position
([usePageScroll.ts](../frontend/src/components/book/usePageScroll.ts)), and page
bookmarks are kept on the book record
([Bookmarks.tsx](../frontend/src/components/book/Bookmarks.tsx)).

### Finding lessons lazily

[useLessonFinder.ts](../frontend/src/components/book/useLessonFinder.ts) asks the server
for each page's lessons as you scroll. Pages on screen jump the queue, the next 3 pages are
fetched ahead (`AHEAD`), and at most 2 requests run at once (`PARALLEL`). For each page:

1. The page's own text is read once with pdf.js (`pageTextLayer`). It includes the real
   font names, which later tell bold and figurine fonts apart.
2. If the page has fewer than 40 characters of text, it is treated as a scan
   (`looksScanned`) and no text is sent.
3. The page is rendered to an image about 1600 px on its long side (`pageImage`) and sent
   to `POST /regions`, with the text runs in page fractions (`forDetection`).
4. The answer (regions, plus the page's "lead") is cached in the book record
   (`saveScan`), so a page is never scanned twice.

A rate-limit answer stops the queue and tells the user to try again later.

### Regions, edits and drawn borders

`regionsOnPage` in [lib/books.ts](../frontend/src/lib/books.ts) merges three sources:

- **found** regions from the server,
- **adjusted** ones the user moved or resized (stored in `book.edits` by region id; `null`
  means removed),
- **drawn** borders the user drew by hand (`book.drawn`). These have no known board box.

A border with a score below 0.5 is drawn dashed, as a hint to check it. When a found region
has `continues = true`, the next page's lead boxes (`leadParts`) are added as more parts,
and again from that page if its lead goes on too (`leadContinues`), up to `MAX_PAGES` (3)
pages and `MAX_PARTS` (20) parts. So a lesson that runs over columns and page breaks is read
as one. `regionsByPage` groups every region by the pages it has a part on, so the viewer
draws the continued parts there (dashed). Pages cached before `leadParts` existed only have
`lead`, which is used as a one-box lead.

Where the rules miss, the reader can fix it in the region's menu: **Add where it goes on**
draws one more part on this or any later page (stored like a moved border, in
`book.edits`), and **Remove its last part** takes one away. See
[split-lessons.md](split-lessons.md).

### Cutting a lesson out of the PDF

`cropRegion` in [lib/pdf.ts](../frontend/src/lib/pdf.ts):

1. For each part of the region (one box, or more when the text continues in other columns
   or on the next pages), the page is rendered at a scale that makes that part about 2500
   px wide, capped at about 300 dpi.
2. The box is cut out into its own image (JPEG, quality 0.92), scaled so the long side
   stays within 2500 px, just like a photo.
3. The first image (with the diagram) is the lesson image; the others are sent to
   `/extract` as `continuations` and read one by one (§8), so a long lesson's text is not
   shrunk into one tall image.

`regionText` collects the PDF text runs inside the same parts. It drops the runs beside or
above the bottom of the diagram (the diagram label and the W/B marker) and converts
coordinates to PDF points, so x and y share one unit. Each run keeps its font name and its
`part` index. Lines of text beside the diagram (at least 0.3 of its width, as in 5.1) are kept,
as a part of their own before the text below it.

`sideFromText` looks for a lone "W" or "B" run beside the diagram, level with its top half
and close to its edge. That becomes the `sideHint` in the review.

## 5. Finding diagrams and lesson borders

Code: [pipeline/layout.py](../backend/app/pipeline/layout.py) (boards),
[pipeline/regions.py](../backend/app/pipeline/regions.py) (regions). This is classic image
processing; no model is involved.

### 5.1 Finding boards: `find_boards`

1. Blur the page and threshold it with Otsu's method, so ink becomes white on black.
2. Close small gaps (5×5 morphological close) so a diagram's frame forms one closed shape.
3. Take the outer contours. Keep a contour only if:
   - its area is at least 0.8% of the page (`PAGE_MIN_AREA`; 3% for a photo of one
     diagram, `PHOTO_MIN_AREA`),
   - it simplifies to a convex quadrilateral (`approxPolyDP` with a 2% tolerance),
   - its sides are within 0.8–1.25 of each other (near square).
4. **Checkerboard test.** The quadrilateral is warped to a 256 px square and scored with
   `checker_score`: for each of the 64 squares, measure the darkness of a thin ring just
   inside its edge (pieces sit in the middle and rarely cover the edge), then correlate
   those 64 values with a checkerboard pattern. A real diagram scores high; a photo, a
   table or a boxed text block does not. Anything under 0.15 is dropped.
5. Sort the hits into reading order: boards whose tops are within half a board height are
   one row, left to right; rows top to bottom.

`split_page` handles a single lesson image (a photo or a region crop). It warps the largest
board to a straight 768 px square for the board model. The side marker is the area beside
the top 45% of the board. The text is everything below the board, plus the part above it
when that is more than 15% of the image, without the letters and numbers printed around the
board (5.1a).

Some books print the diagrams in one column and the text in the next, or run the text around
the diagram. `text_beside` looks left and right of the board for a line of print at least 2.4
squares wide and at most one square tall; the label and the side marker are narrower. When there
is one, the text is the whole image with the board painted out (`without_board`), not cut into
strips, so no line beside the board is cut in two at its bottom edge.

A picture with nothing as tall as a letter on it (`has_print`) is not sent to a reader, which
would make something up for it ("Blank page edge image"). The lesson then has the position and
the note "No text was found next to the diagram."

### 5.1a The letters and numbers around a board

Code: [pipeline/labels.py](../backend/app/pipeline/labels.py) for the diagram a lesson starts
from, [lib/boardLabels.ts](../frontend/src/lib/boardLabels.ts) for the diagrams inside a game,
which the browser paints white in `cropRegion`. Both follow the same rules; keep them in step.

A wider white margin would take text with it, because text often stands closer to a board than
its labels are wide. So the labels are found, by where they stand and not by reading them:

1. The print around the board is split into connected pieces, up to 1.3 squares away.
2. On each side, a row of labels is a piece near the middle of at least 6 of the 8 squares, all
   on one straight line, each at most 0.75 of a square large, with next to nothing between them.
   A line of text has letters there. Left and right, there may also be no word that runs on from
   them: then they are the last letters of lines of text.
3. Those pieces go, and nothing else. Where one of the 8 isn't a piece of its own (it touches the
   frame or a letter), the place where it must be goes.

A photo is first straightened with the board's corners. When a label or a line of text nearly
touches the frame, the board's outline can take it in; the inside of the frame (server) or the
first unbroken line from outside (browser) then gives the board. Around a board that the browser
takes off, 0.4% of the page's height goes too, for the rest of the frame, but not a letter that
reaches in. `labelRuns` leaves the same labels out of a PDF's own text.

### 5.2 Columns: `find_columns`

1. Make an ink mask (Otsu again) and paint every board in as solid ink, so the white
   squares of a diagram don't look like a gap.
2. Sum ink down each pixel column (a vertical projection profile).
3. A gutter is a stretch whose ink is below 5% of the median column's ink. It doesn't have
   to be empty: a heading or a running head can cross it.
4. Gaps narrower than 0.6% of the page width are joined, since two-column books have narrow
   gutters.
5. Narrow runs (under 15% of the width, such as a diagram label or a page number) and runs
   that contain only a diagram and no text are merged into the neighbouring column. A run of
   diagrams with at least three lines of text over or under them is a column of exercises,
   and stays one.
6. If one column is still wider than 60% of the text, `_crossed_gutter` looks for a strip near
   the middle that is blank beside at least 95.5% of the inked rows. Titles over both columns
   cross a gutter in only a few rows; letters run through any such strip of a one-column page.
   (On 200 pages of four old books, at most 4.3% of the rows crossed a real gutter, and at
   least 5.1% a strip that is none.) A title of four lines crosses more than that, so a page
   with no gutter is looked at once more without its centred lines (`_without_centred`). What is
   left must still fill 25% of the page's height on both sides.

`_drop_rules` then takes the line printed between two columns out of the ink.

### 5.3 Lines and headings

`_ink` first removes ink that reaches (almost) the image border, which on a scan is the
page edge or the binding's shadow, and specks (halftone shadow, dirt): under 4 pixels, or no
side longer than 0.2% of the page's height.
Left in, a shadow strip along a column joins all its lines into one.

`find_lines` masks out boards and takes a horizontal ink profile inside each column. Each
run of inked rows (ignoring specks under 3 px) is a text line with its own x extent and its
widest inner gap. Lines set close together touch where a descender meets the ascender below
it; a run more than 1.6× the usual line height is cut where its ink is thinnest, if that is
far thinner than the text around it (`_split_touching`). Lines thinner than 0.3 of a body
line (dirt, rules) are dropped.

`_page_furniture` takes out running heads and page numbers: the page's first line, when a
blank line sets it apart from the text below in every column that has a line at that
height, and the page's last line when it is short and set apart. (On a one-column page, a
single lone line at the top can't be told from a running head and is dropped too.)

`_mark_titles` marks game titles as headings: a short centred line after a blank line, or
at the top of a column, with text right below it ("Tal-Portisch" over "Candidates
Final, Bled 1965"). A caption right under a diagram and a table of moves (wide inner gaps)
don't count.

`_mark_across` marks a centred line that runs over the gutter as a heading in both columns.

`_captions` finds the label over a diagram ("No. 2"): centred, after a blank line and close
above it. It belongs to that diagram's region and ends the text before it. When only centred
lines stand above the first diagram of a column, the ones over its label are headings.

`_mark_headings` marks lines as headings:

- **With a PDF text layer:** a line is a heading if its largest font is more than 1.3× the
  page's median font size.
- **Without one (a scan or a photo):** a line is a heading if it is more than 1.5× taller
  than the median line.

### 5.4 Building a lesson region: `detect_regions`

For each board, in its column:

- **Width.** By default the region spans the whole column. If several diagrams sit side by
  side in the same row, the column is split halfway between neighbouring boards.
- **Top.** The board's top, or its label's, raised to include any text line beside the board (the "25c"
  label and the side marker often start a little higher).
- **Bottom.** The last text line below the board, before the **next stop**: the next
  diagram below in that column or the next heading (`stop_after`).
- **Border.** The box is grown by a small margin (`grow`), so the drawn border sits just
  outside the text instead of on it.

**Text that runs on.** If nothing stops the text and it (or the diagram itself, when it
sits at the foot of a column) reaches the bottom of the page's content area (estimated as
the page height minus the top margin minus 3 line heights), `run_on` follows it:

- The next column's head (`head_of`: the text at the top of that column before its first
  diagram or heading) is added as another box. If that head fills its column too, the
  column after it is added, and so on.
- A title over several columns ends them like the foot of the page does: the text above it goes
  on at the top of the next column, but not on the next page.
- When the text fills the last column, the region gets `continues = true`, and the browser
  adds the next page's lead. A region that continues is a lesson even if this page shows
  only its caption.

**The lead** of a page (`lead_parts`) is the head of its first column, the end of a lesson
that started on an earlier page, followed by the next columns' heads while each fills its
column; `lead_continues` says it fills the last column too. Running heads are removed
first, so one line is enough for a head (`MIN_HEAD_LINES`).

### 5.4a Games that start at a title

A border can start at a title as well as at a diagram, on pages with a text layer
([pipeline/titles.py](../backend/app/pipeline/titles.py), no model):

- `text_lines` joins the page's text runs into lines, leaving out text on the diagrams.
- `game_starts` looks for White's first move in any notation ("1.e4", "1. P—K4"), or the
  "White   Black" over a table of moves (it stays readable where a scan garbled the moves), and
  walks up to the short, centred lines above it. A centred label with a number ("Game No. 12",
  "Partie 7") is enough by itself. Running heads, results, "Notes by ..." and lines of moves
  are not titles.
- A title ends the text above it like a heading does. The region it starts has no
  `board_box`, and the id `t{column}-{height}`; diagrams keep their ids `r1`, `r2`, ...
- `_Flow` follows a game in reading order. A title over both columns splits the page into
  bands. The game's boxes start under such a title, one for each column (`Start.under`), and the
  region's `title` says where it is, so that a click on it is not a new lesson. Every column of
  that band is the game's, short or not. A diagram on the way belongs to the game if the move numbers go on after it; numbers
  that start again, a result above it, or a page of diagrams without moves end the game. A
  title right over a diagram, with no moves between, starts no region.
- Diagrams inside a game keep their own regions in the answer. The browser hides them while
  the game's border is there, and shows them again if the reader removes it.
- `game_lead` is the page's lead for such a game: it goes on past the diagrams that belong to
  it. `rest` is text under headings, in no lesson.
- With the text at hand, `_settle_headings` also takes back headings that aren't: captions,
  moves whose height an OCR layer has wrong, "And wins.".

In the browser ([lib/books.ts](../frontend/src/lib/books.ts)), a lesson the reader starts is a
point on a page (`Book.starts`). `regionsOnPage` cuts the border it is in at that point and gives
the rest of its text to a new region, so saved scans are never rewritten.
[lib/titles.ts](../frontend/src/lib/titles.ts) finds the title around a click and the ones like
it in the book. One limit: a start under a title over both columns cuts only the column it is in.
**Join with the lesson above** (`joinWithAbove`) gives the change that makes a border a part of the
one before it, or the reason why not, which the menu shows. It works on found, started and drawn
borders; a change to drawn ones is in `BorderChange.drawn`, so that *Undo* can take it back.
`PageScan.rules` says which rules looked at a page; **Look for lessons again** sets `Book.rules`,
and pages looked at with older ones are looked at once more when they are opened.

### 5.5 Lesson or bare position

Each region gets `kind`:

- **lesson:** with a text layer, its text contains a move number (`MOVE_NUMBER` matches
  "1 Ne2", "12.Kf3", "1...Ke7", "5…h5"). Without one, it has at least 3 lines of text.
- **position:** anything else, such as a diagram with only a caption ("Exercise 4", "White
  to play"). Its menu offers "Just load the position" first, and `continues` is never set
  on it.

The **score** shown on the border is the board's checker score scaled up and capped at 1.

### 5.6 A photo with several diagrams

`split_lesson` keeps photos and PDFs on the same rules. If a photo contains more than one
board, it runs `detect_regions` on the photo and reads only the region of the largest
board. That way, text from the other lessons on the page doesn't end up in this one.

## 6. Reading the board

[pipeline/board.py](../backend/app/pipeline/board.py), called from `_read_placement` in
[pipeline/run.py](../backend/app/pipeline/run.py).

1. `BoardModelReader.read`: resize the straightened board to the model's input size
   (256 px), normalize with ImageNet mean and std, and run ONNX Runtime. The output is
   64 × 13 logits (empty plus 12 piece types) for the squares as drawn, a8…h1 when White is
   at the bottom. After a softmax, the most likely label per
   square becomes the FEN placement, and squares under 0.6 confidence are reported.
2. `validate_placement` rejects impossible boards: not exactly one king per side, more than
   8 pawns or 16 pieces, or pawns on the first or last rank.
3. `looks_flipped`: books print White at the bottom. If there are at least 3 pawns per side
   and White's pawns average more than 2 ranks above Black's, the board is rotated 180°
   (and the unsure squares with it).
4. `castling_rights` grants castling only where king and rook stand on their home squares.
   `full_fen` refuses a position where the side not to move is in check.

Benchmark: [benchmarks/board-reading.md](benchmarks/board-reading.md).

## 7. Who is to move

[pipeline/side.py](../backend/app/pipeline/side.py), [pipeline/marker.py](../backend/app/pipeline/marker.py).

When reading the board (`/board`), the side comes from the marker only:

1. `read_marker_glyph` looks at the marker crop with no model. It finds connected ink
   blobs, ignores specks and anything touching the edge (like the diagram frame), and
   counts holes: a **B** has two enclosed holes, a **W** has none and is wide. This is fast
   and doesn't wait for the OCR server.
   Before that, `read_square_beside` looks for the small square some books print next to
   the diagram, level with any rank: an outline means White to move, a filled one Black.
2. If the shape is unclear, the text reader transcribes the marker (`READ_MARKER` prompt,
   20 s timeout). `side_from_marker` accepts "W", "B", "White to move", "Black to play" and
   similar.
3. Otherwise the side is marked as a guess, and the user confirms it in the review.

During `/extract` without a confirmed FEN, `side_to_move` combines three signals, in this
order of trust:

1. the marker,
2. the first bold move's notation ("1...Ke7" means Black; "1 Ke2" means White),
3. legality: which side can actually play that first move.

If the marker and the notation disagree, the notation wins only when its move is legal for
its side alone; otherwise the error `SIDE_TO_MOVE_UNKNOWN` is raised. With the review step
in place, the confirmed FEN is normally sent and this path is only a fallback.

## 8. Reading the text

`analyze` in [pipeline/run.py](../backend/app/pipeline/run.py) tries the **text sources**
in order (`text_sources`):

1. **The PDF's own text** (`TextLayerSource`), when the browser sent it. It is free and
   exact.
2. **The main text reader** on the text part of the image, then on each continuation image,
   one call per part, the readings joined by `join_parts` ([text/parts.py](../backend/app/text/parts.py)):
   a part break is a line break, a word hyphenated over it is put back together
   (`ReaderSource`).
3. **The fallback reader** (Gemini), if configured.

Each source's reading is turned into a lesson. The loop stops at the first one with no
reading notes. Otherwise it keeps the best reading (`_worse`): having a main line beats not
having one, and then fewer notes win. If every source fails, the lesson still opens on the
position with a "No text was found" note.

### 8.1 Text readers

[providers/text_readers.py](../backend/app/providers/text_readers.py). Every reader has one
method, `read_markdown(image, prompt)`, and returns markdown with the moves played in
`**bold**`. The prompt is in [providers/prompts.py](../backend/app/providers/prompts.py). It
asks for bold to be kept exactly, figurines to be written as English letters, and nothing
to be corrected.

- `LocalOcrReader`: any OpenAI-compatible vision endpoint, normally `llama-server` with
  LightOnOCR. A process-wide lock sends one page at a time, because a small machine only
  queues pages and times them out (`OCR_TIMEOUT_S`, default 150 s).
- `LlamaParseReader`: uploads the image to LlamaParse's v2 API with our prompt as the
  agentic instruction, then polls with backoff up to 5 s between polls.
- `GeminiReader`: Gemini through the google-genai SDK. For a page it answers in JSON with a
  schema (`PageReadout`, prompt `READ_PAGE`): the transcription, the game's moves with their
  numbers (`main_line`), and the move played just before the diagram (`last_move_played`).
  Those two are claims, never used on trust: a claimed move must be printed on the page, can
  only change what is bold, and must play on the board (§9, §10.2). Broken JSON falls back to
  the plain transcription. `GEMINI_STRUCTURED=false` asks for the transcription only.
- `DailyCap` / `CappedReader`: daily limits on paid calls, for the whole instance and per
  account.

`TEXT_READER` and `LLM_FALLBACK` in [settings.py](../backend/app/settings.py) choose the
readers (`build_readers`).

### 8.2 The PDF text layer

[text/text_layer.py](../backend/app/text/text_layer.py) turns PDF text runs into the same
markdown an OCR reader would produce, so everything after this point has one input format:

- **Lines.** Runs are grouped into lines when they are in the same part and their vertical
  centres are within half a font size (`_lines`).
- **Spaces.** A space is added between runs whose gap is more than 0.15 of the font size.
- **Bold.** A run is bold if pdf.js says so or its font name matches `bold|black|heavy|
  semibold|demi|bd`. Spaces take the weight of the run before them, so they don't split a
  bold run.
- **Figurine fonts.** Font names like `figurine|chess|merida|diagram|...` mark figurine
  fonts. A single letter in such a font becomes the piece letter. Private-use glyphs become
  `X`, the unknown piece (see §11).
- **Paragraphs** start at an indented line, after a wider-than-usual vertical gap, or, in
  justified text, after a line that ends well short of the right edge.

## 9. Repairing OCR output

[text/normalized.py](../backend/app/text/normalized.py) turns any reader's markdown into
`NormalizedText`: paragraphs of runs, each run bold or not. This is the only input the
notation parser sees. The fixes come from real OCR output on real pages (examples in
`fixtures-private/pages/ocr-out/`).

`normalize_text` (character level):

| OCR wrote | Becomes | Why |
| --- | --- | --- |
| `♔ ♕ ♖ ♗ ♘` (and black glyphs) | `K Q R B N`; pawn glyph removed | figurines |
| `$\mathbf{\text{K}}$ g6`, `\(\mathrm{B}\)d5` | `Kg6`, `Bd5` | some models write pieces as LaTeX; the commands and braces around one piece letter are removed |
| `$\mathfrak{K}$g6` | `Xg6` | one model writes *every* piece as a fraktur K, so the letter is meaningless; the tree builder finds the piece |
| `e8 = $\mathbf{Q}$` | `e8=Q` | promotions in LaTeX |
| `1…`, `1. . .`, `..Nf3` | `1...`, `...Nf3` | ellipsis variants |
| `1–0`, `½–½` | `1-0`, `1/2-1/2` | dash variants in results |
| `0-0`, `0-0-0` | `O-O`, `O-O-O` | castling with zeros |
| `Kh8 ?` | `Kh8?` | a NAG separated from its move |

`parse_markdown` (structure):

- Markdown headings (`# 1 Kg6`) become bold. OCR models often turn bold lines into
  headings.
- Hard-wrapped lines are joined, and hyphenation at a line end ("ex-\nchange") is undone.
- `**...**` and `__...__` become bold runs. Single-star italics are dropped.

**When bold is lost entirely.** Some readers return no bold at all. The style's `normalize`
calls `infer_main_line` in [notation/main_line.py](../backend/app/notation/main_line.py):

1. A paragraph that **opens** with the next expected move number is main line. It stays
   main line up to the first word that is not a move or the first move number that doesn't
   continue the game. For example, "4 Re7 Rh6 4...Kd8! was simpler" stops at "4...".
2. If no paragraph opens with a move, the **first numbered run of moves** on the page is
   the main line (`_inline_main_line`). A bracketed alternative is skipped when the move
   number after it continues the run: in "1 Kg6 Kh8 2 h6 (or 2 Bd5) 2...Kg8", the moves 1
   Kg6, 1...Kh8, 2 h6 and 2...Kg8 are bold.

**When some of the bold is wrong.** A missed bold on the first move, or bold on a move in the
introduction, breaks the whole game. `settle_main_line` in
[notation/bold.py](../backend/app/notation/bold.py) checks the bold as read. When its moves
don't all play, it also tries the main line Gemini named and the one the paragraphs give, and
keeps the version that plays best. It only moves bold between printed moves; it adds no text.

**Commas** between moves ("1.e4,d5 2.Nf3") count as spaces (`is_gap` in
[notation/tokens.py](../backend/app/notation/tokens.py)); a comma in a sentence stays text.

## 10. From text to a move tree

### 10.1 Tokens

[notation/tokens.py](../backend/app/notation/tokens.py) splits `NormalizedText` into tokens.
Each token keeps the bold flag of its run.

| Token | Example |
| --- | --- |
| `NUMBER` | `12.`, `4...`, `5` (only when a SAN follows) |
| `SAN` | `Nf3`, `exd5`, `O-O`, `e8=Q+`, `Xg6` |
| `REF` | the `...` in "...Nf3" written inside a sentence |
| `NAG` | `!`, `?!`, `±`, `+-` (mapped to PGN NAG codes) |
| `RESULT` | `1-0`, `1/2-1/2` |
| `OPEN` / `CLOSE` | `(` `[` / `)` `]` |
| `TEXT` | everything else |
| `PARA` | paragraph break |

At this point a SAN is only a candidate. Whether it is part of a line or just a mention
inside a sentence is decided by the tree builder.

### 10.2 The rules

`TreeBuilder` in [notation/tree.py](../backend/app/notation/tree.py) builds a python-chess
game. The rules are listed at the top of the file:

1. **Bold moves are the main line.** The first bold move (and the number before it) sets
   the starting move number. Everything before it is the caption and introduction
   (`_read_caption`): a short line like "25c" is the diagram label, "Nakamura – Hillarp
   Persson" gives the players, "Gibraltar 2010" gives the event and date, and the rest is
   the lesson intro.
2. **Commentary after a bold block belongs to the last main-line move before it.**
3. **A numbered run in the commentary is an alternative** to the move with the same number
   and colour. "4...Be2" is an alternative to Black's 4th move.
4. **Parentheses open nested runs.** A run inside brackets is first anchored against the
   run that encloses the brackets.
5. **A new numbered run that doesn't continue the current one starts a sibling** variation.
6. **An unnumbered SAN inside a sentence stays text.** Mentions become links and arrows
   later (§13).
7. **NAGs after a SAN belong to that move.**
8. **Every move is checked with python-chess.**
9. **A side line printed before the main line belongs to the introduction**
   (`_read_intro_lines`): it starts at the diagram and is marked `beforeMain`, so the app shows
   it before the first move. Text after it, or a sentence ending in a colon, leads into the
   first move.
10. **The move played before the diagram** ("White, who had just played 12.Qe1") is not in the
    tree. `find_last_move` in [notation/last_move.py](../backend/app/notation/last_move.py)
    makes it `Lesson.lastMove` when that piece stands on that square and could have got there.

### 10.3 Anchoring a variation: `_anchor`

When the walker meets `NUMBER SAN` in commentary (`_read_numbered`):

1. Convert the move number and colour to a **depth**, the number of plies from the start
   (`_depth_for`; this accounts for Black moving first and the starting move number).
2. If that depth is exactly the end of the run being read, this is a **continuation**
   ("4...Be2? is too slow: 5 h6 ..."). Extend the run.
3. Otherwise, find the line it branches from. The candidates are the line under discussion
   first, then every earlier line, newest first. A line qualifies if it is long enough to
   have a position at that depth.
4. For each candidate, take **the whole run of moves** that follows (`_run_tokens`: moves
   right after moves, plus move numbers that continue them) and check that all of it is
   legal from the position at that depth, repairing misread piece letters along the way
   (§11). Checking the whole run, not just the first move, is what tells "3...Kd7 4 Kf5"
   on the main line apart from the same move numbers in a sub-variation.
5. Prefer a candidate where the first move is legal exactly as printed. Then any that fits
   fully. Then one where only the first move is legal. Last, one where only the first move
   is legal after a single lookalike fix (`_misread_piece`).
6. The new node is added as a variation at that point (or the existing node is reused if
   the same move is already there), and the run continues from it.

If nothing fits, the result is `VARIATION_UNANCHORED`, which becomes a reading note in
lenient mode (§12).

### 10.4 Where the text goes

The author's prose must end up on the right move so Study shows it at the right moment.
`_place_leading_text` decides for text before a new run:

- After an earlier run in the same paragraph, the text ends that run, e.g. "... 4 g4
  **and** 5 ...".
- Otherwise, complete sentences are a comment on the move being discussed, and an
  unfinished sentence introduces the new run: "Black must hurry. **The idea was** 2 Kg6!"
  puts "Black must hurry." on the discussed move and "The idea was" before 2 Kg6 as its
  starting comment.

A parenthesis with no moves in it, like "(see Section 86)", is just part of the sentence. An
unclosed parenthesis is closed at the end of the paragraph. A comment never starts with the
punctuation that joined it to the move before it (`_clean`).

### 10.5 Worked example

Start position `6k1/8/8/5K1P/8/8/8/8 w` (White: Kf5, h5; Black: Kg8). The text, with bold
shown as **bold**:

> **1 Kg6 Kh8** The king heads for the corner. 1...Kf8 2 h6 Kg8 3 h7+ Kh8 is the same.
>
> **2 h6 Kg8 3 h7+ Kh8 4 Kh6** stalemate (4 Kf6 Kxh7 is a draw too).

What `parse_notation` builds (actual output, as PGN):

```
1. Kg6 Kh8 { The king heads for the corner. }
  ( 1... Kf8 2. h6 Kg8 3. h7+ Kh8 { is the same. } )
2. h6 Kg8 3. h7+ Kh8 4. Kh6 { stalemate . }
  ( 4. Kf6 Kxh7 { is a draw too } )
```

- "The king heads for the corner." is a complete sentence before the run, so it becomes the
  comment on the discussed move, 1...Kh8.
- "1...Kf8" has depth 1, which is not the end of any run being read, so it is anchored. The
  main line at depth 1 is the position after 1 Kg6, and the whole run "Kf8 h6 Kg8 h7+ Kh8"
  is legal from there, so it becomes an alternative to 1...Kh8. "2 h6" continues the same
  run because its depth is exactly the run's end.
- "4 Kf6" is inside brackets, so it is anchored against the enclosing context (the main
  line) at move 4, as an alternative to 4 Kh6.

## 11. Misread pieces: the lookalike search

At small sizes, figurines get confused. LightOnOCR read every king as a bishop on some
books; kings and queens look alike; LlamaParse once read a black king as a rook. A single
move often can't settle it: "Bb3" with a bishop on c2 and the king on c4 is legal either
way. The moves after it usually can.

`resolve_lookalikes` in [notation/tree.py](../backend/app/notation/tree.py):

- **Readings.** Each SAN has its printed reading first, then lookalikes (`_LOOKALIKES`): B
  can be K; K can be B or Q; Q can be K; X (unknown piece) can be K, Q, R, B or N. A pawn
  move to the last rank with no promotion piece ("d8") gets the readings d8=Q, R, B, N.
- **Search.** A depth-first search over the readings, move by move, returns the
  **longest legal sequence**. The printed reading is tried first, so a misread is assumed
  only when the printed letter leads to an illegal move now or later. The search stops
  after 50,000 positions (`_RESOLVE_BUDGET`) and keeps the best sequence found.
- **No guessing.** If a move is illegal as printed and two different readings both lead to
  a complete legal sequence, the search stops there instead of picking one.
- **Checks.** If the SAN was printed with "+" or "#", readings that give check are
  preferred (`_keep_checks`).
- **"Kings as bishops" mode.** If the page never prints a K anywhere, and the main line
  contains a "bishop" move that only the king can make, the reader probably writes every
  king as a bishop. Then, for any B move that both the bishop and the king could make, the
  king move is tried first when it heads toward the centre, since endgame kings centralize
  (`_candidates`, `_centre_distance`).
- **Unknown pieces and bare promotions** use the same centralizing rule, then other pieces,
  then the king. An unknown promotion piece defaults to a queen unless the moves that follow
  say otherwise.

The main line is repaired as a whole before the walk (`_resolve_main_line`). Variation runs
are repaired when they are anchored, and each repaired SAN is rewritten in the token stream
(`_rewrite`), so the lesson shows the corrected move.

## 12. Lenient reading and reading notes

Imports should rarely fail outright. `parse_notation(..., strict=False)` is what users get;
`strict=True` (raise on the first problem) is kept for tests.

In lenient mode, a problem becomes a `ReadingNote` (`kind`, the node it hangs on, a message,
the move and the sentence it came from) instead of an error:

| Kind | When | What happens to the text |
| --- | --- | --- |
| `illegalMove` | a main-line or variation move can't be played, even after lookalike repair | Main line: the rest of the game is treated as commentary on the last good move (its bold is removed). Variation: the run stops; the rest of the paragraph is text. |
| `unanchoredLine` | a numbered run fits nowhere (§10.3) | the run is kept as text on the line being discussed |
| `noMainLine` | no bold moves at all, or no text | the page text becomes the intro on the start position |

Moves after a break point don't add more notes; they follow from the same problem.

The backend maps notes to lesson node ids in `analyze`
([pipeline/run.py](../backend/app/pipeline/run.py)). The app shows a notice and "!" marks on
those moves ([components/ReadingNotes.tsx](../frontend/src/components/ReadingNotes.tsx),
[lib/readingNotes.ts](../frontend/src/lib/readingNotes.ts)). The user still gets a lesson
with every word of the page, just with the problem flagged.

## 13. Arrows and highlights from the author's words

[annotate/resolver.py](../backend/app/annotate/resolver.py), trigger words in
[annotate/keywords.yaml](../backend/app/annotate/keywords.yaml), and test cases in
[tests/annotations_cases.yaml](../backend/tests/annotations_cases.yaml). The rule of the
module: **draw only what can be proven from the position; otherwise draw nothing.**

1. **References.** `text_to_blocks` in [lesson/pgn.py](../backend/app/lesson/pgn.py) splits
   each comment into paragraphs and marks every move or square mention. A move mention is
   resolved against the position after the move, then the position before it (authors
   often discuss the move just played or its alternatives), and also with the other side
   to move via a null move (for threats). Things like "a 3-1 majority" are skipped.
2. **Intent.** `_style_for` reads the words around a reference:
   - a **negation** in the 3 words before it ("not Kf2", "without ...Rd1") means nothing
     is drawn,
   - "is impossible" after it means nothing is drawn,
   - "square" after it, or "king on" before it, marks a **target** square,
   - otherwise the last keyword before it picks **threat**, **idea**, **prevented** or
     **target**,
   - "wins" or "loses" right after it marks **good** or **bad**,
   - "would", "could" or "if" make it an **idea**.
3. **Limits.** At most 3 arrows per comment; more and the comment stays text only. A plan
   ("Ng5 and then Nxf7") gets its first 2 steps.

## 14. The lesson format

The lesson is JSON with a schema at [lesson.schema.json](lesson.schema.json). The Pydantic
source is [models/lesson.py](../backend/app/models/lesson.py), and the TypeScript types are
generated from it ([types/lesson.ts](../frontend/src/types/lesson.ts)). The main pieces:

- `root`: a `MoveNode` tree. Each node has `san`, `uci`, `fen`, `nags`, `comment` and
  `preComment` (both lists of `TextBlock`s made of text, move-ref and square-ref segments),
  `annotations` (arrows and squares), and `children`. `children[0]` is the main
  continuation; the others are alternatives.
- `headers` (players, event, date, result), `diagramLabel`, `readingNotes`.

`game_to_lesson` and `lesson_to_pgn` in [lesson/pgn.py](../backend/app/lesson/pgn.py)
convert between python-chess games and lessons. `lesson_to_pgn` is the reference for the
app's "Copy PGN".

## 15. The lesson screen: Study, Explore, Play

State lives in [store/lessonStore.ts](../frontend/src/store/lessonStore.ts) (Zustand). Tree
helpers are in [lib/tree.ts](../frontend/src/lib/tree.ts).

### Navigating the tree

`indexTree` builds lookups: id → node, id → parent, and each main-line node's index. Other
helpers give the variation starts around a node, the nesting depth, "back to split" (where
the innermost variation began), and every node in book order.

### Study: the author's text appears as you go

- The store keeps `revealedMain`, the furthest main-line index you have reached. Moving to
  any node raises it to `anchorIndex(node)`. For a main-line node that is its own index.
  For a node inside a variation, it is the index of the main-line move that the variation
  is an alternative to. So entering a side line reveals text up to where it branched, and
  no further.
- [StudyPanel.tsx](../frontend/src/components/study/StudyPanel.tsx) shows a block only if
  its main-line move is at or before `revealedMain` (or "Reveal all" is on). The intro
  appears after the first move, and the result at the end of the main line.
- `mainBlocks` in [lib/blocks.ts](../frontend/src/lib/blocks.ts) groups the main line the
  way the book prints it: consecutive moves share a bold line until a comment or an
  alternative interrupts them. Each block is followed by its commentary and alternatives
  ([BookText.tsx](../frontend/src/components/study/BookText.tsx)).
- **Guess the move** ([GuessBar.tsx](../frontend/src/components/study/GuessBar.tsx)): while
  the text ahead is hidden and it's your side to move, a move you play is compared with the
  book's next main-line move. The result is "match", "alternative" (it's one of the book's
  side lines) or "miss", and the board goes to the book move. Nothing is scored.
- **Auto-play** ([hooks/useAutoplay.ts](../frontend/src/hooks/useAutoplay.ts)) steps through
  the line and pauses on comments, forks and guesses. "Auto-play replies" plays the other
  side's book move after yours.
- A move that is not in the book is shown as a temporary line; Study itself reads the book
  only.

### Puzzles

A diagram of a puzzle book is solved on its own screen, `/puzzle`, checked against the book's
answer or Stockfish in the browser. How it reads a puzzle's number, task and answer from the
page: [puzzles.md](puzzles.md).

### Explore

The board, the move tree ([explore/MoveTree.tsx](../frontend/src/components/explore/MoveTree.tsx)),
and the engine. Lines you try are kept as your own moves, stored apart from the lesson as a
flat list and grafted onto a copy of the book tree
([lib/exploreTree.ts](../frontend/src/lib/exploreTree.ts)). Your moves come after the
book's own children, so the book's main line and variations keep their places. Moves that
have become illegal or lost their parent are dropped.

### Engine

[lib/engine/EngineWorker.ts](../frontend/src/lib/engine/EngineWorker.ts) runs Stockfish in
a Web Worker, one search at a time. A new search stops the old one and waits for its
`bestmove`, so stale output never leaks in. [lib/engine/uci.ts](../frontend/src/lib/engine/uci.ts)
parses `info` lines, converts scores to White's point of view, and maps them to the eval bar
with a logistic curve. [hooks/useAnalysis.ts](../frontend/src/hooks/useAnalysis.ts) runs the
full-strength, two-line analysis that draws the eval bar and the top-2 arrows.

### Play vs computer

[store/playStore.ts](../frontend/src/store/playStore.ts): play either side from any position
at a chosen strength level, with no grading. Moves that still follow the book are marked.
Game end (checkmate, stalemate, repetition counted over the whole line on the board, and the
other draw rules) comes from [hooks/useGameEnd.ts](../frontend/src/hooks/useGameEnd.ts).

### AI coach

Explains moves and positions with Gemini from facts the app computed (Stockfish lines in
the browser, the author's text, legal moves re-checked with python-chess on the server);
every move in an answer is checked before it is shown. See [ai-coach.md](ai-coach.md).

## 16. Accounts and storage

- **Auth.** Every page except the landing page, About and the public `/sample` needs a
  signed-in user ([lib/auth.ts](../frontend/src/lib/auth.ts)). API calls send the Supabase
  access token. [auth.py](../backend/app/auth.py) checks tokens signed with an asymmetric
  key (ES256/RS256/EdDSA) locally against the project's JWKS (cached for 10 minutes and
  refetched when an unknown key id appears). Legacy HS256 tokens are checked by asking
  Supabase Auth. Rate limits and paid-reader caps count per account.
- **Data.** Tables `groups`, `lessons`, `books` and `user_settings`
  ([supabase/migrations/](../supabase/migrations/)) all have row-level security: a user can
  read and write only rows with their own `user_id`. Kept PDFs go in a private Storage
  bucket under the user's own folder. See [accounts.md](accounts.md).
- **Client side.** [lib/repo.ts](../frontend/src/lib/repo.ts) is the library interface.
  [lib/cloudRepo.ts](../frontend/src/lib/cloudRepo.ts) implements it on Supabase. The
  IndexedDB version ([lib/db.ts](../frontend/src/lib/db.ts)) is used by unit tests, by the
  e2e tests' stand-in sign-in, and to move a library saved before accounts existed
  ([lib/localMove.ts](../frontend/src/lib/localMove.ts)).

## 17. Deployment

Details in [deploy.md](deploy.md).

- **Frontend:** a Vite build served as static assets by a Cloudflare Worker
  ([frontend/wrangler.jsonc](../frontend/wrangler.jsonc)); the Worker's code
  ([src/worker/site.ts](../frontend/src/worker/site.ts)) only answers missing script files with
  404. `VITE_API_BASE` points it at the API.
- **Backend:** a Docker image on Google Cloud Run, deployed by
  [deploy-backend.yml](../.github/workflows/deploy-backend.yml) through Workload Identity
  Federation. The text reader is LlamaParse, with optional Gemini fallback.
- **Self-hosting / local:** [docker-compose.yml](../docker-compose.yml) runs the API with a
  local `llama-server` OCR container. On a Mac with little RAM, running llama.cpp natively
  is faster (see the README).

## 18. Tests and benchmarks

- **Backend:** pytest in [backend/tests/](../backend/tests/), including the notation parser,
  the lookalike search, the regions on generated pages, and the annotation cases.
  `tests/test_real_pages.py` runs on private real book pages when they are present
  (`READ_PAGES=local_ocr|gemini` also runs the OCR).
- **Frontend:** Vitest unit tests next to the code, and Playwright e2e tests in
  [frontend/e2e/](../frontend/e2e/). The PDF tests use a generated book from
  [scripts/make_book_pdf.py](../backend/scripts/make_book_pdf.py).
- **Benchmarks:** [benchmarks/board-reading.md](benchmarks/board-reading.md) and
  [benchmarks/text-reading.md](benchmarks/text-reading.md), with scripts in
  [backend/scripts/](../backend/scripts/) (`bench_board.py`, `bench_text.py`,
  `bench_pages.py`).
