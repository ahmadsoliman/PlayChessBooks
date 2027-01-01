// SPDX-License-Identifier: GPL-3.0-or-later
// /llms.txt (https://llmstxt.org): what PlayChessBooks is and its public pages, in Markdown, for
// AI tools that look for it. The build writes it (scripts/prerender.mjs) from the same titles,
// descriptions, features and prices as the pages, so it can't fall behind them. It holds our own
// words only, never a book's text.
import {
  CARD_NOTE,
  FAIR_USE_NOTE,
  FREE_FEATURES,
  PLAN_FEATURES,
  price,
  TRIAL_DAYS,
} from '../lib/billing'
import { SITE_NAME, SITE_PAGES } from '../lib/pageMeta'
import { allContentMeta } from './meta'
import { SOURCE } from './structuredData'

interface Listed {
  path: string
  title: string
  description: string
}

/** The content pages' sections, in the order listed, by the first part of their address. */
const SECTIONS: { heading: string; parts: string[] }[] = [
  { heading: 'Free chess books', parts: ['free-books'] },
  {
    heading: 'Classic chess books, and who they are for',
    parts: ['chess-books', 'best-chess-books'],
  },
  { heading: 'Quiz', parts: ['quiz'] },
  { heading: 'Famous chess games', parts: ['games'] },
  { heading: 'Chess openings', parts: ['openings'] },
]

/** Left out on purpose: a quiz result says again what the book's own page says. */
export const leftOut = (path: string) => /^\/quiz\/./.test(path)

const bullets = (items: string[]) => items.map((item) => `- ${item}`).join('\n')

/** The whole file. `site` makes the links absolute; `billing` adds what is free and the plan. */
export function llmsTxt(site: string, billing: boolean): string {
  const link = ({ path, title, description }: Listed) =>
    `[${title.replace(/\s*\|\s*PlayChessBooks$/, '')}](${site}${path}): ${description}`
  const pages = allContentMeta().filter((p) => !leftOut(p.path))
  const { sample, pricing, about, privacy, terms, refunds } = SITE_PAGES

  const parts = [
    `# ${SITE_NAME}`,
    `> ${SITE_NAME} turns the chess books you own into interactive lessons. Open a book as a PDF or photograph a page, step through the moves and variations on a real board, guess the author’s moves, and play any position against the Stockfish engine. It runs in the browser.`,
    bullets([
      'For people who study chess from books, on paper or as PDFs. Readers bring their own copy; the only whole books on the site are ones whose copyright has ended.',
      'Open without an account: the sample lesson, the famous games, the guides to openings and books, the quiz, and the first lessons of each free book.',
      'There is no chatbot. An AI model reads the moves printed on a page and, when asked, writes a short explanation of a move or position based on the engine’s analysis.',
      `Free software under GPL-3.0, run by one person. Source code: ${SOURCE}`,
    ]),
  ]
  if (billing)
    parts.push(
      'Free with an account, no card:',
      bullets(FREE_FEATURES),
      `The plan is ${TRIAL_DAYS} days free, then ${price('month')} a month or ${price('year')} a year, tax included. ${CARD_NOTE} One free week per person. It adds:`,
      bullets(PLAN_FEATURES),
      FAIR_USE_NOTE,
    )
  parts.push(
    'The pages below can be read without JavaScript. The boards, and the sample lesson, need it.',
    '## Start here',
    bullets([sample, pricing, about].map(link)),
  )
  for (const { heading, parts: first } of SECTIONS)
    parts.push(
      `## ${heading}`,
      bullets(pages.filter((p) => first.includes(p.path.split('/')[1])).map(link)),
    )
  parts.push('## Policies', bullets([privacy, terms, refunds].map(link)))
  return `${parts.join('\n\n')}\n`
}
