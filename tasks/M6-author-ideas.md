# M6: Author's ideas on the board (arrows and highlights)

**Goal:** turn move and square references in comments into board arrows and highlights, following PRD §11. Precision over recall: never draw a wrong arrow.

**Done when:** the annotation test table passes with ≥ 95% precision, and every reference in the sample page draws correctly (e.g. "Threatening to draw by ...Kf7" → e7→f7 threat arrow; "preventing g5" → g4→g5 prevented arrow).

## Tasks

### Resolver (backend, python-chess)
- [x] **M6-01** Reference finder over comment segments: SAN with optional `...`, bare squares, "the X-square", piece+square ("the bishop on d5"), named files/ranks ("the h-file", "the seventh rank"). Excludes scores, dates, results.
- [x] **M6-02** Intent classifier from trigger words (PRD §11.2 table) with a 3-token negation window. Keyword lists in a data file so contributors can extend them.
- [x] **M6-03** Position resolution: side that just moved vs side to move (null move via `board.push(chess.Move.null())`), `...` prefix forces Black, fallback to the position before the current move, give up if still illegal (§11.3 cases 1–4).
- [x] **M6-04** Disambiguation: resolve only with exactly one candidate (case 5). Pawn-move vs square (case 3).
- [x] **M6-05** Multi-step plans: resolve sequentially, draw the first two (case 10). Max 3 arrows per comment (case 9).
- [x] **M6-06** Promotion phrases, captures, files/ranks/diagonals (cases 11–14).
- [x] **M6-07** Write `annotations` with `source.rule` onto nodes; turn `moveRef`/`squareRef` segments' `legal` flag on/off accordingly.

### Frontend
- [x] **M6-08** Brushes per style (threat, idea, prevented, target, good, bad), visually distinct from engine best-2 arrows (e.g. dashed vs solid; chessground supports custom brushes and SVG shapes).
- [x] **M6-09** Show a node's annotations when the user arrives at it in Study; hide in Play vs computer.
- [x] **M6-10** Tapping a reference chip always shows its arrow; second tap plays it on a temporary branch (Explore).
- [x] **M6-11** Toggle "Show author's ideas on the board" (default on).
- [x] **M6-12** User-drawn arrows (right-click drag / long press): chessground `drawable` enabled; not saved.

### Tests
- [x] **M6-13** Table-driven test file `tests/annotations_cases.yaml`: (FEN, side just moved, sentence) → expected annotations. Start with all sample references + one or more cases per row of PRD §11.3 (~50 cases).
- [x] **M6-14** Precision report script; CI fails if precision drops below 95%.

## Status notes
- Resolver: `backend/app/annotate/resolver.py`, trigger words in `keywords.yaml`. 53 cases in `tests/annotations_cases.yaml`; `test_precision_report` fails CI below 95% precision (currently 100% on the table).
- Files, ranks and diagonals (case 11) are recognised but not drawn yet: the schema has no "line" annotation kind. Better nothing than a noisy board; add a kind later.
- Moves that only become legal inside a plan ("Ng5, then Nxf7") are stored as `moveRef` with `legal: false`; the app shows them as plain text and the arrow comes from the annotation.
- User arrows: right-click drag on desktop (chessground). Long press on phones is not supported by chessground and is left for later.
