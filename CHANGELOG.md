# Changelog

## Unreleased

- **Puzzle books, a first draft.** A book's borders can be used as **Lessons** or as **Puzzles**,
  switched in the book's header on wide screens or under **Book** on any screen, and kept per book; a page of three or more bare positions offers
  puzzle mode. In puzzle mode a diagram's border shows whether its puzzle was solved or missed,
  opens with **Solve this puzzle**, and covers the text under the task line. The puzzle opens on
  its own screen (`/puzzle`), at once when the board was read without doubt and the page says
  who moves. A move is checked against the book's answer, read from the PDF's own text under the
  diagram or from a page marked **These are the answers**, by number; a move the book doesn't
  give counts when Stockfish in the browser finds it as good, and any mate counts. **Hint**,
  **Show answer**, **Board is wrong?**, **Next puzzle** and **Explore** are on the screen, and the
  book counts solved and missed puzzles, with **Retry missed puzzles**. Each puzzle solved on the
  first try is a move found in the study record, and five solved puzzles count as a lesson toward
  the daily goal. No AI is used: scanned pages are checked by the engine alone for now. See
  docs/puzzles.md.

- **"Show side lines" at the end of a lesson.** With "Hide side lines" on, it was easy to forget that
  the author gave more lines than the text shows. The end of lesson banner now has a button that
  brings them back, the same as unticking the box. It shows only while the lesson has lines hidden.

- **Small diagrams are read right.** On a whole page at screen size, a diagram is only about 220
  pixels wide. There the board's outline also took in the caption above it and the letters below it,
  so every row was read from the wrong place, and the answer could be as odd as "White has 2 kings".
  The detail was enough: the same board, cut out right, is read without a mistake. A board narrower
  than 512 pixels is now looked at again, enlarged, to find its real outline. On 780 small copies of
  49 pictures of book diagrams, 769 are now read exactly (525 before), and larger ones are read as before.

- **A board that can't be read opens the board editor.** An uploaded photo whose position was
  impossible, or where no diagram was found, ended in an error with only "Try again". The editor now
  opens on the normal starting position, next to the photo, with a note to set the board up by hand.
  The same goes for a PDF border whose board can't be read. A PDF border with no diagram in it still
  offers to read its text. Errors that aren't about the board, such as no connection, keep "Try
  again" and also offer to set up the board by hand.

- **Text beside a diagram is read.** In a photo, a screenshot or a PDF border with the diagram on one
  side and the text on the other, only what stood above or below the diagram was read. The readers got
  an almost blank strip, and the lesson came out empty or ended with "No moves in bold were found".
  Lines of text left or right of the diagram now count as the lesson's text, both in the picture that
  is read and in a PDF's own text. A label such as "25c" and the W or B beside a diagram are still
  left out. A picture of a board with no text at all is no longer sent to a reader: you get the
  position straight away, with a note that no text was found.

- **No more "unlimited lessons".** The landing page, the pricing page's answer about the free week,
  and the descriptions for search engines and AI tools promised "unlimited lessons" or "every page of
  your books". They now say "lessons from all your books". The plan's upper limit, 300 pages a month
  against abuse, is a small note under the plan on the pricing page and in `/llms.txt`, and no longer
  part of the plan's list. The limit itself hasn't changed.

- **An `/llms.txt` for AI tools.** A short text file that says what PlayChessBooks is, what is free,
  what the plan costs, and lists the public pages with a line about each. The address showed the
  home page before. The build makes it from the pages' own titles, descriptions and prices, so it
  stays in step with them, and every public page names it in its head.

- **Signed in, the public pages open your library.** The "Start free" button at the end of the
  games, openings, books and free-books pages, and beside each book, stayed the same for a reader
  with an account. It now says "Open Library" and opens it. The landing page, which hid the button,
  has "Open Library" in its place, next to the offer of the free week for an account without the
  plan. The static copy of each page still says "Start free", for visitors and search engines.

- **A public page keeps its text when the app's code fails.** Openings, games, books, quiz pages and
  the site's other public pages come with their text in the HTML. When the app's code didn't load,
  that text gave way after 4 seconds to an empty page or "Something went wrong on this page", which a
  search engine could keep (Googlebot met it on December 31 and January 1). Now the text stays, or
  comes back, with a bar at the bottom that offers to reload the page. The app's own screens
  (`/library`, lessons) show the error screen as before. Error reports from search engines' crawlers
  are logged as `CLIENT_CRAWLER` (INFO) and no longer count as browser errors or send an alert email.
- **A study streak, a daily goal and badges.** The library opens with how many days in a row you
  have studied, the last seven days, today's goal (lessons a day: 1, 2, 3, 5 or no goal) and your
  badges. The end of a lesson says how today is going and shows any badge it just earned. There are
  11 badges, each for real study: the first lesson, 10 and 50 lessons, every move found on the
  first try in a lesson of five or more, 100 moves found, a round of Retry mistakes played through,
  a whole group or a free book's chapter done, a whole free book, and 3, 7 and 30 days in a row.
  A day is a day of the device's own clock, and counts when a lesson was played to its end (or a
  round of Retry mistakes). Each lesson counts once a day. Nothing nags: no messages about a lost
  streak, no emails or notifications, and one click hides it all (Account, Study record, brings it
  back, or clears the record). The record is one account setting, so it follows you to every
  device; a copy in the browser keeps it working offline and is merged in once the account can be
  reached. Without an account it stays in the browser, shows on a free book's page, and moves into
  the account at sign-in. The privacy policy names the study record. A setting holds at most 16 KB,
  so the record stays small: each lesson is kept as a short key, and days older than 120 days (or
  more of the oldest, if it is still too big) are folded into totals and the dates of each run of
  days in a row. Streaks, badges and the goal read the same from them.

- **Ten new public pages and a quiz that explains itself.** Three famous games, each with an opening
  page: Steinitz against von Bardeleben, Hastings 1895, with the Italian Game; the Gold Coins Game,
  Levitsky against Marshall, Breslau 1912, with the French Defence; and Rubinstein's Immortal Game,
  Łódź 1907, with the Queen's Gambit Declined. Four book pages fill the gaps the quiz couldn't
  answer: Bobby Fischer Teaches Chess for tactics, Silman's Complete Endgame Course for endgames
  (said plainly to be a modern book), Kotov's Think Like a Grandmaster for calculation, and
  Capablanca's My Chess Career. Which ones, and why, came from research into what learners play and
  which books are recommended most; the stories that sources tell differently (the gold coins, how
  von Bardeleben left) are told as disputed. Every move was replayed and every tactical claim in the
  notes checked with an engine. The French and Queen's Gambit pages point to the games in Chess
  Fundamentals that use them, and every book page now says what the book won't do.
  The quiz now has ten results. Level works as a gate, so a beginner is never sent to an advanced
  book, and "Not sure" is an answer everywhere it matters. The result says which answers chose the
  book, what it won't do, and two books worth a look with what sets each apart, and says so when the
  runner-up scored the same. Back keeps your answers, and "Change my answers" reopens the quiz with
  them filled in. The answers travel in the address (`?a=…`); the shared and listed address of each
  result stays `/quiz/<book>`, as before.
- **The letters and numbers printed around a diagram (a to h, 1 to 8) no longer end up in a lesson's
  text.** When a page was read, only the squares of its diagrams were taken off the picture. The
  labels beside them stayed, whole or cut, and were read as text. They are now taken off on every
  side, in photos and in PDF books, and the text above, below and beside the diagram stays, also
  when it nearly touches it. Lessons made before keep their text; making one again from its page
  reads it without the labels.
- **The first free book: Capablanca's Chess Fundamentals (1921), the whole book as 84 lessons** at
  `/free-books`. The first four are open to everyone; the rest need an account but no subscription,
  and none counts against the free lessons. Signed-in readers also open the book's own PDF, with a
  border on every lesson that leads to it, and it stays in their library like one of their books.
  The API answers the locked lessons and the PDF only to signed-in readers. The words are the
  author's; the moves are in today's notation. Every move is checked as legal, and every board
  against the diagrams of the 1921 edition. Links lead there from the landing page, the library,
  the footer and the book's own page, and each lesson ends with the next one. A book is written as
  text files in `backend/books/` and built with `scripts/build_free_books.py`; its README says
  which books may be there.
- **A border drawn quickly in a PDF book is no longer lost.** While the page was still busy, letting
  go could count as no border at all, or as a smaller one.
- **The first page after a quiet spell no longer waits for the server to start**, most of the time.
  The server on Cloudflare sleeps after 5 quiet minutes and takes 10 to 20 seconds to come back. The
  app now asks for it as soon as a book is opened, a border is picked or a photo is about to be
  added, so it starts while the reader is still choosing. The board model is loaded at the start,
  not at the first board, and the server's image no longer holds every Python package twice.
- **Error emails and the dashboard's server numbers come from Cloudflare**, where the API runs now;
  they still read Google Cloud. The backend's own log lines didn't reach Cloudflare's log at all, so
  its Worker now collects them after each request and logs them itself. The dashboard's Worker gets
  every run of the API's Worker, keeps the counts, and emails about failed requests, backend errors,
  browser errors and reached daily limits: at most every 30 or 60 minutes each, with everything new
  since the last one. The days on Cloud Run stay in the charts. Setup is in dashboard/README.md.
- **The database is backed up every day** to a private bucket on Google Cloud: the last 3 days, and
  one copy a week for 4 weeks. Each backup is first restored into an empty database and compared
  with the live one, table by table. How to set it up and how to restore is in docs/deploy.md;
  `deploy/db-backup/restore.sh` puts a backup back into the same project or a new one. Kept PDFs
  aren't in it. The privacy policy names the backup and says that it expires within six weeks.
- **The API and readers' PDFs can run on Cloudflare** (`api/`, off until it is switched on): a Worker
  that runs the backend in one container, and keeps the PDFs in a private R2 bucket. Old PDFs stay
  readable from Supabase while they are copied, and every copy is checked. Setting
  `VITE_API_BASE` and the new `VITE_BOOK_FILES_URL` switches the website over; the privacy page
  follows them. Steps and the way back are in api/README.md.
- **The dashboard no longer wakes the server.** Its hourly check of the API started a sleeping
  Cloud Run server, which Google then bills for up to 15 idle minutes. The API's numbers on the
  page come from Google Cloud now; the website is still checked every 5 minutes.
- **The server is billed only while it works.** The backend runs with request-based billing on
  Cloud Run, so the idle minutes after a visit cost nothing. For that, `GET /jobs/{id}` now stays
  open until a page's reading has news (at most 40 seconds) instead of answering at once, and the
  app asks again without a pause, so a finished lesson also shows up to a second sooner. A reading
  that nobody waits for, on a phone with its screen off, stands still and goes on when the app is
  back; that time doesn't count towards its limit. How to switch back is in docs/deploy.md.

- **Borders under a title over two columns:** a game whose title takes four lines or so (*Game 2*,
  the players, the place, the opening) got one wide border around both columns, since the title's
  lines crossed the gap between them. It now gets a border for each column, left then right, that
  start under the title. A game whose right column was cut off at the title's second line, or left
  out, has all of it, and text above such a title goes on from the left column to the right one.
  Pages looked at before keep their borders; **Book → Look for lessons again** finds them anew, and
  lessons and changed borders stay.
- **Join with the lesson above** is always in a border's menu. Where it can't be used it is greyed
  out, with the reason under it: a lesson was made from the border, nothing is above it, or the two
  have too many parts. Borders drawn by hand can be joined too, with *Undo*. A border started
  outside every other one now makes the lesson above longer; it only went away.
- **A lesson can have 20 parts** (it was 6): borders in a book, and photos. A paid reader reads up
  to four parts at the same time, so a long lesson is ready in time. Each part read by AI still
  counts as one page. Self-hosting: the upload limit in `deploy/Caddyfile` is 32 MB now.

- **Opening the site during a release** could leave some pages broken in that browser ("Something
  went wrong on this page."), also after a reload: a script file that wasn't there yet was answered
  with the home page, and the browser kept that for a year. A missing script file now gets a 404
  that nothing keeps, and a browser that still holds a wrong copy replaces it by itself the next
  time a page fails to load.
- **No boards in blocks of text:** the board finder's look at a smaller copy of a page took two
  blocks of text in an old German book for boards. A board only that look finds now has to look
  more like a board.
- **A tour of the PDF view and of Study mode** opens the first time each is on screen: five cards on
  a book's pages (borders, their menu, a missed lesson, finding your way, what is under *Book* and
  *?*) and six in a lesson (guessing, the text, the moves, the study options, Play, Explore and the
  coach, sharing). What a card is about is lit and the rest is dimmed; the border's step opens its
  real menu. Skip, Escape or the last card end it for good, in this browser and in the account, so
  another device doesn't show it again. Leaving the screen half way doesn't count.
- **The PDF view has a "?" button** like a lesson's (the ? key opens it too). Both sheets now start
  with *Take the tour of this screen* and end with what else is good to know there.

- **Old English notation:** pages that print moves as `P-K4`, `Kt x B ch` or Staunton's
  `R. to K. B's 6th (ch.)` become normal lessons, with the moves in today's notation. The app
  tells from the page which notation it is in, so pages in today's notation read as before. A
  move like `Kt-B3` or `PxP` is settled by the board and by the moves that follow it. Tried on the
  14 games of Capablanca's *Chess Fundamentals* (1921): 13 are read to the last move, and one
  stops at a misprint.
- **Boards on old scans:** the board finder also looks with a threshold worked out for each part
  of the page, and at a smaller copy of a large image, and only adds boards the first look missed.
  3 of the 5 test diagrams it missed are found; nothing changes on the other test pages.
- **Lessons in old books:** a move number before a pawn move (`1 P-K4`) or a row of dots
  (`19. ...... QxKt`) now counts when the text layer tells a lesson from a bare position.
- **A famous game that doesn't exist** (`/games/undefined/play`) now says so and links to the games
  there are. Signed out, it stayed blank and was reported as an error: the app looked for the game
  in the library, and nobody was signed in.
- **A removed border comes back when it was wrong:** *Look for lessons again* kept a removed border
  away also when the new one has another shape, so a page whose wide borders were removed showed
  none of the right ones. It now stays away only when the new border is the same.
- **Borders on two-column pages:** a column that is nearly all diagrams (a page of exercises beside
  the end of a game) was taken for part of the column next to it, so its borders ran over the
  whole page. So were the columns of a page with a title or a printed line between them, and a
  page with grey scanner dots there. The number over a diagram ("No. 2") is now inside its border,
  and a heading over the first diagram is no longer added to the lesson before it. Pages looked at
  before keep their borders; **Book → Look for lessons again** finds them anew, and lessons and
  changed borders stay with their diagrams.
- **Split here** in a border's menu cuts it in two at the click. On a diagram it cuts above it: a
  click inside one used to leave a thin strip of the board. Outside every border the menu says
  **Start a border here** (it was *Start a lesson here*).
- **Changing a border's size** always counts, also when it was cut before: it went back to where it
  was cut. The new size shows at once, with *Saving…* until it is saved. Enter saves, Escape
  cancels, and after either the menu is closed instead of showing the border's menu again.
- **Menus on a book page** close on a click anywhere outside them, also outside the pages.

- **One free week per person:** *Start again* after a free week or a plan has ended now opens
  checkout on a price without a free week: the same amount, paid on the day, and every button and
  note says so. A second free week that starts another way gives no access; the app says when
  Paddle would charge for it and cancels it with one press. New prices in `deploy/paddle`
  (`VITE_PADDLE_PRICE_MONTH_NO_TRIAL`, `VITE_PADDLE_PRICE_YEAR_NO_TRIAL`) and a migration; the
  order to go live is in docs/billing.md.
- **The quiz lists the books it can suggest,** each with a link to its result page. Search engines
  could find those six pages only through the sitemap.
- **Keep my plan:** a cancelled plan can be kept on the account page for as long as it still runs.
  The free week goes on as it was, and the page says what is charged and when before it does.

- **Changed borders are saved before they show:** starting, joining or undoing a lesson on a book
  page used to show first and save after, so a reload right then could lose it, and without a
  connection nothing said that it wasn't saved. Changes to one book now also wait for each other in
  the account: a border changed while pages were being looked at could be overwritten. A click on a
  page that is still being looked at says so.
- **Lessons without a diagram:** in a PDF with text, a game now gets its own border from its title
  ("Game 12", "Smith - Jones" over move 1), also when no diagram is near it. Before, a border could
  only start at a diagram, so the lesson above ran on over such a game, and a book without
  diagrams had no lessons. A game with several diagrams is one lesson: the diagrams printed among
  its moves stay inside it. It is read from the starting position without looking for a board.
- **Start a border here:** click a title on the page (inside a border or outside all of them) to
  start a lesson there. The app then offers the same for the titles like it in the rest of the
  book. This also works on scanned pages without text, one lesson at a time. **Join with the
  lesson above** makes one lesson of two. All of it can be undone.
- **Books opened before this change** look the same as they did: the borders found, changed and
  drawn stay, and so do their lessons. **Book → Look for lessons again** uses the new rules on each
  page as it is opened. `POST /regions` may answer `boardBox: null`, and has two new fields,
  `gameLead` and `rest`.

- **The game stays the main line when the comments name a move first:** a book often looks at
  other moves, or at the same move, before it prints the game's own move in bold ("6 Qh5 ... 6 Qf3
  ... **6 Qf3 Qf6**", or "8 Bg5 was coming. **8 Nc3**"). The first move named became the main
  line and the rest of the game was read as a side line of it. The bold move is now always the
  main line, the others are side lines, and a sentence that only names the game's next move keeps
  it as text. When the bold is lost, a sentence that opens with a move the game doesn't play no
  longer takes its place. Lessons already made keep their moves until their text is checked again.
- **Hide side lines:** a checkbox in the study options and above the moves in Explore leaves the
  author's side lines out, so the text is the game and the comments on it. The board leaves a side
  line for the main move beside it. The choice is kept in this browser; off by default.
- **Back to the book, at the lesson:** the book opens with the lesson's border in view, and stays
  there when the pages change size right after opening (a scroll bar that appears), which could take
  it back to the top of the page. A lesson taller than the screen shows from its start.

- **A lesson's menu opens where you click:** on a PDF page, clicking or tapping a lesson's border
  opens its menu right there, on any page of the lesson. It used to open at the start of the
  lesson and scroll the book back to it, sometimes pages away. The menu stays on screen near the
  edges, and scrolls and zooms with the page. **Adjust the border** changes the part of the lesson
  the menu was opened on, and after **Add where it goes on** the menu opens at the new part.

- **A border without a board:** when the part of a PDF page inside a border has no diagram (or
  one that can't be read), the app says so and lets the reader go on: read the text from the
  starting position, or set up the board by hand first. Before, this was an error with only **Try
  again**. The text is read once, so it uses one lesson. `POST /extract` with `startFen` accepts
  an image without a diagram and reads all of it as text.

- **Famous games, corrected notes:** eight statements on the five game pages now match the board,
  in the notes, the stories and the page descriptions: the Réti game ends with a bishop and a rook
  and not two bishops, 11.Ba3 in the Evergreen Game doesn't stop Black from castling, and the
  counts of developed pieces (Opera Game) and of material (Immortal Game) are right. The Réti page
  also says that a 1910 newspaper report ends with Black resigning after 10.Bg5+.

- **Reload after a failed page load, on Safari too:** a script file that a newer release
  replaced comes back as the home page, which Safari reports as `'text/html' is not a valid
  JavaScript MIME type`; that message now reloads the page once like the others, instead of
  showing the error page (seen Dec 27 on a tab open since Dec 25). A page that reloaded itself
  and then worked sends one `CLIENT_RELOAD` line (`kind=reload`, logged at INFO, not counted by
  the `CLIENT_ERROR` alert), so a reload that cured the page can be told from one that didn't.

- **Load a PGN:** **Set up a position** takes a PGN as well as a FEN: paste it, choose a `.pgn`
  file or drop one. The board shows the position after the last move, and **Analyse in Explore**
  opens there with all the game's moves, variations, comments and symbols. **Play vs computer**
  starts from that position. A move that can't be played ends its line and the moves before it are
  kept; from a file with several games the first is loaded.
- **The introduction before the first move:** side lines printed between the diagram and the
  first move show there, with their text, in Study and Explore, instead of under the first
  move. Lessons already in the library show it too when their page text was kept.
- **The move before the diagram:** "White, who had just played 12.Qe1" is shown as the last move
  played and marked on the board. It is no longer reported as a move that can't be read.
- **Fewer unreadable pages:** a move whose bold was missed, or a move of the introduction read as
  bold, no longer breaks the game. A comma between moves ("1.e4,d5 2.Nf3") counts as a space. The
  small square some books print beside the diagram gives the side to move.
- **More from Gemini:** it answers with the page's text, the game's moves and the move before the
  diagram as JSON. The app only uses what is printed on the page and plays on the board
  (`GEMINI_STRUCTURED=false` turns it off).
- **Whose move it is, from the book's moves:** after the text is read, the side to move is checked
  against the book's main line, read from both sides ("12...Bf3" is Black's move). When the book
  is clear the side is set from it, whatever was chosen on the board screen. **Check the moves**
  has a **To move** switch that checks every move again, and suggests the other side when the
  moves fit it better.
- **Read the text again:** a button on **Check the moves** has the AI read the page a second time,
  from a larger, higher-contrast image. It works once per lesson, enforced in the database
  (migration `20261226120000_page_reread.sql`), and counts as a page. A new reading that is worse
  is not used, and Undo brings the first one back.
- **Dark theme colours:** the highlighter is a calmer yellow at night, and text on it is dark
  everywhere, so highlighted moves read on the landing page, in lessons, in play and in the move
  review, hovered ones included. Moves that can't be played keep their own red, and the yellow
  and red notices no longer turn the same grey. Also in the dark theme: red buttons get dark text,
  the lesson borders show on a book's white pages, faint text and the board's coordinates are
  stronger, and the last move on the board is softer. The light theme is unchanged.
  `e2e/dark-theme.spec.ts` checks the contrast of every text on the main screens.
- **Hide done lessons:** a **Hide done** checkbox next to Sort in the library leaves finished
  lessons out, and is remembered in the account. Group counts, progress bars, PGN files and share
  links still include them, each group says how many are hidden, and a search still finds them.
- **Mark as done:** a lesson can be marked done (and not done again) under **More** on its card
  in the library. Guess the move scores are kept.
- **Rename in the lesson:** a click on the lesson's name at the top of the lesson edits it. Enter
  or a click elsewhere saves, Escape keeps the old name. Lessons that aren't in the library, like
  the sample and the famous games, have no saved name to change.
- **Lesson menu:** the ⋯ menu closes on a click outside it and on Escape, like the Tools menu.
- **Back button in a lesson:** it goes to the library, and to the book only when the lesson was
  opened from the book's page. "Next lesson in the book" keeps whichever the lesson before it had.
- **Hover board switch:** the small board that shows when you hover a move can be turned off,
  under Preferences in account settings or in the keyboard shortcuts sheet (`?`). On by default,
  saved on the device, and it applies at once. Touch screens have no hover, so the switch is
  hidden there.
- **Bio links open the sample lesson:** the bare short links `/tt`, `/ig`, `/th`, `/x` and `/yt`
  now go to `/sample` (no account needed) instead of the home page, with the same tags, so a
  viewer can try the app straight from a bio or channel link. Links with a post or video are
  unchanged.
- **"Where did you hear about PlayChessBooks?":** an optional question on the sign-up screen,
  saved as `signup_source.heard` for Google and email sign-ups alike, to catch what links can't
  tag. The privacy policy says so. Migration `20261223120000_signup_heard.sql` adds
  `users.by_heard` to `dashboard_stats()`, and the dashboard shows it.
- **README:** a link to the free sample lesson, a screenshot of Study mode and what sets the app
  apart.

- **Sign-up sources:** every new account now saves where its reader came from, not only
  visits on a tagged link: beside the `utm_*` fields and `ref` (Product Hunt adds
  `?ref=producthunt`), `signup_source` keeps the site the browser says sent the visit (`referrer`,
  a short name like `producthunt`, `google`, `reddit`, never the page) and the first page opened
  (`landing`, like `/sample`). Still in memory only, no cookie or storage; Google sign-ups carry it
  through the redirect. The privacy policy says so. Migration
  `20261221120000_signup_sources.sql` updates `dashboard_stats()`: a source falls back to the
  referrer, older accounts show as `not recorded` instead of `direct`, and the dashboard adds
  sources for the last 7 days, by post (`utm_campaign`) and by first page.

- **Error reports:** errors from visitors' crypto wallet extensions (anything naming
  `window.ethereum` or `web3`) and from scripts an extension injects into the page (a stack
  that only points at the page itself at line 1, like Safari's `global code@…/about:1:16`) are
  no longer reported, in the browser and again in `POST /client-errors`, so `CLIENT_ERROR`
  alerts count the app's own errors.

- **Pages whose code fails to load:** when a screen's script file can't be fetched ("Failed to
  fetch dynamically imported module" and the like, or Vite's `vite:preloadError`), the page
  reloads once instead of staying blank (`lib/chunkReload.ts`). A note in sessionStorage keeps
  it to one reload in two minutes; if the code fails again, the error page shows and the error
  is reported as before. A load cancelled because the visitor is leaving the page (Safari's
  `Importing a module script failed.` on navigation) neither reloads nor is reported.

- **Error report noise:** a few more errors that aren't the app's are no longer reported, in
  the browser and in `POST /client-errors`: an extension refusing service worker registration
  with a bare `Rejected`, `Failed to register a ServiceWorker … An unknown error occurred when
  fetching the script` (private windows, strict privacy settings), Microsoft's link scanners'
  `Object Not Found Matching Id:`, and both ResizeObserver loop warnings. The app now registers
  `sw.js` itself (`lib/serviceWorker.ts`, `injectRegister: false`) and catches a refused
  registration, so `registerSW.js` is gone.

- **New versions show on a normal refresh:** the offline helper (`sw.js`) kept answering with its
  saved copy of the app until every tab of the site was closed, so only a hard refresh showed a
  new release. Pages now come from the network first, and the saved copy is used only with no
  connection or no answer within 4 seconds. A new helper also takes over at once
  (`skipWaiting`, lost when the app began registering `sw.js` itself). The library still opens
  offline. `e2e/new-version.spec.ts` checks both.

- **Visit counts:** the Content Security Policy allows Cloudflare Web Analytics
  (`static.cloudflareinsights.com`, `cloudflareinsights.com`), which Cloudflare adds to every
  page but browsers were blocking, so the metrics dashboard sees real visits, pages, referrers
  and page speed. The privacy policy says so; Web Analytics sets no cookies.
- **Metrics dashboard:** a private Cloudflare Worker (`dashboard/`) shows accounts, the
  sign-up → free week → paying funnel, revenue from Paddle, visitors from Cloudflare, uptime
  from its own checks, and errors and AI usage from Google Cloud and the database, behind
  Cloudflare Access. Migration `20261219120000_dashboard_stats.sql` adds the read-only
  `dashboard_stats()` it reads, callable by the service role only.
- **Play vs computer:** a **Reset board** button goes back to the starting position of a game
  (same side and strength; during or after a game it starts a new one there), and **Edit
  position** opens Set up position on the position the board shows. Each computer strength
  shows a rough Elo estimate, e.g. "Club (1400)".
- **Header and library:** signed in, the Library (highlighted) and a **Tools** menu (Play vs
  Stockfish, Analyze, Set up position, Upload a book page, Open a PDF book) sit next to the
  logo; the account is a circle with its initials, and About moved to the footer. The library
  has the landing page's footer, and Open a PDF book comes first.
- **Free lessons:** "Turn into a lesson", "Read the text too", "Looks right, read the text" and
  "Next lesson in the book" show the free lessons left to a free account, then a lock that
  opens the free week offer.
- **Lesson page:** the AI coach switch is gone; the Coach button and the coach's tips are
  always there when the server has the coach. A shorter header and tighter margins make the
  page fit the window with no scrolling, the board sized to the height left.
- **Coach alerts:** a coach call from an account with no free week or subscription no longer
  logs `DAILY_LIMIT_REACHED`, which set off the daily-limit alert though nobody had hit the
  limit. `take_coach_call` (migration `20261217120000_coach_refusal_reasons.sql`) now answers
  -1 for the limit, -2 for no access and -3 for no signed-in account; the backend logs
  `COACH_NO_ACCESS` or `COACH_SIGNED_OUT` for the last two and answers `403 NO_ACCESS` or
  `401 AUTH_REQUIRED` instead of `429 COACH_LIMIT`.
- **Terms and privacy:** the terms set a minimum age of 16 and rule out uploading a whole
  scanned printed book (Germany's private-copy limit, §53(4) UrhG). The privacy policy says the
  service is for people aged 16 and over. The photo and PDF upload screens say to use only
  books you own or may use, and link to the terms.
- **CI:** every third-party GitHub Action is pinned to a commit SHA (audit S9), including the
  Google Cloud auth step in `deploy-backend.yml`. Dependabot keeps the SHAs current.
- **Board reading:** the chessimg2pos board model (MIT) replaces ChessQ, whose license allowed
  non-commercial use only. Same result on the 33 real diagrams we test with, steadier on blurry,
  low-resolution and photographed diagrams (docs/benchmarks/board-reading.md). It downloads
  from GitHub with a pinned SHA-256 (`python -m scripts.fetch_models`); `BOARD_READER` and the
  `CHESSQ_SHA256` deploy variable are gone, and `FETCH_CHESSQ` is now `FETCH_BOARD_MODEL`.
- **AI coach** (docs/ai-coach.md): `GET`/`POST /api/v1/coach` explain a move, answer a
  question, explain a missed guess, give a hint, summarize a lesson, suggest a plan or review
  a game with Gemini, from positions and Stockfish lines the app sends. Every move in an
  answer is checked with python-chess; a broken rule is asked again once, then the sentence
  is dropped. Off until `COACH_ENABLED=true`; daily limits per account and for the app in the
  database (`take_coach_call`, migration `20261214120000_coach_limits.sql`), 6 a minute per
  account.
- **Error reports:** the browser no longer reports Googlebot's refusal to register the service
  worker (`wrsParams` in the stack), which set off the browser-errors alert several times a day.
- **Any number of books in the library:** the limit of 10 now counts only the PDF files saved in
  the account. Uploading another book deletes the file uploaded longest ago instead of failing;
  its book and lessons stay in the library, and choosing the PDF again opens it. The upload page,
  landing, pricing, About, privacy and terms say so. Migration `20261226150000_more_books.sql`
  raises the safety limit on books per account from 500 to 10,000.

## 1.0.0 (2026-12-14)

First release (milestones M0 to M12 of the [PRD](docs/PRD.md)).

- **Study mode:** the author's lines as a move tree, text revealed as you reach it, fork cards at variations, breadcrumbs, key moments, guess the move, auto-play, NAG badges on the board.
- **The author's ideas on the board:** threats, plans, prevented moves, targets, good and bad moves from the comments, drawn only when the position proves them.
- **Explore** your own moves off the book, and **Play vs computer** (Stockfish in the browser) from any position, as either side, with an optional evaluation bar and best-move arrows.
- **Import:** photo of a book page → board recognition (ChessQ), text reading (local OCR model, Gemini fallback), deterministic notation parser with clear errors, and "Open the board in Explore" when only the board was read.
- **Board editor** (`/board`): set up a position by hand, from a FEN or from a board photo, with legality checks, then analyse it or play it. The same editor reviews the board of every imported page before the text is read.
- **Landing page** at `/` with animated demos of a book page coming alive, guess the move, play vs computer and the board editor. The library moved to `/library`, and the installed app opens there.
- **Library** in the browser: groups, rename, move, delete, Copy PGN, backup export and import.
- **PWA:** installable, mobile friendly.
- **Hosted deployment:** frontend on Cloudflare Pages (`VITE_API_BASE`, generated `_headers`), backend on Google Cloud Run (ChessQ model baked into a private image, CORS for the Pages address), text read by the LlamaParse API (`TEXT_READER=llamaparse`). Step by step in [docs/deploy.md](docs/deploy.md).
- **PDF books** (`/book/:id`): open a whole PDF in the browser, lessons on each page get a border (diagram + the text under it, across columns and pages), then **Turn into a lesson** (review the board, then Study) or **Just load the position** (review, then Explore). Text comes from the PDF's own text layer when it has one, so OCR is skipped. Borders can be adjusted, removed or drawn by hand; books live in the library as groups.
- **Accounts (Supabase):** sign up and sign in to use the app (the landing and about pages stay open). Each user's lessons, groups, PDF books, bookmarks, reading positions and the PDFs they keep are saved in their account, guarded by Row Level Security; the backend accepts page reads only with a signed-in user's token, and rate limits count per account. A library saved in the browser before accounts can be moved into the account in one click. See [docs/accounts.md](docs/accounts.md).
- **Self-hosting:** production Docker Compose with Caddy (HTTPS), the backend and the OCR model.
- **Audit fixes:** the PDF screen says which pages are sent to the server; the app asks the browser to keep the library, and tells iPhone Safari users how to keep it; reading a page survives a short network drop; iPhone HEIC photos are read on the server; checking the board no longer uses up the lesson limit (`BOARD_RATE_LIMIT_PER_IP`); the production OCR model is kept across restarts and the backend waits for it; darker small text in the light theme (WCAG AA); screens load on demand and Stockfish is cached only once a lesson uses it.
- **More audit fixes:** share a lesson as a link (moves and variations, never the book's text); the library has search and "Continue where you left off", and each lesson opens where it was left; the board check reads the W/B marker from the letter's shape instead of waiting for the OCR model; Gemini is capped per client too (`GEMINI_DAILY_CAP_PER_IP`); reading metrics at `/api/v1/metrics` (`METRICS_TOKEN`) and one JSON log line per read; Content-Security-Policy and HSTS headers; link previews (`SITE_URL`); the OCR model can be left out for a Gemini-only public instance (`COMPOSE_PROFILES`); `bench_pages` reports the whole reading per page; iPhone (WebKit) end-to-end tests; a release checklist for v1.0.0.
- **Library, editor and analysis upgrades (M12):** the signed-in header links Analysis (`/analysis`, Explore from the starting position), Play (`/play`, a full game against Stockfish), Set up a position and Library, and the landing page shows none of them; the library sorts groups and lessons by name or date, collapses groups (one by one or all), and has icon buttons for rename, delete and open book; New group sits by the search and can be cancelled, and the import page can make a new group; password managers fill and save logins; board images can be taken with the camera and are cropped before they are read; tray pieces can be dragged onto the board, and a new piece replaces the one on the square; Explore keeps every line you try in the move tree (saved with the lesson), with Copy PGN and the game result after the moves; Play's end card opens the game in Explore; the computer levels are graded (skill level plus depth limit, measured with `scripts/engine-strength.mjs`).
- **Reading pages:** LlamaParse reads the text, Gemini (`gemini-3.1-flash-lite`) cross-checks its moves and takes over when it fails; diagrams inside a frame, "If instead", skipped replies, `K e2`, `×` for takes, spaced pieces and bold side lines are read; book PDFs are kept in the account by default.
- **Lessons over several photos, pages and columns:** upload up to 6 photos for one lesson and reorder them, add a photo where a lesson goes on, each part is read on its own and lit up on hover; PDF lessons follow columns and pages; right-click menu in PDFs.
- **Study and guess the move:** guess the move is on by default, a guess in a side line opens it, a move the book never mentions is refused; guess score and hints, end-of-lesson card with play out from the start and next lesson, intro arrows, restart and whose-move controls, auto-play replies, game results, hover a move to see the board after it, softer move sounds and keyboard shortcuts, a first-run tour.
- **Library and books:** progress per lesson, a book home page, bookmarks and page counter for PDFs, offline library, public `/sample` lesson.
- **Mobile:** compact Study layout, Play setup card and read-only move browsing, variations on their own lines, menus kept on screen.
- **Accounts:** styled account emails, magic-link sign-in, `/auth/confirm` and `/reset-password` pages; the app is served on playchessbooks.site.
- **Operations:** backend deploys to Cloud Run from GitHub Actions (Workload Identity, no keys), alerts and client error logging, security audit fixes S1 to S14 (docs/security.md), CLA workflow, Dependabot, architecture overview in docs/architecture.md.
