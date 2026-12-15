// SPDX-License-Identifier: GPL-3.0-or-later
// Links from the landing page to the public content pages.
// Kept here rather than read from src/content, which would pull all the page text into the
// landing page's bundle. content.test.ts checks these slugs exist.
export const LANDING_GAMES: [slug: string, name: string, year: number][] = [
  ['opera-game', 'Morphy’s Opera Game', 1858],
  ['immortal-game', 'The Immortal Game', 1851],
  ['evergreen-game', 'The Evergreen Game', 1852],
]
export const LANDING_LISTS: [slug: string, label: string][] = [
  ['beginners', 'beginners'],
  ['club-players', 'club players'],
  ['attacking-chess', 'attacking chess'],
]
