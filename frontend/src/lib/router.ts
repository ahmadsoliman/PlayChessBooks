// SPDX-License-Identifier: GPL-3.0-or-later
// A tiny path router: / (landing), /library, /import, /import/review, /about, /board,
// /book, /book/:id, /lesson/:id, /lesson/:id/review, /sample, /analysis, /play, /login, /signup,
// /check-email, /reset-password, /auth/confirm, /account, /pricing, /privacy, /terms, /refunds,
// /puzzle.
import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'library' }
  | { name: 'import' }
  | { name: 'review' }
  /** A puzzle from a book's page (components/puzzle). */
  | { name: 'puzzle' }
  | { name: 'book'; id: string | null }
  | { name: 'about' }
  | { name: 'board' }
  | { name: 'lesson'; id: string }
  /** Check the moves of a page that was not all read (components/review). */
  | { name: 'movesReview'; id: string }
  | { name: 'sample' }
  | { name: 'analysis' }
  | { name: 'play' }
  | { name: 'login'; signUp: boolean }
  | { name: 'resetPassword' }
  | { name: 'confirm' }
  /** "Confirm your email" after signing up (components/CheckEmailScreen). */
  | { name: 'checkEmail' }
  | { name: 'account' }
  | { name: 'pricing' }
  // Public pages for new readers (src/content): famous games, openings, books, the quiz.
  | { name: 'games' }
  | { name: 'game'; slug: string }
  | { name: 'gamePlay'; slug: string }
  | { name: 'openings' }
  | { name: 'opening'; slug: string }
  | { name: 'books' }
  | { name: 'chessBook'; slug: string }
  | { name: 'bestBooks'; slug: string }
  // Free books (src/content/freeBooks.ts): the shelf, a book's contents, one of its lessons.
  | { name: 'freeBooks' }
  | { name: 'freeBook'; slug: string }
  | { name: 'freeLesson'; slug: string; lesson: string }
  | { name: 'quiz' }
  | { name: 'quizResult'; slug: string }
  | { name: 'privacy' }
  | { name: 'terms' }
  | { name: 'refunds' }
  | { name: 'sharedGroup' }

const CONTENT: [RegExp, (slug: string, item: string) => Route][] = [
  [/^\/games\/?$/, () => ({ name: 'games' })],
  [/^\/games\/([a-z0-9-]+)\/play\/?$/, (slug) => ({ name: 'gamePlay', slug })],
  [/^\/games\/([a-z0-9-]+)\/?$/, (slug) => ({ name: 'game', slug })],
  [/^\/openings\/?$/, () => ({ name: 'openings' })],
  [/^\/openings\/([a-z0-9-]+)\/?$/, (slug) => ({ name: 'opening', slug })],
  [/^\/chess-books\/?$/, () => ({ name: 'books' })],
  [/^\/chess-books\/([a-z0-9-]+)\/?$/, (slug) => ({ name: 'chessBook', slug })],
  [/^\/best-chess-books\/([a-z0-9-]+)\/?$/, (slug) => ({ name: 'bestBooks', slug })],
  [/^\/free-books\/?$/, () => ({ name: 'freeBooks' })],
  [/^\/free-books\/([a-z0-9-]+)\/?$/, (slug) => ({ name: 'freeBook', slug })],
  [
    /^\/free-books\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/,
    (slug, lesson) => ({ name: 'freeLesson', slug, lesson }),
  ],
  [/^\/quiz\/?$/, () => ({ name: 'quiz' })],
  [/^\/quiz\/([a-z0-9-]+)\/?$/, (slug) => ({ name: 'quizResult', slug })],
]

/** Pages anyone can open, made for new readers and search engines. */
const CONTENT_ROUTES = new Set([
  'games',
  'game',
  'gamePlay',
  'openings',
  'opening',
  'books',
  'chessBook',
  'bestBooks',
  'freeBooks',
  'freeBook',
  'freeLesson',
  'quiz',
  'quizResult',
])

export function parseRoute(path: string): Route {
  for (const [re, make] of CONTENT) {
    const c = path.match(re)
    if (c) return make(c[1] ?? '', c[2] ?? '')
  }
  const rv = path.match(/^\/lesson\/([^/]+)\/review\/?$/)
  if (rv) return { name: 'movesReview', id: decodeURIComponent(rv[1]) }
  const m = path.match(/^\/lesson\/([^/]+)\/?$/)
  if (m) {
    const id = decodeURIComponent(m[1])
    // Older links to /lesson/sample open the public sample too.
    return id === 'sample' ? { name: 'sample' } : { name: 'lesson', id }
  }
  if (/^\/sample\/?$/.test(path)) return { name: 'sample' }
  const b = path.match(/^\/book(?:\/([^/]+))?\/?$/)
  if (b) return { name: 'book', id: b[1] ? decodeURIComponent(b[1]) : null }
  if (path.startsWith('/import/review')) return { name: 'review' }
  if (/^\/puzzle\/?$/.test(path)) return { name: 'puzzle' }
  if (path.startsWith('/import')) return { name: 'import' }
  if (path.startsWith('/about')) return { name: 'about' }
  if (path.startsWith('/board')) return { name: 'board' }
  if (path.startsWith('/library')) return { name: 'library' }
  if (/^\/analysis\/?$/.test(path)) return { name: 'analysis' }
  if (/^\/play\/?$/.test(path)) return { name: 'play' }
  if (path.startsWith('/login')) return { name: 'login', signUp: false }
  if (path.startsWith('/signup')) return { name: 'login', signUp: true }
  if (/^\/reset-password\/?$/.test(path)) return { name: 'resetPassword' }
  if (/^\/auth\/confirm\/?$/.test(path)) return { name: 'confirm' }
  if (/^\/check-email\/?$/.test(path)) return { name: 'checkEmail' }
  if (/^\/account\/?$/.test(path)) return { name: 'account' }
  if (/^\/pricing\/?$/.test(path)) return { name: 'pricing' }
  if (/^\/privacy\/?$/.test(path)) return { name: 'privacy' }
  if (/^\/terms\/?$/.test(path)) return { name: 'terms' }
  if (/^\/refunds\/?$/.test(path)) return { name: 'refunds' }
  if (/^\/shared-group\/?$/.test(path)) return { name: 'sharedGroup' }
  return { name: 'home' }
}

const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  window.addEventListener('popstate', fn)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('popstate', fn)
  }
}

export function navigate(path: string, replace = false) {
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  listeners.forEach((fn) => fn())
}

export function useRoute(): Route {
  const path = useSyncExternalStore(subscribe, () => window.location.pathname)
  return parseRoute(path)
}

/** Screens anyone can open; every other one needs a signed-in account. The sample lesson is
 * built into the app and uses no backend, so it is public too. */
export const isPublic = (route: Route) =>
  route.name === 'home' ||
  route.name === 'about' ||
  route.name === 'pricing' ||
  CONTENT_ROUTES.has(route.name) ||
  route.name === 'privacy' ||
  route.name === 'terms' ||
  route.name === 'refunds' ||
  route.name === 'login' ||
  route.name === 'resetPassword' ||
  route.name === 'confirm' ||
  route.name === 'checkEmail' ||
  route.name === 'sample'
