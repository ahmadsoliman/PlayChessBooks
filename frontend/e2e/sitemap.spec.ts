// SPDX-License-Identifier: GPL-3.0-or-later
// Search engines find pages by following links; the sitemap is only a hint. Reads the static HTML
// as they do, without running the app.
import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test('every page in the sitemap can be reached by links from the landing page', async ({
  request,
}) => {
  const read = async (path: string) => {
    const response = await request.get(path)
    expect(response.ok(), path).toBe(true)
    return response.text()
  }
  const sitemap = await read('/sitemap.xml')
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname)
  expect(listed).toContain('/')

  // A Set also visits what is added while it is being read.
  const reached = new Set(['/'])
  for (const path of reached) {
    const html = await read(path)
    for (const [, href] of html.matchAll(/<a\s[^>]*?href="([^"?#]+)/g))
      if (listed.includes(href)) reached.add(href)
  }
  expect(listed.filter((path) => !reached.has(path))).toEqual([])
})
