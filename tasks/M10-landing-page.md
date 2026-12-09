# M10: Landing page

**Goal:** a landing page at `/` that explains the app with short animations and gets visitors to try it (PRD §23).

**Done when:** `/` shows the hero animation and the feature demos, every call to action opens a working part of the app, the library lives at `/library`, reduced motion shows still frames, and the page works on a phone.

## Tasks

### Routing
- [x] **M10-01** `/` → landing, `/library` → library. Logo links to `/`, "Library" links to `/library`, PWA `start_url` is `/library`. Router tests.

### Page
- [x] **M10-02** Theme: Literata through Fontsource (self-hosted), ink / paper / highlighter / pencil colours, scoped to the landing page.
- [x] **M10-03** `ScriptedBoard`: a view-only chessground board that plays a list of frames (position, last move, arrows, caption), only while on screen, loops, and shows the last frame under `prefers-reduced-motion`.
- [x] **M10-04** Hero: book page (printed diagram + notation from the sample lesson) that comes alive: colour fades in, moves highlighted in the text as they are played, the author's idea arrow drawn. Pause button.
- [x] **M10-05** How it works (three steps) and feature sections: Study (guess the move, hidden text), Play vs computer (eval bar + engine arrows), Set up a position (pieces placed one by one), Private and open source.
- [x] **M10-06** Calls to action: Try the sample lesson, Import a book page, Play the sample position, Set up a position, View the source; Open your library when lessons are saved.

### Tests and docs
- [x] **M10-07** e2e: landing page loads, each call to action opens the right page, reduced motion shows the final frame, library reachable at `/library`, phone layout has no horizontal scroll.
- [x] **M10-08** README and CHANGELOG.
