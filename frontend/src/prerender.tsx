// SPDX-License-Identifier: GPL-3.0-or-later
// Build-time entry (vite.prerender.config.ts, scripts/prerender.mjs): renders each public
// content page to HTML, so search engines and link previews see real text and the page shows
// before the app's code loads. The app replaces it once it starts (ContentShell).
import type { ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { AboutScreen } from './components/AboutScreen'
import { PricingScreen } from './components/billing/PricingScreen'
import { ContentPage } from './components/content/ContentRoutes'
import { LandingScreen } from './components/landing/LandingScreen'
import { PrivacyScreen, RefundScreen, TermsScreen } from './components/LegalScreen'
import { BOOKS } from './content/books'
import { gameFens, START_FEN as START } from './content/gameLesson'
import { GAMES, gameBySlug } from './content/games'
import { llmsTxt } from './content/llmsTxt'
import { allContentMeta, type PageMeta } from './content/meta'
import { OPENINGS } from './content/openings'
import { contentData, homeData } from './content/structuredData'
import { BILLING_ENABLED } from './lib/billing'
import { SITE_PAGES, type SitePageName } from './lib/pageMeta'
import { parseRoute } from './lib/router'

export interface Prerendered extends PageMeta {
  /** The page's body; empty when the app draws it (the sample lesson). */
  html: string
  /** schema.org JSON-LD objects for the page's <head>. */
  jsonLd: Record<string, unknown>[]
  /** Open Graph type. */
  ogType: 'website' | 'article'
}

/** The app's own public screens, drawn as a visitor who isn't signed in sees them. */
const SCREENS: Record<SitePageName, ComponentType | null> = {
  home: LandingScreen,
  pricing: PricingScreen,
  about: AboutScreen,
  sample: null,
  privacy: PrivacyScreen,
  terms: TermsScreen,
  refunds: RefundScreen,
}

/** Every public page, rendered to HTML. `site` makes the structured data's links absolute. */
export function prerender(site: string): Prerendered[] {
  const own = (Object.keys(SCREENS) as SitePageName[]).map((name) => {
    const Screen = SCREENS[name]
    return {
      ...SITE_PAGES[name],
      image: '/og-image.png',
      html: Screen ? renderToString(<Screen />) : '',
      jsonLd: name === 'home' ? homeData(site, BILLING_ENABLED) : [],
      ogType: 'website' as const,
    }
  })
  const content = allContentMeta().map((meta) => {
    const slug = meta.path.split('/')[2]
    return {
      ...meta,
      html: renderToString(<ContentPage route={parseRoute(meta.path)} />),
      jsonLd: contentData(site, meta.path, meta.title),
      ogType: slug ? ('article' as const) : ('website' as const),
    }
  })
  return [...own, ...content]
}

/** /llms.txt, with the plan and its prices when the site being built has them. */
export const llms = (site: string) => llmsTxt(site, BILLING_ENABLED)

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
