// SPDX-License-Identifier: GPL-3.0-or-later
// TEMPORARY, removed before merging: pictures of the new pages for the pull request, printed into
// the CI log as base64 between SHOT and END lines.
import { expect, test } from '@playwright/test'

test.use({ storageState: 'e2e/fixtures/signed-out.json' })
test.skip(({ browserName }) => browserName !== 'chromium', 'Chrome sizes only')

const PAGES = [
  '/quiz/bobby-fischer-teaches-chess?a=000000',
  '/quiz?a=000000',
  '/games/levitsky-marshall-1912',
  '/openings/queens-gambit-declined',
  '/chess-books/think-like-a-grandmaster',
]

for (const scheme of ['light', 'dark'] as const) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme, contextOptions: { reducedMotion: 'reduce' } })
    test(`pictures of the new pages (${scheme})`, async ({ page }, info) => {
      for (const path of PAGES) {
        await page.goto(path)
        await expect(page.locator('#prerendered')).toHaveCount(0)
        await page.waitForTimeout(500)
        const shot = await page.screenshot({ fullPage: true, type: 'jpeg', quality: 60 })
        const name = `${info.project.name}-${scheme}-${path.replace(/[^a-z0-9]+/g, '-')}.jpg`
        const b64 = shot.toString('base64')
        let out = `SHOT ${name}\n`
        for (let i = 0; i < b64.length; i += 76) out += b64.slice(i, i + 76) + '\n'
        process.stdout.write(out + `END ${name}\n`)
      }
    })
  })
}
