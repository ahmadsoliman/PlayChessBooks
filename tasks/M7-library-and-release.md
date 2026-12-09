# M7: Import flow, library, PWA and release

**Goal:** the full product loop (upload → lesson → library) and a deployable v1.

**Done when:** a new user can install the PWA on a phone, import the sample page, study it, play it against the computer, find it later in a group, copy its PGN, and the hosted instance runs with the Gemini key and rate limits.

## Research notes
- Storage: Dexie 4 over IndexedDB. Stores `lessons` (`id, groupId, createdAt, title`), `groups` (`id, order`), `settings`. Version the DB with Dexie `version(n).stores(...)` + upgrade functions tied to `schemaVersion`.
- PWA: `vite-plugin-pwa` 2.0 with `registerType: 'autoUpdate'`, manifest, icons (192/512 + maskable), `workbox.globPatterns` incl. `wasm` and the engine JS (raise `maximumFileSizeToCacheInBytes` for the 1.7 MB engine). No offline requirement; caching is for speed.
- If later switching to the multi-threaded engine, the server must send COOP/COEP headers; check that chessground assets and fonts are same-origin so `require-corp` doesn't break them.

## Tasks

### Import flow
- [x] **M7-01** Upload screen: drag & drop, file picker, camera capture on mobile (`<input accept="image/*" capture="environment">`), tip text "one diagram per image", group picker, style (preselected).
- [x] **M7-02** Client-side downscale to ≤ 2500 px long side before upload (saves bandwidth; keeps OCR quality). HEIC: rely on backend `pillow-heif`.
- [x] **M7-03** Progress view bound to job steps (Reading board → Reading text → Building move tree); cancel button.
- [x] **M7-04** Error view with the reason and detail; "Open the board in Explore" when a partial result exists; retry.
- [x] **M7-05** On success: save lesson to Dexie, open Study.

### Library
- [x] **M7-06** Library home: groups (one level) and ungrouped lessons; cards with a mini board (chessground `viewOnly`), title, side to move, date.
- [x] **M7-07** Group CRUD; move lessons (drag on desktop, "Move to" menu on mobile); rename/delete lessons with confirm.
- [x] **M7-08** Copy PGN button (lesson menu) using the shared `lesson_to_pgn` logic ported to TS (or chess.js PGN writer from the tree). Test round-trip with the fixture.
- [x] **M7-09** Export all / Import (JSON backup), with a warning that clearing browser data deletes lessons.

### PWA and polish
- [x] **M7-10** `vite-plugin-pwa` setup, manifest (name "PlayChessBooks"), icons, theme color, install prompt on supported browsers.
- [ ] **M7-11** Mobile polish pass on real devices (iOS Safari, Android Chrome): bottom sheet, swipe navigation, tap targets ≥ 44 px.
- [x] **M7-12** About page: license (GPL-3.0), source link, third-party notices incl. Stockfish and ChessQ (non-commercial), privacy note (images deleted after analysis; Gemini fallback sends image to Google).

### Deploy
- [x] **M7-13** Production compose: nginx serving the built frontend + reverse proxy to backend; tmpfs for `TMP_DIR`; `ocr` service; env file template `.env.example` (no secrets committed).
- [x] **M7-14** Hosted-instance config: `GEMINI_API_KEY` (paid tier), rate limits, daily Gemini cap, HTTPS (Caddy or nginx + certbot).
- [x] **M7-15** Self-hosting guide in README (hardware: 4 vCPU / 8 GB; steps; how to disable Gemini; ChessQ license notice).
- [x] **M7-16** Playwright end-to-end: upload synthetic page → lesson → study → play → library → copy PGN.
- [ ] **M7-17** Tag `v1.0.0`, changelog.

## Status notes
- Routes: `/` library, `/import`, `/about`, `/lesson/:id` (`sample` = the fixture, `unsaved` = "Open the board in Explore").
- Deploy uses Caddy instead of nginx: one container serves the app, proxies `/api` and handles HTTPS (`deploy/Caddyfile`, `deploy/web.Dockerfile`, `docker-compose.prod.yml`).
- M7-11 (pass on real iOS/Android devices) and M7-17 (tag `v1.0.0` after the stacked PRs are merged) are left for the maintainer. Long-press arrows on phones are not supported by chessground.
