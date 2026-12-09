# M1: Lesson screen (Explore + Study)

**Goal:** the full learning experience on the sample fixture, with no backend needed.

**Done when:** the sample lesson is fully navigable in Study and Explore on desktop and mobile, including every variation, back-to-split, hidden-until-reached text and Guess the move.

## Research notes
- **Board:** `@lichess-org/chessground` 10.x (GPL-3.0). It has no React wrapper, so write a thin one: create with `Chessground(el, config)` in `useEffect`, call `api.set(...)` on prop changes, `api.destroy()` on unmount. Import its CSS (`chessground.base.css`, `chessground.brown.css`, `chessground.cburnett.css`) or ship our own theme. Arrows and square highlights use `api.setAutoShapes([{orig, dest, brush}])`; custom brushes go in `drawable.brushes`. Legal-move dests come from chess.js (`moves({verbose:true})` → `Map<from, to[]>`).
- **Rules:** chess.js 1.4 for legal moves, SAN, FEN and PGN in the browser.
- **State:** zustand store with: lesson, current node id, mode, orientation, engine on/off, revealed node ids, temporary "your line" branch.

## Tasks

### Core
- [x] **M1-01** `Board` component wrapping chessground: props `fen`, `orientation`, `lastMove`, `movable` (dests, color), `shapes`, `onMove`. Handles resize. Promotion picker dialog.
- [x] **M1-02** Tree utilities (pure TS, fully unit-tested): index nodes by id, path to node, parent, main child, siblings, `lastSplit(node)` (nearest ancestor with >1 child, or the variation start), `nextAlternative`, depth of a node, book-order flattening for the panel.
- [x] **M1-03** Lesson store (zustand) + URL state (`/lesson/:id?node=...`) so a refresh keeps the position.
- [x] **M1-04** Layout: desktop two-column (board | panel), tablet stacked, mobile bottom sheet with peek/half/full heights. Board size = min(width, available height). Test at 360, 768, 1280, 1920 px. *Done as a stacked layout with a "More text / Bigger board" toggle on phones; a draggable bottom sheet can come with the M7 mobile polish.*
- [x] **M1-05** Navigation controls + keyboard: ← → prev/next, ↑ back to split, ↓ enter next variation, Home/End, F flip. Mobile: buttons under the board, swipe on the board. *Swipe is on the button bar, because swiping the board would fight with dragging pieces.*
- [x] **M1-06** Mode tabs: Study, Play vs computer (disabled until M2), Explore.

### Study mode
- [x] **M1-07** Explainer panel renders intro + main-line blocks + commentary in book order. Moves are chips; clicking jumps the board. Current chip highlighted; panel auto-scrolls so it sits in the top third.
- [x] **M1-08** **Hidden until reached**: text and chips after the current position are hidden. At the start the intro is behind a "Read the author's intro" button. Panel menu has "Reveal all". Revealed set persists per lesson in the store.
- [x] **M1-09** NAG badges on chips (colors per PRD §8) and a short NAG marker on the destination square after a move (chessground custom SVG shape or overlay).
- [x] **M1-10** **Fork card** at positions with variations: "Main: 2 Kg5? · Alternative: 2 Kg6!". → follows main, ↓/tap enters alternative.
- [x] **M1-11** **Breadcrumb** inside variations (`Main › 2 Kg6! › 2...Bf7+`), clickable. **Back to split** button. End-of-variation card: "Back to main line" / "Next alternative".
- [x] **M1-12** Depth colors for variations in panel and move tree (accessible contrast, not the only signal).
- [x] **M1-13** **Guess the move** toggle: user picks a side; before each main-line move of that side the board waits for a user move; then shows the book move, its comment, and "You matched the book" / "The book played X". No score stored.
- [x] **M1-14** **Auto-play** at selectable speed, pauses on comments.
- [x] **M1-15** **Key moments** strip: jump targets for `!!`, `!`, `?`, `??` nodes.
- [x] **M1-16** Move-reference chips in comments (`moveRef`/`squareRef` segments) render as clickable text; real arrows come in M6. For now they just highlight.

### Explore mode
- [x] **M1-17** Free moves from any position. Off-book moves create a temporary "your line" branch (different color), not saved. "Back to book" button.
- [x] **M1-18** Compact book-style move tree view (inline, clickable), used in Explore. *Not shown under the Study panel, because it would reveal text the reader hasn't reached.*

### Quality
- [x] **M1-19** Accessibility: all controls keyboard reachable, aria-live announcement of the current move ("Black king to e7"), focus styles.
- [x] **M1-20** Tests: unit tests for tree utils and hidden-text logic; Playwright: open fixture → step to 2 Kg5? → enter 2 Kg6! → Bf7+ sub-line → back to split twice → main line end.

## Acceptance checklist on the sample
- Start shows only the diagram and "Read the author's intro".
- After 1...Ke7 the threat comment appears; after 2 Kg5? the fork card offers 2 Kg6!.
- Inside 2 Kg6!, both nested alternatives (2...Bf7+ and 2...Bf3) are reachable.
- At move 5 the panel offers 5 h6+ and 5 f6+ as two separate alternatives.
- 5...Bd1? shows the red/orange badge and the 5...Be4! alternative.
