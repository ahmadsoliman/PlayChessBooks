# Public content pages (hooks and SEO)

Pages anyone can open without an account, meant to be found in search and shared:

| Path                                                                   | What it is                                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/games`, `/games/<slug>`                                              | Famous games with our own story and notes                                                                                                                                                               |
| `/games/<slug>/play`                                                   | The game as a lesson: Study, Guess the move, Explore, Play. Kept in memory, nothing saved. Ends with "Do this with your own chess books" and "Start your free week" when signed out                     |
| `/openings`, `/openings/<slug>`                                        | An opening's ideas and tips, and a famous game that shows it                                                                                                                                            |
| `/chess-books`, `/chess-books/<slug>`                                  | Classic chess books described in our own words: what they teach, who they suit                                                                                                                          |
| `/free-books`, `/free-books/<book>`                                    | Whole books whose copyright has ended: the shelf, and a book's contents with its credit, edition and source. Signed in, also its PDF                                                                                         |
| `/free-books/<book>/<lesson>`                                          | One position or game of such a book as a lesson, in the author's words. The first ones open without an account, the rest ask to sign up. Not counted against the free lessons, kept in memory. Its canonical link is the book's page                           |
| `/best-chess-books/<slug>`                                             | Lists: `beginners`, `club-players`, `attacking-chess`                                                                                                                                                   |
| `/quiz`, `/quiz/<slug>`                                                | "Which classic chess book fits your style?" and a shareable result page per book. The answers travel as `?a=<one digit per question>`: the result then says why the book fits, and "Change my answers" reopens the quiz with them. The canonical link never has them |
| `/yt`, `/yt/<video>`, `/yt/<video>/<game>`                             | Short links for YouTube descriptions (`public/_redirects`); the bare `/yt` opens the free sample lesson (`/sample`). They add `utm_source=youtube&utm_medium=video&utm_campaign=<video>`. Sign-up saves the UTM tags as `signup_source` (docs/accounts.md)         |
| `/tt`, `/ig`, `/th`, `/x` (and `/<post>`, `/<post>/<game>` after each) | Short links for TikTok, Instagram, Threads and X: the bare link is the profile (bio) link, opening the free sample lesson (`/sample`) and adding `utm_source=<platform>&utm_medium=social&utm_campaign=bio`; with a post it adds `utm_campaign=<post>` |

## Content rules

All content lives in `frontend/src/content/` (`games.ts`, `openings.ts`, `books.ts`, `quiz.ts`).
Every word is our own, except in the free books below. Games are public-domain moves; never copy
a copyrighted book's notes, text, diagrams or covers, and never show a book's pages
(but for the scans of the free books). `src/content/content.test.ts` checks that
every game is legal and ends as written, that notes fit the moves, and that every link between
pages points at something that exists.

To add a game: add it to `GAMES` (moves in SAN, notes by ply, `keyPly` for the share picture),
then run `npm run share-images` and commit the new picture. A game that ended by resignation or
on time sets `endedBy`, and its story says so; the others must end in mate. Every game names an
opening page that names it back. Check each note's claim (what is attacked, pinned, forced or
mate) on a board or with an engine, and source every date, place and story; where accounts
differ, say so on the page.

Every book says plainly what it won't do (`notFor`), shown on its page and as a quiz result. An
opening may name the books on the site that use it (`books`), with a sentence each that the
book itself backs up.

## The quiz

`src/content/quiz.ts`. The level answer is a gate (only books whose `levels` include it can win;
"Not sure" lets all through). "What costs you games" and "How you like to learn" carry the most
points, the other questions break ties. The result lists the answers that gave the book most of
its points, says when the runner-up scored the same, and shows the next two books with what
sets each apart (`QUIZ_ANGLE`; `QUIZ_ALSO` when the page is opened without answers).
`content.test.ts` walks every answer path: every book must win somewhere, and none in a fifth or
more of them. Adding a book means giving it points, an angle and two books to look at next.

## Free books

A book may be here with its own text and diagrams once its rights are confirmed at the source: free
in the United States, the European Union and Egypt, with every author, translator and editor
checked. `backend/books/README.md` has the rule, the list and how a lesson is written. The book's
page must credit the author, the edition and the source, and say what we changed.

**Open to everyone:** a book's first section of examples. **With a free account (no subscription):**
the other lessons, the other sections' text, and the book's PDF with a border on every lesson. The
API answers these only to signed-in readers (`api/src/library.ts`), and none of it is in the site's
files. This holds for every book added later; the steps are in `backend/books/README.md`.

`backend/scripts/build_free_books.py` makes three things from `backend/books/<book>/`; don't edit
them by hand:

- `frontend/public/free-books/<book>/<lesson>.json`: the open lessons, fetched when opened
- `frontend/src/content/freeBooks/<book>.json`: the contents, without the locked text
- `api/library/<book>.json`: every lesson, all the text and the borders, for the API

`src/lib/freeLibrary.ts` asks the API for the locked parts. "Open the PDF" makes an ordinary book in
the reader's library (`shared` names the free book), with its borders and lessons filled in, so the
book view treats it like one of their own. `freeBooks.test.ts` checks that the site holds nothing
locked, `freeLibrary.test.ts` plays every move of every lesson and follows the borders from the
first lesson to the last, and `api/test/library.test.ts` checks that nothing is answered without a
good token.

## Prerendered HTML

`npm run build` ends with `npm run prerender`:

1. `vite.prerender.config.ts` builds `src/prerender.tsx` for Node (into `build/prerender/`).
2. `scripts/prerender.mjs` renders every public page to HTML: the content pages in
   `src/content/meta.ts` and the app's own public screens in `src/lib/pageMeta.ts` (landing,
   pricing, about, privacy, terms, refunds; the sample lesson gets its head only). Each file has
   its title, description, canonical URL, Open Graph / Twitter tags and schema.org JSON-LD
   (`src/content/structuredData.ts`). It also writes `dist/sitemap.xml`, `dist/robots.txt` and
   `dist/llms.txt`.
   Set `SITE_URL` to build for another domain (default `https://playchessbooks.site`).

Cloudflare static assets serve `dist/games/opera-game.html` for `/games/opera-game`, so search
engines and link previews get the full text without JavaScript. The page sits in
`<div id="prerendered" data-path="…">` above the empty app root; once the app shows its own
screen, it removes the copy. If the app's code fails to load or run, the copy of that same address
stays (or comes back), with a bar that offers to reload the page (`src/lib/staticCopy.ts`,
`src/components/ErrorBoundary.tsx`), so readers and search engines still get the page's text.

The landing page is written into `dist/index.html`, which Cloudflare also serves for every
address it has no file for (`/library`, `/lesson/…`). `public/prerender-guard.js` runs right
after the copy and removes it when the address isn't the page's own, so app screens never flash
the landing page. The empty shell from `vite build` is kept in `build/shell.html` so the
prerender step can run again without a new build.

## Search engines

- In the app, `src/lib/head.ts` keeps the title, description, canonical link and robots rule in
  step with the screen (`routeHead` in `src/lib/pageMeta.ts`; content pages set theirs in
  `ContentShell`). Screens that need an account, sign-in pages and unknown addresses get
  `noindex`; `/games/<slug>/play` points its canonical link at the game page.
- `dist/_headers` sends `X-Robots-Tag: noindex` on every `*.workers.dev` address (the old
  address and pull request previews), so only playchessbooks.site is listed.
- Every page in the sitemap can be reached from the landing page through plain links in the static
  HTML: a page that only the sitemap names is found late or not at all. `e2e/sitemap.spec.ts`
  follows the links and names the pages it can't reach, so a new page needs a link from another
  one (the quiz's result pages are listed on `/quiz`).
- `/llms.txt` (https://llmstxt.org) tells AI tools what the site is, what is free, what the plan
  costs, and lists the public pages. `src/content/llmsTxt.ts` makes it from the pages' own titles,
  descriptions, features and prices, so a new page or price is in it after the next deploy. Only
  the quiz's result pages are left out. `llmsTxt.test.ts` fails when a page is missing, for
  example one in a new section. Each static page names the file with
  `<link rel="describedby">`. What it can and can't do: `docs/seo.md`.
- Search Console and Bing Webmaster Tools steps: `docs/seo.md`.

## Share pictures

`npm run share-images` (after `npm run prerender`) draws the 1200×630 link-preview pictures into
`public/share/` with Playwright: games at their key position, openings after their first moves,
books and quiz results as plain covers. In this sandbox run it with
`PW_CHROME_PATH=/usr/bin/google-chrome`.
