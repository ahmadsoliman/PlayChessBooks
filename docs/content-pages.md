# Public content pages (hooks and SEO)

Pages anyone can open without an account, meant to be found in search and shared:

| Path                                       | What it is                                                                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/games`, `/games/<slug>`                  | Famous games with our own story and notes                                                                                                                                           |
| `/games/<slug>/play`                       | The game as a lesson: Study, Guess the move, Explore, Play. Kept in memory, nothing saved. Ends with "Do this with your own chess books" and "Start your free week" when signed out |
| `/openings`, `/openings/<slug>`            | An opening's ideas and tips, and a famous game that shows it                                                                                                                        |
| `/chess-books`, `/chess-books/<slug>`      | Classic chess books described in our own words: what they teach, who they suit                                                                                                      |
| `/best-chess-books/<slug>`                 | Lists: `beginners`, `club-players`, `attacking-chess`                                                                                                                               |
| `/quiz`, `/quiz/<slug>`                    | "Which classic chess book fits your style?" and a shareable result page per book                                                                                                    |
| `/yt`, `/yt/<video>`, `/yt/<video>/<game>` | Short links for YouTube descriptions (`public/_redirects`), adding `utm_source=youtube&utm_medium=video&utm_campaign=<video>`. Sign-up saves the UTM tags as `signup_source`        |

## Content rules

All content lives in `frontend/src/content/` (`games.ts`, `openings.ts`, `books.ts`, `quiz.ts`).
Every word is our own. Games are public-domain moves; never copy a book's notes, text,
diagrams or covers, and never show a book's pages. `src/content/content.test.ts` checks that
every game is legal and ends as written, that notes fit the moves, and that every link between
pages points at something that exists.

To add a game: add it to `GAMES` (moves in SAN, notes by ply, `keyPly` for the share picture),
then run `npm run share-images` and commit the new picture.

## Prerendered HTML

`npm run build` ends with `npm run prerender`:

1. `vite.prerender.config.ts` builds `src/prerender.tsx` for Node (into `build/prerender/`).
2. `scripts/prerender.mjs` renders each page in `src/content/meta.ts` to HTML and writes
   `dist/<path>.html` with its title, description, canonical URL and Open Graph / Twitter tags,
   plus `dist/sitemap.xml` and `dist/robots.txt`. Set `SITE_URL` to build for another domain
   (default `https://playchessbooks.site`).

Cloudflare static assets serve `dist/games/opera-game.html` for `/games/opera-game`, so search
engines and link previews get the full text without JavaScript. The page sits in
`<div id="prerendered">` above the empty app root; once the app has loaded, it shows the same
page and removes the copy (and removes it after 4 seconds in any case).

## Share pictures

`npm run share-images` (after `npm run prerender`) draws the 1200×630 link-preview pictures into
`public/share/` with Playwright: games at their key position, openings after their first moves,
books and quiz results as plain covers. In this sandbox run it with
`PW_CHROME_PATH=/usr/bin/google-chrome`.
