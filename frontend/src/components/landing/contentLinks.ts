// SPDX-License-Identifier: GPL-3.0-or-later
// Links from the landing page (and the library) to the public content pages.
// Kept here rather than read from src/content, which would pull all the page text into the
// landing page's bundle. content.test.ts checks these slugs exist.
export const LANDING_GAMES: [slug: string, name: string, year: number][] = [
  ['opera-game', 'Morphy’s Opera Game', 1858],
  ['immortal-game', 'The Immortal Game', 1851],
  ['evergreen-game', 'The Evergreen Game', 1852],
]
/** The free books, for the landing page and the library's shelf. */
export const SHELF: [slug: string, title: string, author: string, lessons: number][] = [
  ['chess-fundamentals', 'Chess Fundamentals', 'José Raúl Capablanca', 84],
]
export const LANDING_LISTS: [slug: string, label: string][] = [
  ['beginners', 'beginners'],
  ['club-players', 'club players'],
  ['attacking-chess', 'attacking chess'],
]
