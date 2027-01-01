// SPDX-License-Identifier: GPL-3.0-or-later
// Titles and descriptions of the app's own public pages (the landing page, pricing, about, the
// legal pages, the sample lesson), and the <head> of every other screen. The content pages
// (famous games, openings, books, the quiz) have theirs in src/content/meta.ts. Kept apart from
// the content so the app's main code doesn't load it.
import { PLAN_PAGES, REFUND_DAYS } from './billing'
import type { Head } from './head'
import type { Route } from './router'

export const SITE_NAME = 'PlayChessBooks'

export interface SitePage {
  path: string
  title: string
  description: string
}

export const SITE_PAGES = {
  home: {
    path: '/',
    title: 'PlayChessBooks: play through your chess books',
    description:
      'Turn your chess books into interactive lessons: open a PDF or photograph a page, step through the variations, guess the moves and play them against Stockfish.',
  },
  pricing: {
    path: '/pricing',
    title: 'Pricing: free to start, one plan for every book | PlayChessBooks',
    description: `Free with an account: open your chess book PDFs, analyze and play any position against Stockfish, and make 3 lessons. One plan adds lessons from up to ${PLAN_PAGES} pages a month and the AI coach, free for a week.`,
  },
  about: {
    path: '/about',
    title: 'About PlayChessBooks: open source chess book trainer',
    description:
      'PlayChessBooks turns chess book pages into interactive lessons. Free software under GPL-3.0, private by default: how it works and how your data is handled.',
  },
  sample: {
    path: '/sample',
    title: 'Sample lesson: study a chess book page on a real board | PlayChessBooks',
    description:
      'Try a lesson made from a chess book page, no account needed: step through the moves and variations, guess the author’s moves and play the position against the computer.',
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy policy | PlayChessBooks',
    description:
      'What PlayChessBooks stores, why, for how long, and your rights. No ads, no cookies, no tracking across sites.',
  },
  terms: {
    path: '/terms',
    title: 'Terms of use | PlayChessBooks',
    description: 'The terms for using PlayChessBooks and its subscription.',
  },
  refunds: {
    path: '/refunds',
    title: 'Refund policy | PlayChessBooks',
    description: `Cancel before the free week ends and you pay nothing; ask for a full refund within ${REFUND_DAYS} days of a payment.`,
  },
} satisfies Record<string, SitePage>

export type SitePageName = keyof typeof SITE_PAGES

const PRIVATE: Partial<Record<Route['name'], string>> = {
  login: 'Sign in',
  resetPassword: 'Reset your password',
  confirm: 'Signing in',
  checkEmail: 'Confirm your email',
  library: 'Library',
  import: 'Upload a book page',
  review: 'Check the board',
  book: 'Book',
  board: 'Board editor',
  lesson: 'Lesson',
  movesReview: 'Check the moves',
  analysis: 'Analysis board',
  play: 'Play the computer',
  account: 'Account',
  sharedGroup: 'Shared lessons',
}

/** The <head> of a screen, or null for the content pages, which set their own (ContentShell).
 * `path` is the address as opened, to tell the landing page from an unknown address. */
export function routeHead(route: Route, path: string): Head | null {
  if (route.name in SITE_PAGES) {
    const page = SITE_PAGES[route.name as SitePageName]
    // Unknown addresses show the landing page too: keep them out of search results.
    if (route.name === 'home' && path.replace(/\/+$/, '') !== '') {
      return { title: page.title, description: page.description, noindex: true }
    }
    return page
  }
  // A famous game opened to play: the game's own page is the one to list.
  if (route.name === 'gamePlay')
    return { title: `Play through the game | ${SITE_NAME}`, path: `/games/${route.slug}` }
  // The same for a lesson of a free book: the book's contents page is the one to list.
  if (route.name === 'freeLesson')
    return {
      title: `A lesson from a free chess book | ${SITE_NAME}`,
      path: `/free-books/${route.slug}`,
    }
  const name = PRIVATE[route.name]
  if (name) return { title: `${name} | ${SITE_NAME}`, noindex: true }
  return null
}
