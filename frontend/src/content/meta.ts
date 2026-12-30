// SPDX-License-Identifier: GPL-3.0-or-later
// Title, description and share picture of each public content page: used for the tab title in
// the app and for the static HTML, sitemap and link previews the build writes
// (src/prerender.tsx).
import { BOOK_LISTS, BOOKS, bookBySlug } from './books'
import { FREE_BOOKS, freeBookBySlug, freeBookLessons } from './freeBooks'
import { GAMES, gameBySlug } from './games'
import { OPENINGS, openingBySlug } from './openings'

export interface PageMeta {
  path: string
  title: string
  description: string
  /** Share picture (public/share, made by scripts/share-images.mjs); the site's own otherwise. */
  image: string
}

const SITE = 'PlayChessBooks'
const DEFAULT_IMAGE = '/og-image.png'

/** Search results cut titles at about 60 to 70 characters: use the long one when it fits. */
const fitTitle = (long: string, short: string) => (long.length <= 70 ? long : short)

export function gameMeta(slug: string): PageMeta | null {
  const g = gameBySlug(slug)
  return (
    g && {
      path: `/games/${g.slug}`,
      title: fitTitle(`${g.name}: ${g.vs}, ${g.year} | ${SITE}`, `${g.name}, ${g.year} | ${SITE}`),
      description: `${g.summary} Play through it move by move and guess each move, free.`,
      image: `/share/game-${g.slug}.png`,
    }
  )
}

export function openingMeta(slug: string): PageMeta | null {
  const o = openingBySlug(slug)
  return (
    o && {
      path: `/openings/${o.slug}`,
      title: `${o.name}: ideas and a famous game | ${SITE}`,
      description: o.summary,
      image: `/share/opening-${o.slug}.png`,
    }
  )
}

export function bookMeta(slug: string): PageMeta | null {
  const b = bookBySlug(slug)
  return (
    b && {
      path: `/chess-books/${b.slug}`,
      title: fitTitle(`${b.title} by ${b.author} | ${SITE}`, `${b.title}, ${b.year} | ${SITE}`),
      description: b.summary,
      image: `/share/book-${b.slug}.png`,
    }
  )
}

export function freeBookMeta(slug: string): PageMeta | null {
  const b = freeBookBySlug(slug)
  return (
    b && {
      path: `/free-books/${b.slug}`,
      title: `${b.title} on a board, free lessons | ${SITE}`,
      description: `${b.author}’s ${b.title} (${b.year}) as ${freeBookLessons(b).length} lessons you play through move by move, with the author’s own words. The first ${b.free.length} are open to everyone, the rest with a free account.`,
      image: bookBySlug(b.slug) ? `/share/book-${b.slug}.png` : DEFAULT_IMAGE,
    }
  )
}

export function listMeta(slug: string): PageMeta | null {
  const l = BOOK_LISTS.find((x) => x.slug === slug) ?? null
  return (
    l && {
      path: `/best-chess-books/${l.slug}`,
      title: `${l.title} | ${SITE}`,
      description: l.intro,
      image: DEFAULT_IMAGE,
    }
  )
}

export function quizResultMeta(slug: string): PageMeta | null {
  const b = bookBySlug(slug)
  return (
    b && {
      path: `/quiz/${b.slug}`,
      title: fitTitle(
        `My classic chess book: ${b.title} | ${SITE}`,
        `${b.title}: quiz result | ${SITE}`,
      ),
      description: `Which classic chess book fits your style? Mine is ${b.title} by ${b.author}. Take the one-minute quiz.`,
      image: `/share/quiz-${b.slug}.png`,
    }
  )
}

export const INDEX_META: Record<'games' | 'openings' | 'books' | 'freeBooks' | 'quiz', PageMeta> = {
  games: {
    path: '/games',
    title: `Famous chess games to play through | ${SITE}`,
    description:
      'The classics every player should know, with short notes in plain words. Guess each move as you play through them, no account needed.',
    image: DEFAULT_IMAGE,
  },
  openings: {
    path: '/openings',
    title: `Chess openings explained through famous games | ${SITE}`,
    description:
      'What each opening is trying to do, what can go wrong, and a classic game that shows it.',
    image: DEFAULT_IMAGE,
  },
  books: {
    path: '/chess-books',
    title: `Classic chess books, and who they are for | ${SITE}`,
    description:
      'Short guides to the chess books strong players keep recommending: what each one teaches and whether it fits you.',
    image: DEFAULT_IMAGE,
  },
  freeBooks: {
    path: '/free-books',
    title: `Free classic chess books to play through | ${SITE}`,
    description:
      'Whole chess books whose copyright has ended, as lessons on a real board: the author’s words, every variation, and Guess the move. Start without an account.',
    image: DEFAULT_IMAGE,
  },
  quiz: {
    path: '/quiz',
    title: `Which classic chess book fits your style? | ${SITE}`,
    description: 'Six quick questions, about a minute, no sign-up.',
    image: '/share/quiz.png',
  },
}

/** Every content page, for the build. */
export function allContentMeta(): PageMeta[] {
  return [
    INDEX_META.games,
    ...GAMES.map((g) => gameMeta(g.slug)!),
    INDEX_META.openings,
    ...OPENINGS.map((o) => openingMeta(o.slug)!),
    INDEX_META.books,
    ...BOOKS.map((b) => bookMeta(b.slug)!),
    ...BOOK_LISTS.map((l) => listMeta(l.slug)!),
    INDEX_META.freeBooks,
    ...FREE_BOOKS.map((b) => freeBookMeta(b.slug)!),
    INDEX_META.quiz,
    ...BOOKS.map((b) => quizResultMeta(b.slug)!),
  ]
}
