// SPDX-License-Identifier: GPL-3.0-or-later
// Structured data (schema.org JSON-LD) for the static HTML the build writes
// (scripts/prerender.mjs): who runs the site and what it is on the landing page, breadcrumbs on
// every content page, the book a book page is about, and the books in each list. Search engines
// read it to understand the pages; it only states what the page itself shows.
import { PLAN_PAGES, PRICES } from '../lib/billing'
import { SITE_NAME, SITE_PAGES } from '../lib/pageMeta'
import { BOOK_LISTS, bookBySlug } from './books'
import { freeBookBySlug, freeBookLessons, isOpenLesson } from './freeBooks'
import { gameBySlug } from './games'
import { INDEX_META } from './meta'
import { openingBySlug } from './openings'

type Json = Record<string, unknown>

export const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'

/** The page's name without the " | PlayChessBooks" ending. */
const short = (title: string) => title.replace(/\s*\|\s*PlayChessBooks$/, '')

function breadcrumbs(site: string, trail: [string, string][]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([path, name], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: `${site}${path}`,
    })),
  }
}

/** "A, B and C" as schema.org people. */
function people(names: string): Json | Json[] {
  const list = names.split(/, | and /).map((name) => ({ '@type': 'Person', name }))
  return list.length === 1 ? list[0] : list
}

const HOME: [string, string] = ['/', SITE_NAME]
const SECTIONS: Record<string, [string, string]> = {
  games: [INDEX_META.games.path, 'Famous games'],
  openings: [INDEX_META.openings.path, 'Openings'],
  'chess-books': [INDEX_META.books.path, 'Classic chess books'],
  'best-chess-books': [INDEX_META.books.path, 'Classic chess books'],
  'free-books': [INDEX_META.freeBooks.path, 'Free chess books'],
  quiz: [INDEX_META.quiz.path, 'Quiz'],
}

/** The landing page: the site, who runs it, and the app itself. */
export function homeData(site: string, billing: boolean): Json[] {
  const home = SITE_PAGES.home
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: `${site}/`,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_NAME,
      url: `${site}/`,
      logo: `${site}/icons/icon-512.png`,
      sameAs: [SOURCE],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: SITE_NAME,
      url: `${site}/`,
      description: home.description,
      applicationCategory: 'EducationalApplication',
      operatingSystem: 'Any (runs in the browser)',
      browserRequirements: 'Requires JavaScript',
      image: `${site}/og-image.png`,
      license: 'https://www.gnu.org/licenses/gpl-3.0.html',
      ...(billing && {
        offers: [
          {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'USD',
            description:
              'Free account: open any number of PDF books, analyze and play any position, set up positions, and make 3 lessons.',
            url: `${site}${SITE_PAGES.pricing.path}`,
          },
          {
            '@type': 'Offer',
            price: PRICES.month.toFixed(2),
            priceCurrency: 'USD',
            description: `Lessons from up to ${PLAN_PAGES} pages a month and the AI coach: 7 days free (card required), then a monthly subscription. Cancel before day 7 and pay nothing.`,
            url: `${site}${SITE_PAGES.pricing.path}`,
          },
        ],
      }),
    },
  ]
}

/** Structured data of a content page (src/content/meta.ts), by its address. */
export function contentData(site: string, path: string, title: string): Json[] {
  const [, section, slug] = path.split('/')
  const top = SECTIONS[section]
  if (!top) return []
  if (!slug) return [breadcrumbs(site, [HOME, top])]
  const out: Json[] = [breadcrumbs(site, [HOME, top, [path, short(title)]])]

  if (section === 'chess-books' || section === 'quiz') {
    // A book page, or the quiz's result page for a book: both are about the book.
    const b = bookBySlug(slug)
    if (b)
      out.push({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: short(title),
        url: `${site}${path}`,
        description: b.summary,
        about: {
          '@type': 'Book',
          name: b.title,
          author: people(b.author),
          datePublished: b.year,
        },
      })
  } else if (section === 'best-chess-books') {
    const list = BOOK_LISTS.find((l) => l.slug === slug)
    if (list)
      out.push({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: list.title,
        itemListElement: list.books.map((s, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          url: `${site}/chess-books/${s}`,
          name: bookBySlug(s)?.title,
        })),
      })
  } else if (section === 'free-books') {
    const b = freeBookBySlug(slug)
    if (b)
      out.push({
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: b.title,
        url: `${site}${path}`,
        description: b.summary,
        author: { '@type': 'Person', name: b.author },
        datePublished: String(b.year),
        isAccessibleForFree: false,
        isBasedOn: b.source_url,
        hasPart: freeBookLessons(b).map((l) => ({
          '@type': 'Chapter',
          name: `${l.label}: ${l.title}`,
          isAccessibleForFree: isOpenLesson(b, l.slug),
          url: `${site}${path}/${l.slug}`,
        })),
      })
  } else if (section === 'games') {
    const g = gameBySlug(slug)
    if (g)
      out.push({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: short(title),
        description: g.summary,
        url: `${site}${path}`,
        image: `${site}/share/game-${g.slug}.png`,
        author: { '@type': 'Organization', name: SITE_NAME, url: `${site}/` },
        about: `${g.white} vs ${g.black}, ${g.event} ${g.year}`,
      })
  } else if (section === 'openings') {
    const o = openingBySlug(slug)
    if (o)
      out.push({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: short(title),
        description: o.summary,
        url: `${site}${path}`,
        image: `${site}/share/opening-${o.slug}.png`,
        author: { '@type': 'Organization', name: SITE_NAME, url: `${site}/` },
        about: o.name,
      })
  }
  return out
}
