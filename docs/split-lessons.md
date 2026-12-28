# Lessons split across photos, pages and columns (plan)

Status: steps 1–3 of the plan (§4) are built (2026-12-13), tested on a scanned two-column
book (*Attack with Mikhail Tal*, 23 pages in `fixtures-private/book-pages/tal`). See §6 and
§7 for what changed. Option E (continue a saved lesson) is next when wanted.

A lesson in a chess book often doesn't fit in one place. The notes run into the next
column, over the page break, or, when the user photographs the book, onto a second photo.
This page says what the app does today, where it breaks, the options, and a recommended
plan. How the pieces work is in [architecture.md](architecture.md) (§4 PDF books, §5.4
regions, §8 text reading); this page only cites them.

## 1. What works today

PDF books handle **one** continuation (PRD §24.1, `detect_regions` in
[pipeline/regions.py](../backend/app/pipeline/regions.py)):

- A lesson whose text reaches the bottom of a column takes the **head of the next column**
  (the text above its first diagram or heading) as a second box.
- A lesson that reaches the bottom of the **last** column gets `continues = true`, and the
  browser adds the next page's `lead` (the head of its first column) as a second part
  (`regionsOnPage` in [lib/books.ts](../frontend/src/lib/books.ts)).
- `cropRegion` in [lib/pdf.ts](../frontend/src/lib/pdf.ts) stacks the parts into one JPEG,
  and `regionText` tags each text run with its part. The text layer joins parts without a
  paragraph break unless the next part starts indented
  ([text/text_layer.py](../backend/app/text/text_layer.py)), and `parse_markdown` undoes
  hyphenation at a line end. So for a born-digital PDF with a simple break, the joined text
  is already right.

Photos: one image, one lesson. A photo of a two-page spread is split into columns like a
PDF page, so a lesson that runs from the left page to the right page already gets the
second column as its continuation (not yet tested on a real spread).

## 2. Where it breaks

Found by reading the code; none of these have a fixture yet.

| # | Case | What happens | Where |
|---|---|---|---|
| G1 | Lesson runs column 1 → column 2 → next page | Stops after column 2. Only the last column may set `continues`, and only when the lesson *started* in it | `detect_regions`, the `reaches_end` block |
| G2 | Continuation fills the whole first column of the next page and goes on to its column 2 (or to a third page) | Only the first column's head is taken | `lead` is `head_of(0)` only; the browser adds one lead |
| G3 | Diagram at the bottom of a column, **all** its text on the next column or page | No continuation, and the region is marked *position only* (no move numbers in its text) | `if reaches_end and below:` needs text below the board |
| G4 | Continuation of one or two lines ("…and wins. 1-0") | Dropped: a head needs 3 lines so a running head isn't mistaken for text | `MIN_HEAD_LINES` |
| G5 | Page number or footer under the last column | Included in the region (the region runs to the page bottom), and "112" lands in a comment | `stop_after` returns the page height |
| G6 | Running head on the next page | Included in the lead when the lead has ≥ 3 lines | `head_of` starts at the column's first line |
| G7 | Scanned PDF, lesson over two columns | Stack of tall, narrow parts is shrunk to 2500 px long side: one column plus most of another is ~500 px wide (~190 dpi), three parts worse. OCR quality drops | `cropRegion` final scale |
| G8 | Photo of page N, then a photo of page N+1 | No way to add the second photo. Users must crop to the first page and lose the end of the lesson | import flow takes one `image` |
| G9 | A diagram in the middle of a game's notes | Two separate lessons. Since 2026-12-27 one lesson when the game starts at its title; else **Join with the lesson above** | PRD §24.1 |

## 3. Options

### A. Fix region chaining in PDFs (G1–G6)

Make a continuation a chain instead of one hop.

- **Backend.** After any part reaches the end of its column, try the next column's head;
  repeat while the added head itself reaches the column end. Past the last column, set
  `continues`. Replace `lead: Box` with `lead: list[Box]` (head of column 1, then column 2
  if column 1 was all lead, …) plus `leadContinues`.
- **G3.** Let a region with no text below the board continue when the board itself ends
  at the column end, and decide `kind` from the continuation's text too.
- **G4–G6.** Replace the 3-line rule with real header and footer detection: a line in the
  top or bottom band of the page that is only a number, or whose text repeats at the same
  place on the neighbouring pages (the browser has their text layers; for scans, compare
  the line's ink box). Cut regions at the footer, start leads below the running head, then
  accept a lead of any length.
- **Frontend.** `regionsOnPage` follows the chain across pages (cap: 3 pages, 6 parts).
  The viewer already scans 3 pages ahead.

Cost: medium, backend rules plus synthetic PDF fixtures. Risk: a false continuation glues
the next lesson's intro onto this one; the stop rules (diagram, heading) still apply, so
that only happens on pages with no headings between lessons.

### B. Manual "The lesson goes on…" (all cases, escape hatch)

In the region menu, **Add the next part**: the user taps a found lead, or draws a box on
any later page or column. Stored in `book.edits` as extra parts of that region, so it is
remembered for the book like a moved border.

Cost: small to medium, frontend only (the region model already has `parts`). It covers
every layout the rules miss, including odd ones (a sidebar, a lesson continued "on page
114"), so it is worth having even with A.

### C. Send parts separately instead of one stacked image (G7, and the base for photos)

`POST /extract` takes the first image as today plus `continuations[]`: more images that
hold text only. The server reads the board and the start of the text from the first, the
text of each continuation separately at full resolution, and joins the readings before
parsing:

- **Join rule** (one function, for every reader): no paragraph break between parts unless
  the next part starts indented, with a heading or with a new numbered main-line move;
  undo a hyphen at the end of a part; drop a header or footer line if one slipped in.
- **Readers.** Gemini takes all parts in **one** call ("these images are consecutive parts
  of one lesson"), which also lets it join sentences itself. LlamaParse and the local
  reader get one call per part (LlamaParse parts run in parallel). The text layer needs no
  change.
- **Merging two readings** ([notation/merge.py](../backend/app/notation/merge.py)) works
  on the joined text, so it is unchanged.
- **Limits.** At most 4 continuations; each part counts toward the daily AI-reading cap,
  so a 3-part scanned lesson costs 3 LlamaParse pages.

PDF crops then send parts separately (each at up to 300 dpi) instead of stacking them. The
stacked JPEG stays accepted, so old clients keep working.

Cost: medium. Touches the text-source loop in [pipeline/run.py](../backend/app/pipeline/run.py)
and the readers, so it should land after the current LlamaParse/Gemini reading work.

### D. Photos: "Add the next page" (G8)

On the review screen (and on the crop screen), **The lesson goes on: add a photo**. For
each extra photo the browser calls `POST /regions` on it, preselects its `lead` (the text
before its first diagram or heading) in the existing crop tool, and the user confirms or
adjusts it. The crops go to `/extract` as `continuations[]` (option C). The board is read
only from the first photo, so a continuation photo with other diagrams on it is fine.

The same button covers the "lesson started on the previous page" case: the user starts
with the photo that has the diagram and adds the other one.

Cost: medium, mostly frontend (multi-photo state in `ImportSource`, a parts strip in the
review). Needs C.

**Cheaper variant, D0:** stack the photos in the browser into one tall image, like PDFs do
today. No backend change, but two full pages squeezed into 2500 px are ~1250 px each, too
small to read reliably. Only acceptable for a crop of a few lines; not recommended.

### E. Continue a saved lesson later

Keep each lesson's joined reading (the normalized markdown, a few KB) in the lesson
(`source.reading`). **Continue this lesson** on a saved lesson then takes one more photo or
PDF box, appends its reading and parses the whole text again from the same start FEN. It
also lets a lesson be re-parsed after parser fixes.

Cost: medium, plus a schema addition (additive, `schemaVersion` stays 1). The book's text
is already in the lesson as comments, so storing the reading in the user's own library
doesn't change what is kept. Worth doing, but after D.

### F. Lessons that span two diagrams (G9, done 2026-12-27 for games that start at their title)

Join two regions into one lesson; the second diagram becomes a **checkpoint**: the tree's
position at that point must match it, which also catches misread moves. This is the
multi-diagram lesson in PRD §19 "Later" and needs a way to tell which move the diagram
belongs to ("the position after 23...Kf7"). Out of scope for this plan.

## 4. Recommended plan

Three PRs, in this order:

1. **PDF chaining and page furniture** (A + B). Backend chain rules, header/footer
   detection, `lead` as a list, the G3 fix; frontend chain across pages and the manual
   **Add the next part**. Fixtures: new layouts from
   [scripts/make_book_pdf.py](../backend/scripts/make_book_pdf.py) (two columns, a lesson
   over a page break, over two columns and a page break, a diagram at the bottom, page
   numbers and running heads), each with the expected parts; an e2e test that imports a
   lesson over a page break and checks its last move.
2. **Parts in `/extract`** (C). Separate crops for PDFs, the join rule, one Gemini call
   for all parts. Tests: the 5 private pages cut in two at a sentence, at a move and at a
   hyphen, read from saved readings (no network), must give the same tree as the whole
   page.
3. **Multi-photo import** (D). UI, lead preselection, e2e on desktop and mobile with
   two fixture photos.

Then E when wanted; F stays in "Later".

Why this order: 1 fixes the most common case (born-digital PDFs, where the text layer
already joins parts correctly) with no change to reading; 2 is the shared base that 3
needs; 3 is the most visible feature but depends on 2.

## 5. Decisions (2026-12-13)

1. A lesson found by the app may run over at most 3 pages (`MAX_PAGES` in
   [lib/books.ts](../frontend/src/lib/books.ts)). It may have 20 parts, also when the reader joins
   borders or adds photos (`MAX_PARTS` in [lib/parts.ts](../frontend/src/lib/parts.ts);
   `MAX_CONTINUATIONS` = 19 in the API). It was 6 until 2026-12-28.
2. For an extra photo the app preselects the text at the top of it, and the user confirms
   or adjusts it.
3. Saved lessons may keep the text read from the book, so a lesson can be continued later
   (option E, not built yet).

## 6. Step 1: PDF chaining (PR 55)

Found on the Tal book (scanned, two columns, every game over several columns and pages):

| Problem on the real book | Fix |
|---|---|
| A dotted shadow along the page edge joined every line of the outer column into one "heading", so lessons stopped at once | `_ink` drops ink at the image border and specks under 4 px |
| Tight line spacing: descenders touching the next line made double-height "headings" | `_split_touching` |
| Running heads ("4   Attack with Mikhail Tal") counted as lesson text | `_page_furniture` |
| A new game starting mid-column ("Tal-Larsen", event, opening) was glued onto the lesson before it | `_mark_titles` |
| Lessons over column 1 → column 2 → next page → its two columns | `run_on`, `lead_parts`, `lead_continues`; the browser follows up to 3 pages |
| A diagram at the foot of a column with only its caption was "position only" and went nowhere | continues from the board's bottom; a continuing region is a lesson |
| Two-line continuations were dropped (3-line minimum) | one line is enough now that running heads are removed |

Plus **Add where it goes on** and **Remove its last part** in the region menu. Tests:
`tests/test_regions.py` (drawn pages, CI) and `tests/test_real_book_pages.py` (the Tal
pages against hand-checked answers; skips without the private fixtures).

## 7. Steps 2 and 3: parts read separately, more photos

- **`POST /extract`** takes `continuations`: up to 19 more images holding text only.
  `analyze` reads the text part of the lesson image, then each continuation, one call per
  part (`ReaderSource`), and joins the readings with `join_parts`
  ([text/parts.py](../backend/app/text/parts.py)): a part break is a line break, a word
  hyphenated over the break is put back together, and a new paragraph starts only after a
  sentence end followed by a heading or a bold main-line move (a new sentence alone often
  goes on the same paragraph, and a wrong break moves the author's text). The cross-check and the
  move-by-move merge then work on the joined text as before. Each part counts toward the
  daily AI-reading cap: a scanned lesson with 20 parts uses 20 of an account's 40 reads a day, and
  more than a free account has in all (15). A PDF's own text costs none when it reads cleanly. A
  paid reader reads the first part, then up to four at the same time (`at_once`), so that 20 parts
  are read within `JOB_TIMEOUT_S`.
- **PDF lessons** are cut out one image per part (`cropRegion` returns a list), each at up
  to 300 dpi, instead of one stacked image that shrank scanned text. The first image holds
  the diagram and goes to `/board`; the rest go as continuations.
- **Photos:** the review shows **The lesson goes on: add a photo**. The new photo is sent to
  `/regions`, and its lead (the text at the top of each column, before the next diagram or
  heading) is preselected in the crop tool; the reader confirms each box with **Add this
  part** (for a two-column page, the second column follows). Added parts show as
  thumbnails and can be removed ([components/import/MoreParts.tsx](../frontend/src/components/import/MoreParts.tsx)).
- One deviation from §3 C: every reader, Gemini included, gets one call per part rather
  than one call for all parts, so the readers, the cap and the merge stay the same.

Tests: `tests/test_parts.py` (the public sample page, and each hand-checked private page, cut at a side line, between sentences,
between paragraphs, inside the bold main line and inside a hyphenated word reads exactly
like the whole page), `tests/test_extract_api.py` (continuations read one by one and
joined; more than 5 refused), e2e for a PDF lesson's parts and for adding a photo.

Known limits: a lone single top line on a one-column page is taken for a running head;
the reading of a whole continued lesson by LlamaParse/Gemini was not run in the sandbox
(no keys); option E (continue a saved lesson) is not built.
