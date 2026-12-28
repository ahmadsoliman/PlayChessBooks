# Old books benchmark (2026-12-27)

How the app reads eleven out-of-copyright chess books, printed from 1803 to 1924 in five
languages. None had been tested before. Three numbers sum it up:

- **Boards:** 79 of 166 diagrams (48%) come out exactly right. 145 (87%) are found on the page.
- **Moves:** none, in any of the eleven books. Every one prints its moves in a notation the
  parser doesn't know. The same games in today's notation are read without a mistake.
- **Whole lessons:** none is usable without setting up the board or typing the moves by hand.

### Since then (2026-12-28)

- **English descriptive notation is read** (fix 1, English part). The three English pages in the
  test set (Capablanca, Emanuel Lasker, Staunton) give every main-line move: 25 of 25. So do 13
  of the 14 games of *Chess Fundamentals* (Project Gutenberg's text); the fourteenth stops at a
  misprint (`P K 4` with no dash). Edward Lasker's *Chess Strategy* and Znosko-Borovsky's *The
  Middle Game* were not measured again. German, Italian, Spanish and French are still 0.
- **Boards found:** the finder also looks with local thresholds and at two thirds and half the
  size of a large image (fix 2, in part). 3 of the 5 missed test diagrams are found now
  (`salvioli-1885-pdf094-crop.jpg` among them); `salvioli-1885-pdf101.jpg` and `-pdf165.jpg`
  still aren't. The 396 pages were not measured again.
- **Move numbers before a `P`** count when the text layer tells a lesson from a bare position (fix
  3, in part). The app still trusts a scan's hidden text.

The scorecard below is as measured on 2026-12-27.

## Scorecard

36 evenly spaced pages per book, from the Internet Archive's PDFs, drawn at the sizes the browser
uses (1600 px to find lessons, 300 dpi for the cut-out lesson). Every board was compared with the
print by eye. Drawings that show no position (arrows, numbered squares) are left out. One diagram in Chess
Fundamentals prints White's queen in black; reading it as printed counts as right.

| Book | Language, print | Diagrams | Found | Exact | Notation | Main-line moves read |
|---|---|---|---|---|---|---|
| Capablanca, Chess Fundamentals, 1921 | English, hatched squares | 20 | 20 | 18 | `Kt—Q 4`, `P×Kt` | 0 of 4 |
| Edward Lasker, Chess Strategy, 1921 | English, hatched | 24 | 24 | 17 | `B—K 3` | 0 of 1 |
| Emanuel Lasker, Common Sense in Chess, 1910 | English, large diagrams | 13 | 13 | 12 | `R×Ktch`, `QR—Q` | 0 of 9 |
| Znosko-Borovsky, The Middle Game, 1922 | English, diagrams set into the text | 12 | 11 | 3 | `Kt—R 5` | 0 of 4 |
| Staunton, Chess-Player's Handbook, 1848 | English, thin old pieces | 11 | 9 | 3 | `R. to Q. Kt.'s 2nd.` | 0 of 12 |
| Tartakower, Die hypermoderne Schachpartie, 1924 | German, two columns | 9 | 7 | 6 | `Se5×f7`, `Tf7—f6` | 0 of 23 |
| Dufresne and Zukertort, Schach-Handbuch, 1873 | German, uneven scan | 36 | 31 | 20 | `Sg5 n. f7`, `Kf7—e6` | 0 of 7 |
| Vázquez, Analisis del juego de ajedrez, 1874 | Spanish, almost no diagrams | 1 | 1 | 0 | `CR—3 A`, `P 4 R` | 0 of 16 |
| Le Sphinx, 1866 | French, bishops drawn as jesters | 16 | 16 | 0 | `P. 4 FR`, `P pr. P` | 0 of 16 |
| Philidor, Analyse du jeu des échecs, 1803 | French, letters for pieces | 5 | 4 | 0 | `F c 4 — f 7 : †` | 0 of 30 |
| Salvioli, Teoria e pratica, 1885 | Italian, two columns | 19 | 9 | 0 | `Cb5—c7+`, `Re8—f7` | 0 of 17 |
| **Total** | | **166** | **145** | **79** | | **0 of 139** |

**Moves** were measured on one lesson or game per book, copied by hand as a perfect text reader
would return it, so they show the parser alone. **Side to move:** no book prints a marker beside
its diagrams, and with no moves read there is nothing to work it out from, so the reader of the
book has to choose it every time.

**Not measured: the live text reader** (Gemini or LlamaParse). No key was available and each page
costs money. Once the notation work is done, these need it: how well it copies old notation and
two-column move tables, black-letter headings, and the smudged pages of Le Sphinx and Salvioli.

## What to fix first

1. **Read old and foreign notation.** Blocks every lesson in every book. By number of books:
   - English descriptive (5 books): `P—K 4`, `Kt—Q 4`, `R×Kt ch`, `Castles`, and Staunton's
     `R. to K. B's 6th (ch.)`.
   - From-square and to-square with local piece letters (4 books): German `Sg5×f7`, `Sg5 n. f7`,
     `0—0`; Italian `Cc3—d5`, `Arrocca`; French `F c 4 — f 7 :`.
   - Spanish and French descriptive (2 books): `CR—3 A`, `P 4 R`, `D. 5 T, échec`, `Enroca`.

   Work out the language for the whole book, not move by move: `Re8—f7` is a king move in Italian
   and French (R for re, roi), while an English R is a rook.
2. **Find boards at any size and on uneven scans** (`pipeline/layout.py`). Two causes, both cheap:
   - Four Salvioli lessons are found on the page and then lost in the cut-out lesson, which ends
     as "No chess diagram was found". The larger image breaks the 5 px gap closing. The same
     cut-outs at two thirds of the size are all found. Example: `salvioli-1885-pdf094-crop.jpg`.
   - One black-and-white threshold for the whole page misses faint or shaded boards. A trial that
     also used local thresholds found 13 of the 21 missed boards, with no false ones on the 396
     pages: 158 of 166 (95%). It has to be added to today's method, not replace it, since alone it
     lost five boards. Example: `salvioli-1885-pdf165.jpg`.
3. **Don't trust the text hidden in a scan** (`looksScanned` in `lib/pdf.ts`). 7 of the 11 PDFs
   carry the archive's own OCR text, so the app takes them for digital books: it reads that text
   before the paid reader and uses it to tell lessons from bare positions. Move numbers before a
   `P` don't count there, so Chess Fundamentals drops from 20 lessons to 5 of 20 diagrams, and
   Chess Strategy from 17 to 4 of 24.
4. **Teach the board model old pieces.** 62 of the 141 boards it was given are wrong. The common
   causes, with an example each:
   - a queen, bishop or pawn read in the wrong colour (`capablanca-1921-pdf084.jpg`);
   - pure black-and-white scans: in Dufresne, 4 of 15 exact, against 16 of 16 for the grey pages
     of the same book (`dufresne-zukertort-1873-pdf342.jpg`);
   - unknown shapes: jesters, helmets, letters, upside-down pieces (`sphinx-1866-pdf068.jpg`).

   Blurring or shrinking the image first made it worse (7 to 14 of 30 boards exact, against 15), so
   this needs training on such boards. Until then, a warning when one side has two queens and the
   other none would have caught 13 of the 62 wrong boards and flagged no right one.
5. **Two columns seen as one.** On 7 of 14 two-column pages, all in Tartakower and Salvioli, the
   lesson border takes in the other column's text. Several have a printed line between the columns.
6. **Text beside a diagram is left out.** Only the text above and below the board is read. In The
   Middle Game 8 of 12 diagrams have text, sometimes moves, beside them.

## Which books can be published free

Terms checked: US, printed before 1931; EU, 70 years after the death of the author and any
translator or editor; Egypt, 50 years after the author's death (Law 82 of 2002, article 160).

| Book | Last death that counts | US | EU | Egypt |
|---|---|---|---|---|
| Chess Fundamentals | Capablanca 1942 | free | free | free |
| Common Sense in Chess | Em. Lasker 1941 | free | free | free |
| Staunton's Handbook | Staunton 1874 | free | free | free |
| Schach-Handbuch | Dufresne 1893 | free | free | free |
| Vázquez | Vázquez 1901 | free | free | free |
| Le Sphinx | Journoud 1882 | free | free | free |
| Philidor | Philidor 1795 | free | free | free |
| Salvioli | Salvioli 1930 | free | free | free |
| Die hypermoderne Schachpartie | Tartakower, 4 Feb 1956 | free | from 1 Jan 2027 | free |
| The Middle Game in Chess | Znosko-Borovsky 1954; translator not named | free | unclear | unclear |
| Chess Strategy | Ed. Lasker 1981, du Mont 1956 | free | from 2052 | not before 2031 |

- **Shortlist, in the order I'd publish:** Chess Fundamentals, Common Sense in Chess, Staunton's
  Handbook, then Dufresne and Zukertort. Tartakower can join in January. The first two have the
  best boards and only need the English notation.
- **Use scans that weren't made by Google** for books on the site: Google asks that its scans not
  be used commercially. That is a request, not copyright, and the scans used here for the
  first three books on the shortlist aren't Google's.
- The Egyptian term comes from summaries of the law, not its own text, and only the terms above
  were checked. This is not legal advice.

## Run it again

The test pages are in `backend/tests/fixtures/public-domain/`, from the eight books that are free
in all three places. `tests/test_public_domain_books.py` runs them and lists what isn't read yet;
a fix makes its test fail until the name is taken off the list.

```sh
cd backend
uv run pytest tests/test_public_domain_books.py
uv run python -m scripts.bench_board tests/fixtures/public-domain/diagrams
uv run python -m scripts.bench_pages tests/fixtures/public-domain/pages
```

With the test pages: 7 of 24 diagrams exact (they were picked for their mistakes), 0 of 5 lessons.
