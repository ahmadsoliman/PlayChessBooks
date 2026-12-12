# M12: Library, editor and analysis upgrades

**Goal:** the user's list of 2026-12-12 (PRD §25): a tidier library, the app's tools in the header, saved passwords, new groups and camera photos while importing, drag and drop in the board editor, every Explore variation kept with Copy PGN, a free analysis board, full games against Stockfish, and computer levels that really differ.

**Done when:** every task below is checked, the unit and e2e suites pass, and screenshots of the library, header, board editor and Explore are in the PR.

**Rule:** reuse before adding. Each task names the code it builds on.

## Tasks

### Navigation (§25.1)
- [x] **M12-01** `TopBar`: signed-in links Analysis, Play, Set up a position, Library (in that order) before About / Sign out; signed out shows only About and Sign in; a Menu button folds the tool links on phones. Landing page (`LandingScreen`) passes a variant with no app links and its body drops the `/library` and `/board` links. Reuses `Link`, `NAV_LINK`, `AccountLink`.
- [x] **M12-02** Routes `/analysis` and `/play` (`?fen=` optional): a board-only lesson (`boardOnlyLesson`) opened in Explore or Play vs computer; not public. Reuses `LessonRoute`, `memoryLesson`/`setUnsaved`.

### Library (§25.2)
- [x] **M12-03** Top buttons: only Import a page and Open a PDF book, equal width.
- [x] **M12-04** Search row with New group on the right (Create / Cancel, Esc cancels); Continue button under it, right-aligned. Reuses `NewGroup`, `lastLessonId`.
- [x] **M12-05** `lib/librarySort.ts`: `sortGroups`, `sortLessons` (newest, oldest, name A–Z, Z–A; ties by date), unit tested. Sort menu, kept in settings `library:sort`.
- [x] **M12-06** Collapsible groups with a chevron, Collapse all / Expand all, kept in settings `library:collapsed`; search expands everything.
- [x] **M12-07** Icon buttons: group Open book / Rename / Delete right-aligned on the heading; lesson Rename / Delete right-aligned on the title row; "More" keeps Move to and Copy PGN.

### Accounts, import and board photos (§25.3)
- [x] **M12-08** `AuthScreen`: `name`, `id`, `autocomplete="username"` / `current-password` / `new-password`, form `method="post"`, so password managers offer and save logins. e2e checks the attributes.
- [x] **M12-09** `GroupPicker` (shared with the library's `NewGroup` form): the import screen's Group menu gets "New group…", which names, creates and selects a group, and can be cancelled.
- [x] **M12-10** `BoardImageDrop`: Take a photo button (`capture="environment"`), then the crop frame for every picked image, then Read the board on the cropped part. Reuses `PhotoCropper`, `cropImage`, `readBoard`.

### Board editor (§25.4)
- [x] **M12-11** Drag a tray piece onto the board with chessground's `dragNewPiece` (force, so it replaces a piece); a tap still picks the piece for tap-to-place.
- [x] **M12-12** Tap-to-place replaces a different piece on the square (chessground's drop mode only drops on empty squares).

### Explore and Play (§25.4)
- [x] **M12-13** `lib/exploreTree.ts`: user moves as `{id, parentId, uci}`; `graftMoves(root, moves)` returns a copy of the book tree with your moves added after the book's children; `addMove`, `deleteFrom`; unit tests (book ids stay, a repeated move reuses its node, deleting removes the subtree).
- [x] **M12-14** `lessonStore`: in Explore (and Play), `tree` is the merged tree; moves off the book add your nodes instead of a temporary line; Study switches back to the book tree and steps to the nearest book move. `isUserNode`. Store tests.
- [x] **M12-15** Keep your moves: load from settings `explore:<lessonId>` when a saved lesson opens, save on change (debounced); not for unsaved lessons.
- [x] **M12-16** `ExplorePanel`: one move tree with book and your moves (yours in violet), "Your line" box for the current line with Delete this line / Back to book, Clear my moves, **Copy PGN** (`lessonToPgn` on the merged tree). Game result banner at the end of the panel in Explore.
- [x] **M12-17** Play: end card **Analyse in Explore** adds the game's moves as your line and opens Explore on the last move. Reuses `playStore`, `PlayPanel`.
- [x] **M12-18** Computer levels: skill level plus a depth limit (PRD §25.4 table); `Level.go` replaces `movetimeMs`; `frontend/scripts/engine-strength.mjs` measures them; unit test that the levels get stronger in order.

### Tests and docs
- [x] **M12-19** e2e: library sort and collapse, header links (none on the landing page), board editor drag from tray, Explore keeps two variations and copies a PGN with both, /analysis and /play open.
- [x] **M12-20** PRD §9, §12, §14, §22 and §25 (done with this file), README feature list, CHANGELOG.

## Status notes
- 2026-12-12: all tasks done on branch `claude/project-thread-1qjojp` (one PR, one commit per area). e2e: `e2e/m12.spec.ts` (desktop and mobile).
- Your Explore moves are nodes with ids `u:<n>`; `indexTree` never puts them on the main line, and `anchorIndex` counts them as the book move they left from, so Study's text reveal is not affected.
- Board images: on a phone the editor's sticky action bar can cover the tray under the board, so the drag test uses the tray above it.
