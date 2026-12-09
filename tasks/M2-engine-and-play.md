# M2: Engine and Play vs computer

**Goal:** in-browser Stockfish for analysis in every mode, and the Play vs computer training ground.

**Done when:** the sample position can be played as either side until the game ends, and with the engine on, the eval bar and best-2 arrows update on every move, on desktop and mobile.

## Research notes
- **Engine:** npm `stockfish` 19.0.1 (nmrugg/stockfish.js, Stockfish 19, GPL-3.0). Flavors:
  - `stockfish-19-lite-single.js/.wasm` ≈ 1.7 MB, no special headers. **Default.** Its author recommends it for most apps; still far stronger than any human.
  - `stockfish-19-lite.js` multi-threaded ≈ 1.6 MB, needs cross-origin isolation (`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`).
  - Full engines ≈ 94 MB: too big for a PWA; offer as an opt-in "strong analysis" setting later at most.
- Load as a Web Worker: `new Worker('/engine/stockfish-19-lite-single.js')`, talk UCI via `postMessage`. Copy the files from `node_modules/stockfish/` into `public/engine/` at build time; serve `.wasm` with `application/wasm`.
- Two engine instances: **analysis** (full strength, MultiPV 2) and **opponent** (limited strength). Run them in separate workers so the opponent never blocks analysis. On low-memory mobiles, share one worker and serialize. *Both workers are created lazily: the analysis one when the engine is first turned on, the opponent one when a game starts.*
- Strength limiting: `setoption name UCI_LimitStrength value true` + `UCI_Elo` (Stockfish's supported range is roughly 1320–3190), or `Skill Level` 0–20 for weaker settings. Verify the actual range in Stockfish 19's `uci` output at startup and clamp the slider to it.
- Do not use `@lichess-org/stockfish-web` (AGPL-3.0).

## Tasks

### Engine service
- [x] **M2-01** Copy engine files into `public/engine/` via a Vite plugin/script; include Stockfish `Copying.txt` and a source link (GPL compliance). Lazy-load on first use.
- [x] **M2-02** `EngineWorker` TS class: UCI handshake (`uci`/`uciok`, `isready`/`readyok`), `setOption`, `analyse(fen, {multiPv, depth|movetime})` as an async iterator of `info` lines, `bestMove(fen, {movetime})`, `stop`, `terminate`. Parse `info depth … multipv … score cp|mate … pv …`.
- [x] **M2-03** Handle position changes mid-search: send `stop`, wait for `bestmove`, then start the new search (avoid stale info lines being shown for the new position, tag searches with an id).
- [x] **M2-04** Normalize scores to White's point of view for the eval bar; convert mate scores (`#5`, `#-3`).

### Analysis UI (all modes)
- [x] **M2-05** Engine toggle (E key), off by default.
- [x] **M2-06** **Eval bar** beside the board (flips with orientation), smooth animation, sigmoid mapping of centipawns to bar height, mate shown as full bar with `#N`.
- [x] **M2-07** **Best-2 arrows** via chessground auto shapes: best move thick, second thinner and lighter; distinct brush from the author-idea arrows (M6). Show both whenever the engine has 2 legal lines.
- [x] **M2-08** Engine lines panel: depth, eval, top 2 lines in SAN (convert PV with chess.js).

### Play vs computer
- [x] **M2-09** Setup sheet: side (White/Black, independent of side to move), strength slider (default full), start position (diagram by default, or current position via **Play from here**).
- [x] **M2-10** Game loop: user move → legality via chess.js → opponent `bestMove` with ~0.5 s minimum delay → apply. Computer moves first if its side is to move.
- [x] **M2-11** Board oriented to the user's side by default; flip works anytime.
- [x] **M2-12** Take back (undo user move + reply).
- [x] **M2-13** Move list with a book icon while the game still follows the lesson's tree.
- [x] **M2-14** Game end detection with chess.js: checkmate, stalemate, threefold, 50-move, insufficient material. Resign / stop button.
- [x] **M2-15** End card: result, final eval, Copy game PGN (with `[SetUp "1"]`, `[FEN ...]`), Play again, Switch sides, Back to lesson.
- [x] **M2-16** Author-idea arrows (M6) are hidden during games.

### Quality
- [x] **M2-17** Unit tests for UCI parsing and score normalization (recorded engine output fixtures). Playwright: play the sample as White vs a weak setting for 10 moves without errors; toggle engine and check eval bar renders.
- [ ] **M2-18** Measure engine start time and memory on a mid-range Android phone; target start < 2 s. *Needs a real device; not done yet.*
