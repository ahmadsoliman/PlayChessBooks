# M9: Board editor and position review

**Goal:** one board editor component (PRD §22) used on its own page (`/board`) and as the position review step of the import flow.

**Done when:** a user can set up a position by hand, from a FEN, or from a board photo, sees what makes it illegal, and opens a legal position in Explore or Play vs computer; and every import shows the board for review before the text is read, with the confirmed position used for the move tree.

## Research notes
- chessground supports editing: `movable: { free: true, color: 'both' }`, `draggable.deleteOnDropOff: true` to remove pieces, `api.setPieces(map)` to place/remove, `dropmode` for tap-to-place, `events.select` for the eraser, `autoCastle: false` so moving a king never moves a rook.
- chess.js `validateFen` checks the FEN syntax and kings; the rest of PRD §22.2 (pawn ranks, piece counts, side not to move in check, checker count, castling consistency) is our own code in `lib/boardEdit.ts`.
- The backend already has `validate_placement`, `castling_rights` and `full_fen` from M3; the review endpoint reuses the M3 pipeline without the text step.

## Tasks

### Editor component (frontend)
- [x] **M9-01** `lib/boardEdit.ts`: parse/build FEN from placement + side + castling, `problems(fen)` returning plain-word messages (PRD §22.2), `castlingAllowed(placement)`, piece map helpers. Unit tests for every rule.
- [x] **M9-02** `EditorBoard`: chessground in free mode, drag to move, drag off to delete, tap-to-place with the selected palette piece, eraser, ringed low-confidence squares.
- [x] **M9-03** `BoardEditor`: palette (12 pieces + eraser + move tool), Clear, Starting position, Flip, FEN field (two-way), side to move, castling checkboxes (disabled when not possible), problem list, and an `actions` slot so each screen adds its own buttons.
- [x] **M9-04** Board photo upload inside the editor (`POST /api/v1/board`), with progress and errors.

### Own page
- [x] **M9-05** `/board` route (`?fen=` loads a position, kept in the URL), "Set up a position" link in the library and lesson menu ("Edit this position").
- [x] **M9-06** "Open in Explore" and "Play vs computer" → board-only lesson (unsaved, can be saved from the lesson menu); `?mode=play` opens the play setup.

### Review in the import flow
- [x] **M9-07** Backend `POST /api/v1/board`: image → `{fen, placement, lowConfidence, flipped}`, side from the marker when it can be read, rate limited, image in memory only.
- [x] **M9-08** Backend `POST /api/v1/extract` accepts `startFen`: validated (legal, PRD §22.2 checks), skips board reading and side detection.
- [x] **M9-09** Import screen: read board → review step (photo next to the editor, unsure squares listed) → "Looks right, read the text" → extract with `startFen`; also offer Explore / Play from the review step.

### Tests and docs
- [x] **M9-10** Backend tests for `/board` and `startFen` (valid, illegal, wrong side in check).
- [x] **M9-11** e2e: editor page (clear, place kings, illegal message, FEN round trip, castling, open in Play and Explore); import flow with the review step (fix a square, confirm, lesson opens).
- [x] **M9-12** PRD §5.1, §5.4 and §22 (done with this file), README feature list.

## Status notes
- Editor: `frontend/src/components/editor/` (BoardEditor, EditorBoard, BoardPhotoButton, BoardScreen), rules in `frontend/src/lib/boardEdit.ts`; backend checks in `fen_problems` (`backend/app/pipeline/board.py`) say the same things in the same words.
- The board photo is sent twice in the import flow (once to `/board`, once to `/extract`), so the server never has to keep it between the two steps.
- Dragging new pieces from the palette was dropped: tap-to-place works the same on phones and desktop and was more reliable.
