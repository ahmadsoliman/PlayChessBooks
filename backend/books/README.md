# Free books

Whole books whose copyright has ended, as lessons at `/free-books` (docs/content-pages.md). One
folder per book:

- `book.toml`: the book's credit and source, the lessons open to everyone, the scan, and its
  chapters and sections in order, with the lessons of each. Text that belongs to no position
  stands here too.
- `lessons/<slug>.md`: one position or game each, in the author's own words.
- `borders.json`: where each lesson is on the pages of the scan.

`scripts/build_free_books.py` turns them into lessons with the same code that reads a photographed
page, and writes the files of the site and of its server. Commit those too:

    cd backend && uv run python -m scripts.build_free_books

It writes nothing for a book in which a move is illegal or can't be read, a printed diagram is not
a position of its lesson, a lesson is missing from the contents, or a lesson has no border on the
scan. CI fails when the files are out of date.

## What is open, for every book

- **The first lessons are open to everyone:** `free` in `book.toml` names those of the first
  section with examples (in Chess Fundamentals the four of "1. Some simple mates"). Only these are
  files of the website.
- **The rest needs an account, not a subscription.** The other lessons, the text of the other
  sections and the scan are answered by the API to signed-in readers only (`api/src/library.ts`),
  and nothing here uses up a free lesson. Signed out, the contents page shows the titles with a
  lock, and a locked lesson asks to sign up.
- **A signed-in reader opens the book's PDF** like one of their own: it goes in their library, with
  a border on every lesson and the lesson behind it.
- The lock is on the site and its server. This repository is public, and so are the texts in it.

## Adding a book

1. Check its rights (below), and write its lessons and `book.toml`.
2. Name the open lessons in `free`.
3. Put the scan's address, SHA-256, size and number of pages under `[pdf]`: the edition the text was
   checked with. The API fetches it once, checks it against the SHA-256 and keeps it in its private
   bucket.
4. Measure the borders on that scan and write `borders.json`: for each lesson, its parts in reading
   order as `[page, left, top, right, bottom]`, in shares of the page, 20 at most. A lesson starts at
   its heading, or at the diagram that stands above it, or at the section's heading when it is the
   section's first; it goes on until the next one starts. The running head stays out. Look at every
   page with its borders drawn on it.
5. Run the script. Add the book to `src/content/freeBooks.ts` and `SHELF` in
   `src/components/landing/contentLinks.ts` (frontend), and to `LIBRARY` in `api/src/library.ts`
   with its line in `api/src/library.json.d.ts`.

## Which books may be here

Only a book that is free in the United States, in the European Union and in Egypt, checked at its
source: when and where the edition appeared, when the author died, and the same for a translator,
an editor and whoever wrote a preface or notes. Leave out a book that is free only in the United
States. Type from a scan of the original edition, not from a modern one: a later editor's notes,
algebraic version or new diagrams can have a copyright of their own. Credit the author, the
edition and the source in `book.toml`; the book's page shows them.

| Book               | Edition checked with                  | Who wrote it                                            | Source                                                                 |
| ------------------ | ------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------- |
| Chess Fundamentals | New York: Harcourt, Brace & Co., 1921 | José Raúl Capablanca (d. 1942); no translator or editor | [Internet Archive](https://archive.org/details/chessfundamental00capa) |

## How a lesson is written

```
---
label: Example 15
title: Three pawns to two on one side
fen: 6k1/5p2/6p1/8/8/6PP/5P2/6K1 w - - 0 1
---
The author's words before the first move.

**1. Kf1 Kg7 2. Ke2**

What he says after White's second move, with side lines like 2... f5 3. Ke3.
```

- Bold moves are the main line. Moves with numbers in plain text are side lines, read in their
  place; a move without a number in a sentence becomes a link to that move.
- Moves are in today's notation (`P - K 4` is `e4`), and the short names of pieces and squares are
  written out. Everything else is the author's text. Anything of ours goes in [square brackets].
- `[[8/8/8/... placement]]` on a line of its own is a diagram the book prints there. The build
  checks that the lesson reaches it.
- `{...}` around a few words keeps them as they are: a move repeated from the main line, or one
  the author only imagines.
- A game also has `white`, `black`, `event` and `date`.
