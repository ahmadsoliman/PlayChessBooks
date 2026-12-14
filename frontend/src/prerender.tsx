// SPDX-License-Identifier: GPL-3.0-or-later
// Build-time entry (vite.prerender.config.ts, scripts/prerender.mjs): renders each public
// content page to HTML, so search engines and link previews see real text and the page shows
// before the app's code loads. The app replaces it once it starts (ContentShell).
import { renderToString } from 'react-dom/server'
import { ContentPage } from './components/content/ContentRoutes'
import { BOOKS } from './content/books'
import { gameFens, START_FEN as START } from './content/gameLesson'
import { GAMES, gameBySlug } from './content/games'
import { allContentMeta, type PageMeta } from './content/meta'
import { OPENINGS } from './content/openings'
import { parseRoute } from './lib/router'

export interface Prerendered extends PageMeta {
  html: string
}

export function prerender(): Prerendered[] {
  return allContentMeta().map((meta) => ({
    ...meta,
    html: renderToString(<ContentPage route={parseRoute(meta.path)} />),
  }))
}

/** What each link-preview picture shows (scripts/share-images.mjs). */
export interface ShareCard {
  file: string
  kicker: string
  title: string
  subtitle: string
  fen?: string
  coverTitle?: string
  coverAuthor?: string
}

export function shareCards(): ShareCard[] {
  return [
    ...GAMES.map((g) => ({
      file: `game-${g.slug}.png`,
      kicker: `Famous game · ${g.year}`,
      title: g.name,
      subtitle: `${g.vs}. Play it move by move and guess each move.`,
      fen: gameFens(g)[g.keyPly],
    })),
    ...OPENINGS.map((o) => {
      const plies = o.moves.split(' ')
      const fens = gameFens({ ...gameBySlug(o.game)!, moves: o.moves })
      return {
        file: `opening-${o.slug}.png`,
        kicker: 'Chess opening',
        title: o.name,
        subtitle: `${plies.map((s, i) => (i % 2 ? s : `${i / 2 + 1}.${s}`)).join(' ')}: the ideas, and a famous game that shows them.`,
        fen: fens[plies.length],
      }
    }),
    ...BOOKS.map((b) => ({
      file: `book-${b.slug}.png`,
      kicker: 'Classic chess book',
      title: b.title,
      subtitle: `${b.author}. What it teaches, and who it is for.`,
      coverTitle: b.title,
      coverAuthor: b.author,
    })),
    ...BOOKS.map((b) => ({
      file: `quiz-${b.slug}.png`,
      kicker: 'My classic chess book is',
      title: b.title,
      subtitle: 'Which one fits your style? Take the one-minute quiz.',
      coverTitle: b.title,
      coverAuthor: b.author,
    })),
    {
      file: 'quiz.png',
      kicker: 'One-minute quiz',
      title: 'Which classic chess book fits your style?',
      subtitle: 'Six quick questions. No sign-up.',
      fen: START,
    },
  ]
}
