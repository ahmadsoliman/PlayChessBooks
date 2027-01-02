# Puzzle books

A puzzle book prints a diagram with a short task ("White to play", "Mate in 2") and its answer
under it, at the foot of the page, or in a section of answers. Puzzle mode lets a reader solve
such a diagram on the board, in the book viewer, beside the book's lessons. This is a first
draft; what it does and what it leaves for later is below.

## For the reader

- **Lessons or puzzles.** The book viewer's header has a switch, **Lessons | Puzzles**, kept per
  book (`Book.mode`). A page with three or more bare positions offers puzzle mode until the
  reader picks one. Nothing else changes with the mode: lessons can still be made from any
  border, and puzzles solved in either mode.
- **In puzzle mode** a border with a diagram shows a mark (? not tried, ✓ solved, ✗ missed), its
  menu starts with **Solve this puzzle**, and the text under its diagram and task line is
  covered, with **Show answer** on it. The header line counts solved and missed puzzles, with
  **Retry missed puzzles**.
- **Answers printed together.** A page of answers is marked with **These are the answers**, in
  the menu of a click on the page (or under **Book**). Its own text is read into answers by
  number (`Book.answers`), and the page is covered in puzzle mode.
- **Solving** (`/puzzle`, components/puzzle/PuzzleScreen.tsx). The board is read as for *Just
  load the position*; the check of the board is skipped when every square was read without
  doubt and the page says who moves. A move is right when it is the book's; otherwise Stockfish
  in the browser compares it with the best move, and a move as good counts too ("That works too.
  The book plays Qh7+."). The book's reply is played and the line goes on to its end. Any mate
  counts. **Hint** lights the piece to move; **Show answer** shows the book's answer (or the
  engine's line) and counts the puzzle as missed. **Board is wrong?** goes back to the check of
  the board. **Next puzzle** goes on in the book's order; **Explore** opens the position.
- A puzzle tried before opens again with the board as confirmed then (`Book.puzzles`).
- **Study record:** a puzzle solved on the first try, with no hint, is a move found, and every
  five puzzles solved in a day count as one lesson toward the daily goal and the streak.

## How it reads the page (lib/puzzles.ts, lib/puzzleStart.ts)

Everything comes from the PDF's own text, in the browser, with no AI and no page read:

- **Number:** the line over the diagram ("12", "No. 12", "(12)", "PROBLEM XII.").
- **Task:** a line with "White/Black to play/move/wins", "Mate in n", or "1.?" / "1...?".
- **Answer:** the text under the task line, when it has a move in it; else the answer with the
  puzzle's number in `Book.answers`. Answers are read as `(12) …`, `12) …`, or `12. …` when the
  numbers count up; one book uses one of these.
- **Moves:** the first legal move in the answer and the moves right after it, until words go on.
  Chess-font figurines (¢ £ ¦ ¥ ¤ †) and Unicode pieces are read as letters. A first move
  numbered "30..." is Black's. When the answer fits only the other side, the puzzle screen says
  so and offers to switch who moves or to check the board.
- **Who moves:** the task, else the answer's first move number, else the side the reader chose
  on the book's last such puzzle (`Book.puzzleSide`).
- **Order:** diagrams side by side in rows go row by row, left to right; otherwise down one
  column, then the next (`puzzlesInReadingOrder`).

## Not yet

- Scanned pages have no text to read: their puzzles are checked by the engine alone, and a page
  of answers can't be read. Reading them needs the AI page reader (one page read a page).
- Answers in other notations than today's and chess-font letters (old descriptive notation,
  German, Spanish, French) are not read as moves yet; they show as the book's text.
- A board drawn in a chess font (its squares are text) is read from the picture, not the text.
- Photos of puzzle pages; a free puzzle book.

## Tests

`src/lib/puzzles.test.ts` (reading), `src/lib/books.test.ts` (order), `e2e/puzzles.spec.ts` (the
whole flow on `e2e/fixtures/puzzles.pdf`, made by `backend/scripts/make_puzzle_pdf.py`).
