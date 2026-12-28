# Test pages from out-of-copyright books

Real diagrams and pages from eight chess books that are free to use in the US, the EU and Egypt:
every author had died by 1942 and every book was printed by 1921. They show how the app copes with print styles it wasn't tuned on. Results and the list of fixes:
[docs/benchmarks/public-domain-books.md](../../../../docs/benchmarks/public-domain-books.md).

| Files start with | Book | Author, died | Scan at the Internet Archive |
|---|---|---|---|
| `capablanca-1921` | Chess Fundamentals, New York 1921 | J. R. Capablanca, 1942 | `chessfundamental00capa` |
| `lasker-1910` | Common Sense in Chess, New York 1910 | Emanuel Lasker, 1941 | `commonsenseinche00laskrich` |
| `staunton-1848` | The Chess-Player's Handbook, London 1848 | H. Staunton, 1874 | `chessplayershand00stau` |
| `dufresne-zukertort-1873` | Grosses Schach-Handbuch, Berlin 1873 | J. Dufresne, 1893; J. H. Zukertort, 1888 | `grossesschachha00zukegoog` |
| `vazquez-1874` | Analisis del juego de ajedrez, Mexico 1874 | A. C. Vázquez, 1901 | `analisisdeljueg00vzgoog` |
| `sphinx-1866` | Le Sphinx, journal des échecs, Paris 1866 | P. Journoud (editor), 1882 | `lesphinxjournal00jourgoog` |
| `philidor-1803` | Analyse du jeu des échecs, Strasbourg 1803 | A. D. Philidor, 1795 | `bub_gb_cikCAAAAYAAJ` |
| `salvioli-1885` | Teoria e pratica del giuoco degli scacchi I, Venice 1885 | C. Salvioli, 1930 | `teoriaepraticad01salvgoog` |

`pdfNNN` is the page of the Internet Archive's PDF, `pNN` the page number printed in the book.

- `diagrams/`: one diagram per image, with its position in `answers.json`, checked by hand. Most
  were picked because the reader gets them wrong, so the share read right here is not the
  reader's accuracy. `salvioli-1885-pdf094-crop.jpg` is a lesson as the browser cuts it out.
- `pages/`: five lessons with their diagram, the page's text copied by hand (`.md`), the moves it
  must give (`.pgn`) and the starting position (`answers.json`).
- `games/`: game scores without a diagram that belongs to them (`.md` and `.pgn`). The two
  `capablanca-1921-gameNN` files are games 1 and 11 of *Chess Fundamentals* as Project Gutenberg
  prints them (eBook 33870), with its page numbers and picture marks taken out.

Only add books that are free in all three places: 70 years after the death of the author, any
translator and any editor. Other real book pages stay in `fixtures-private/`.
