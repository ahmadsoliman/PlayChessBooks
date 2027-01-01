// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { PRICES } from '../lib/billing'
import { SITE_PAGES } from '../lib/pageMeta'
import { leftOut, llmsTxt } from './llmsTxt'
import { allContentMeta } from './meta'

const SITE = 'https://example.org'
const text = llmsTxt(SITE, true)

describe('llms.txt', () => {
  it('has the parts of the format, in order: a title, a summary, then lists of links', () => {
    const [title, summary] = text.split('\n\n')
    expect(title).toBe('# PlayChessBooks')
    expect(summary).toMatch(/^> [^\n]+$/)
    expect(text.match(/^# /gm)).toHaveLength(1)
    expect(text).not.toMatch(/^###/m)
    // Under a heading there is nothing but links with a note, and no section is empty.
    const sections = text.split(/^## .+$/m).slice(1)
    expect(sections.length).toBeGreaterThan(5)
    for (const section of sections)
      for (const line of section.trim().split('\n'))
        expect(line).toMatch(/^- \[[^\]]+\]\(https:\/\/\S+\): \S/)
  })

  it('lists every public page once, but for the quiz’s result pages', () => {
    const pages = [...Object.values(SITE_PAGES), ...allContentMeta()].map((p) => p.path)
    const listed = [...text.matchAll(/^- \[[^\]]+\]\((\S+)\)/gm)].map((m) => m[1].replace(SITE, ''))
    // The landing page is the summary at the top.
    const wanted = pages.filter((path) => path !== '/' && !leftOut(path))
    expect(listed.sort()).toEqual(wanted.sort())
    expect(pages.filter(leftOut).every((path) => path.startsWith('/quiz/'))).toBe(true)
  })

  it('gives the prices of the plan, and none on a copy of the site without one', () => {
    expect(text).toContain(`US$${PRICES.month} a month or US$${PRICES.year} a year`)
    const own = llmsTxt(SITE, false)
    expect(own).not.toContain('US$')
    expect(own).not.toContain('days free')
  })
})
