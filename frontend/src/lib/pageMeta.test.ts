// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { contentData, homeData } from '../content/structuredData'
import { allContentMeta } from '../content/meta'
import { PLAN_FEATURES, PLAN_PAGES } from './billing'
import { routeHead, SITE_PAGES } from './pageMeta'
import { parseRoute } from './router'

const head = (path: string) => routeHead(parseRoute(path), path)

describe('page heads', () => {
  it('lists the public pages with their own address', () => {
    expect(head('/')).toMatchObject({ path: '/' })
    expect(head('/pricing')).toMatchObject({ path: '/pricing' })
    expect(head('/sample')?.noindex).toBeFalsy()
  })

  it('keeps app screens and unknown addresses out of search results', () => {
    for (const path of ['/library', '/lesson/abc', '/login', '/account', '/board', '/nope'])
      expect(head(path)?.noindex).toBe(true)
  })

  it('points a famous game opened to play at the game page', () => {
    expect(head('/games/opera-game/play')).toMatchObject({ path: '/games/opera-game' })
  })

  it('leaves the content pages to set their own', () => {
    expect(head('/games/opera-game')).toBeNull()
  })

  it('keeps titles and descriptions to what search results show', () => {
    for (const p of [...Object.values(SITE_PAGES), ...allContentMeta()]) {
      expect(p.title.length, p.title).toBeLessThanOrEqual(75)
      expect(p.description.length, p.title).toBeLessThanOrEqual(220)
    }
  })
})

describe('the plan in words', () => {
  it('names the monthly page limit wherever it describes the plan, and promises no more', () => {
    const limit = `up to ${PLAN_PAGES} pages a month`
    const offers = JSON.stringify(homeData('https://example.com', true))
    for (const text of [PLAN_FEATURES[0], SITE_PAGES.pricing.description, offers]) {
      expect(text).toContain(limit)
      expect(text).not.toMatch(/unlimited/i)
    }
  })
})

describe('structured data', () => {
  const site = 'https://example.com'
  it('describes the app on the landing page, with the price only when billing is on', () => {
    expect(homeData(site, true).map((d) => d['@type'])).toEqual([
      'WebSite',
      'Organization',
      'WebApplication',
    ])
    expect(homeData(site, false)[2]).not.toHaveProperty('offers')
  })

  it('gives every content page breadcrumbs to pages that exist', () => {
    const paths = new Set(['/', ...allContentMeta().map((m) => m.path)])
    for (const m of allContentMeta()) {
      const [crumbs] = contentData(site, m.path, m.title)
      expect(crumbs['@type']).toBe('BreadcrumbList')
      for (const item of crumbs.itemListElement as { item: string }[])
        expect(paths.has(item.item.slice(site.length)), item.item).toBe(true)
    }
  })
})
