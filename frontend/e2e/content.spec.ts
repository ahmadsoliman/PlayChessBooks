// SPDX-License-Identifier: GPL-3.0-or-later
// Public hook and SEO pages: famous games (playable without an account), openings, books, the
// quiz, and the prerendered HTML that search engines and link previews read.
import { expect, test } from '@playwright/test'

test.use({ storageState: 'e2e/fixtures/signed-out.json' })

test('a famous game plays without an account and ends with the free-account offer', async ({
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
  await offer.getByRole('button', { name: 'Create a free account' }).click()
  await expect(page).toHaveURL(/\/signup\?next=%2Flibrary/)
})

test('a game that does not exist says so and leads to the famous games', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const slug of ['undefined', 'no-such-game']) {
    await page.goto(`/games/${slug}/play?mode=study`)
    await expect(page.getByText('We couldn’t find that game.')).toBeVisible()
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  }
  await page.getByRole('link', { name: 'See them all' }).click()
  await expect(page).toHaveURL(/\/games$/)
  await expect(page.getByRole('link', { name: /Opera Game/ }).first()).toBeVisible()
  expect(errors).toEqual([])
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

test('a free book opens without an account and goes from lesson to lesson', async ({ page }) => {
  await page.goto('/free-books')
  await page
    .getByRole('link', { name: /Chess Fundamentals/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/free-books\/chess-fundamentals$/)
  await expect(page.getByText('New York: Harcourt, Brace and Company, 1921.')).toBeVisible()
  await page.getByRole('link', { name: /^Example 15/ }).click()
  await expect(page).toHaveURL(/\/free-books\/chess-fundamentals\/example-15$/)
  await expect(page.getByTestId('board')).toBeVisible()

  const options = page.getByText('Study options')
  if (await options.isVisible()) await options.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  await expect(page.getByTestId('free-book-credit')).toContainText('Capablanca')
  await page.getByRole('button', { name: /^Next lesson: Example 16/ }).click()
  await expect(page).toHaveURL(/\/free-books\/chess-fundamentals\/example-16$/)
  await expect(page.getByTestId('free-book-credit')).toHaveCount(0)
  // Back in the book, the lesson is in view, not the top of the page.
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page.getByRole('link', { name: /^Example 16/ })).toBeInViewport()
})

test('a free lesson that is only a position shows its text at once', async ({ page }) => {
  await page.goto('/free-books/chess-fundamentals/example-33')
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(page.getByText('Now try it on the board.')).toBeVisible()
  await page.goto('/free-books/chess-fundamentals/no-such-lesson')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Chess Fundamentals')
})

test('content pages are served as prerendered HTML with link-preview tags', async ({ request }) => {
  const html = await (await request.get('/games/immortal-game')).text()
  expect(html).toContain('<div id="prerendered" data-path="/games/immortal-game">')
  expect(html).toContain('<link rel="canonical" href="')
  expect(html).toContain('"@type":"BreadcrumbList"')
  expect(html).toContain('Immortal Game')
  expect(html).toMatch(/<meta property="og:image" content="[^"]*\/share\/game-immortal-game\.png"/)
  const sitemap = await (await request.get('/sitemap.xml')).text()
  expect(sitemap).toContain('/chess-books/my-system</loc>')
})

test('the landing page is prerendered and other addresses never show it', async ({
  page,
  request,
}) => {
  const html = await (await request.get('/')).text()
  expect(html).toContain('<div id="prerendered" data-path="/">')
  expect(html).toContain('Play through your chess books.')
  expect(html).toContain('"@type":"WebApplication"')
  const pricing = await (await request.get('/pricing')).text()
  expect(pricing).toContain('<title>Pricing: free to start')

  // An app screen gets the same file, but its static landing copy goes before anything shows,
  // and search engines are asked not to list it.
  await page.goto('/library')
  await expect(page.locator('#prerendered')).toHaveCount(0)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  await page.goto('/about')
  await expect(page).toHaveTitle(/About PlayChessBooks/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/about$/)
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
})
