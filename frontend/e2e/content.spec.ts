// SPDX-License-Identifier: GPL-3.0-or-later
// Public hook and SEO pages: famous games (playable without an account), openings, books, the
// quiz, and the prerendered HTML that search engines and link previews read.
import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test('a famous game plays without an account and ends with the free-week offer', async ({
  page,
}) => {
  await page.goto('/games')
  await page
    .getByRole('link', { name: /Opera Game/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/games\/opera-game$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Opera Game')
  await page.getByRole('link', { name: /Play through it/ }).click()
  await expect(page).toHaveURL(/\/games\/opera-game\/play/)
  await expect(page.getByTestId('board')).toBeVisible()

  const options = page.getByText('Study options')
  if (await options.isVisible()) await options.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  const offer = page.getByTestId('own-books-offer')
  await expect(offer).toBeVisible()
  await offer.getByRole('button', { name: 'Start your free week' }).click()
  await expect(page).toHaveURL(/\/signup\?next=%2Flibrary/)
})

test('the quiz ends on a result page that can be shared', async ({ page }) => {
  await page.goto('/quiz')
  // The quiz buttons only work once the app has replaced the prerendered copy.
  await expect(page.locator('#prerendered')).toHaveCount(0)
  for (let i = 0; i < 6; i++) {
    await expect(page.getByText(`Question ${i + 1} of 6`)).toBeVisible()
    await page.locator('section button').filter({ hasNotText: 'Back' }).first().click()
  }
  await expect(page).toHaveURL(/\/quiz\/[a-z-]+$/)
  await expect(page.getByText('Your classic chess book is')).toBeVisible()
  await page.getByRole('link', { name: 'More about the book' }).click()
  await expect(page).toHaveURL(/\/chess-books\//)
})

test('opening, book and best-books pages link to each other', async ({ page }) => {
  await page.goto('/openings/caro-kann')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Caro-Kann')
  await page.goto('/best-chess-books/club-players')
  await page
    .getByRole('link', { name: /My System/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/chess-books\/my-system$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('My System')
})

test('content pages are served as prerendered HTML with link-preview tags', async ({ request }) => {
  const html = await (await request.get('/games/immortal-game')).text()
  expect(html).toContain('<div id="prerendered">')
  expect(html).toContain('Immortal Game')
  expect(html).toMatch(/<meta property="og:image" content="[^"]*\/share\/game-immortal-game\.png"/)
  const sitemap = await (await request.get('/sitemap.xml')).text()
  expect(sitemap).toContain('/chess-books/my-system</loc>')
})
