# Search engines and getting found

What the site does for search engines is in `docs/content-pages.md` (prerendered pages,
structured data, sitemap, noindex rules). This file is the part done by hand.

## Google Search Console

The domain property `playchessbooks.site` is verified by DNS, which covers every address
(http, https, www).

1. **Submit the sitemap.** Search Console → Indexing → Sitemaps → enter `sitemap.xml` → Submit.
   It lists every public page (about 40) and is rebuilt on every deploy, so submit it once.
2. **Ask for the main pages first.** URL inspection (search bar at the top) → paste the address →
   "Request indexing". Do it for `/`, `/games`, `/openings`, `/chess-books`, `/free-books`, `/quiz`,
   `/pricing`. The rest come through the sitemap. There is a daily quota of about 10.
3. **Check what Google sees.** In URL inspection, "Test live URL" → "View tested page" shows the
   HTML and a screenshot. The page text should be there, and the "User-declared canonical"
   should be the playchessbooks.site address.
4. **Check the structured data.** Enhancements → Breadcrumbs (appears after a few days). Or test
   one page at https://search.google.com/test/rich-results.
5. **Watch these reports over the first weeks:**
   - Indexing → Pages: "Excluded by noindex" for `/login`, `/library` and the like is expected.
     "Duplicate without user-selected canonical" or "Soft 404" on public pages is not.
   - Experience → Core Web Vitals (needs enough Chrome visitors before it shows data).
   - Performance → Search results: which searches show the site.
6. **Old workers.dev address.** It now answers with `X-Robots-Tag: noindex`. If it was ever
   indexed, it drops out on its own. To turn it off entirely, set `workers_dev` to `false` in
   `frontend/wrangler.jsonc` (keep `preview_urls` for pull request previews).

## Bing Webmaster Tools (also feeds DuckDuckGo, Yahoo, Ecosia and ChatGPT search)

1. https://www.bing.com/webmasters → sign in → "Import from Google Search Console". This copies
   the verified site and the sitemap in one step.
2. Optional: Bing's IndexNow lets a deploy ping Bing about changed pages. Cloudflare can do it
   without code: dashboard → the zone → Caching → Configuration → Crawler Hints → On.

## AI search (ChatGPT, Claude, Perplexity, Google's AI answers)

- **What decides it:** the crawlers being let in, and the pages' text being in the HTML. Both are
  so: `robots.txt` blocks only the app's private screens, and the public pages are prerendered
  (`/sample` is the exception: it is a board, with a title and description only). In Cloudflare, the
  zone → Security → Settings → "AI Crawler and Agent access policies" should say Allow for Search.
- **`/llms.txt`** is a small extra, not a way to rank. Google says its Search ignores such files
  (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), and OpenAI's
  page about its crawlers asks only that `OAI-SearchBot` is allowed
  (https://developers.openai.com/api/docs/bots). In May 2026, 97% of the files in a study of
  137,000 sites were not read at all (https://ahrefs.com/blog/llmstxt-study/). Who reads them most
  among AI tools are agents working for a person, which then get our own short description, prices
  and links.
- **Is it read?** Cloudflare → the zone → AI Crawl Control shows which AI crawlers came and what
  they opened.

## Off-site: places to be listed

Only moves and our own words in anything posted (no book covers, page photos or copied notes).

- **Product directories:** Product Hunt launch, AlternativeTo (as an alternative to Chessable,
  ChessBase Reader, Lichess Studies), SaaSHub, There's An AI For That (the AI coach),
  Indie Hackers, Hacker News "Show HN" (open source angle), the GitHub repo topics (`chess`,
  `chess-training`, `ocr`, `pwa`) and a link from the repo's About box.
- **Chess communities** (read each one's self-promotion rules first; post as the developer,
  ask for feedback): r/chess, r/chessbeginners, r/ChessBooks (best fit), Lichess forum
  "Off-topic"/"Lichess Feedback" and a Lichess Study or blog post using a famous game,
  Chess.com forums and a Chess.com club, ChessPub forum, the English Chess Forum, chess
  Discord servers, Chess Stack Exchange answers where a reader asks how to study from books.
- **Content that earns links:** the famous-game pages and `/quiz` are made to be shared; a
  YouTube short per famous game using the `/yt/<video>/<game>` links; guest posts or an
  interview on chess blogs and podcasts (for example Perpetual Chess).
- **Open source lists:** awesome-chess lists on GitHub, alternativeto's open source filter,
  F-Droid-style PWA lists (e.g. Appscope, store.app).
