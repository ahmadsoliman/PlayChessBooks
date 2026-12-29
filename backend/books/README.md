# Free books

Whole books whose copyright has ended, as lessons that anyone can open at `/free-books`
(docs/content-pages.md). One folder per book:

- `book.toml`: the book's credit and source, and its chapters and sections in order, with the
  lessons of each. Text that belongs to no position stands here too.
- `lessons/<slug>.md`: one position or game each, in the author's own words.

`scripts/build_free_books.py` turns them into lessons with the same code that reads a photographed
page, and writes the files the site serves. Commit those too:

    cd backend && uv run python -m scripts.build_free_books

It writes nothing for a book in which a move is illegal or can't be read, a printed diagram is not
a position of its lesson, or a lesson is missing from the contents. CI fails when the files are
out of date.

## Which books may be here

Only a book that is free in the United States, in the European Union and in Egypt, checked at its
source: when and where the edition appeared, when the author died, and the same for a translator,
an editor and whoever wrote a preface or notes. Leave out a book that is free only in the United
States. Type from a scan of the original edition, not from a modern one: a later editor's notes,
algebraic version or new diagrams can have a copyright of their own. Credit the author, the
edition and the source in `book.toml`; the book's page shows them.

| Book               | Edition typed from                    | Who wrote it                                            | Source                                                                 |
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
