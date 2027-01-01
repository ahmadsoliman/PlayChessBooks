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

test('the quiz ends on a result page that says why, and the answers can be changed', async ({
  page,
}) => {
  await page.goto('/quiz')
  // The quiz buttons only work once the app has replaced the prerendered copy.
  await expect(page.locator('#prerendered')).toHaveCount(0)
  const first = page.locator('section button').filter({ hasNotText: 'Back' }).first()
  for (let i = 0; i < 6; i++) {
    await expect(page.getByText(`Question ${i + 1} of 6`)).toBeVisible()
    await first.click()
  }
  // The first answer everywhere: a beginner who misses tactics and likes to solve positions.
  await expect(page).toHaveURL(/\/quiz\/bobby-fischer-teaches-chess\?a=000000$/)
  await expect(page.getByText('Your classic chess book is')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Why it fits you' })).toBeVisible()
  await expect(page.getByText('“I miss tactics, or get mated”')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'What it won’t do' })).toBeVisible()
  // The address people share and search engines list has no answers in it.
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/quiz\/bobby-fischer-teaches-chess$/,
  )

  await page.getByRole('link', { name: 'Change my answers' }).click()
  await expect(page).toHaveURL(/\/quiz\?a=000000$/)
  await expect(page.getByText('Question 1 of 6')).toBeVisible()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await first.click()
  await page.getByRole('button', { name: '← Back' }).click()
  await expect(page.getByText('Question 1 of 6')).toBeVisible()
  await expect(first).toHaveAttribute('aria-pressed', 'true')

  await page.goto('/quiz/bobby-fischer-teaches-chess')
  await expect(page.getByText('A quiz result')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Who it suits' })).toBeVisible()
  await page.getByRole('link', { name: 'More about the book' }).click()
  await expect(page).toHaveURL(/\/chess-books\/bobby-fischer-teaches-chess$/)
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

  // A new opening leads to its game and to the free book that uses it.
  await page.goto('/openings/queens-gambit-declined')
  await expect(page.getByRole('heading', { name: 'In the classic books' })).toBeVisible()
  const inBooks = page.locator('section', { hasText: 'In the classic books' })
  await expect(inBooks.getByRole('link', { name: 'Chess Fundamentals' })).toHaveAttribute(
    'href',
    '/free-books/chess-fundamentals',
  )
  await page
    .getByRole('link', { name: /Rubinstein’s Immortal Game/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/games\/rotlewi-rubinstein-1907$/)
  await expect(page.getByText('0-1, White resigned').first()).toBeVisible()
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

test('llms.txt is a file of its own, its links open, and every page names it', async ({
  request,
}) => {
  const response = await request.get('/llms.txt')
  expect(response.headers()['content-type']).toContain('text/plain')
  const text = await response.text()
  expect(text).toMatch(/^# PlayChessBooks\n\n> /)
  // An address with no page gets the landing page, so each page's own address is checked.
  const links = [...text.matchAll(/^- \[[^\]]+\]\((\S+)\)/gm)].map((m) => m[1])
  expect(links.length).toBeGreaterThan(30)
  for (const link of links) {
    const html = await (await request.get(new URL(link).pathname)).text()
    expect(html, link).toContain(`<link rel="canonical" href="${link}" />`)
    expect(html, link).toContain('<link rel="describedby" type="text/markdown" href="/llms.txt" />')
  }
})

test('the static pages say “Start free”, and a visitor keeps it', async ({ page, request }) => {
  const html = await (await request.get('/openings/caro-kann')).text()
  expect(html).toContain('Start free')
  expect(html).not.toContain('Open Library')
  await page.goto('/openings/caro-kann')
  await expect(page.locator('#prerendered')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open Library' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Start free' }).click()
  await expect(page).toHaveURL(/\/signup\?next=%2Flibrary$/)
})

test.describe('signed in', () => {
  test.use({ storageState: 'e2e/fixtures/signed-in.json' })

  test('every public page opens the library where a visitor reads “Start free”', async ({
    page,
  }) => {
    for (const [path, buttons] of [
      ['/', 2],
      ['/games', 1],
      ['/games/opera-game', 1],
      ['/openings', 1],
      ['/openings/caro-kann', 1],
      ['/chess-books', 1],
      ['/chess-books/my-system', 2],
      ['/best-chess-books/club-players', 1],
      ['/free-books', 1],
    ] as const) {
      await page.goto(path)
      await expect(page.getByRole('link', { name: 'Open Library' }), path).toHaveCount(buttons)
      await expect(page.getByRole('link', { name: 'Start free' }), path).toHaveCount(0)
    }
    await page.getByRole('link', { name: 'Open Library' }).click()
    await expect(page).toHaveURL(/\/library$/)
  })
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

test('a public page keeps its text when the app’s code does not load, and can be reloaded', async ({
  page,
}) => {
  const code = '**/assets/ContentRoutes-*.js'
  await page.route(code, (route) => route.abort())
  for (const [path, text] of [
    ['/openings/kings-gambit', 'King’s Gambit'],
    ['/quiz/silmans-complete-endgame-course', 'Silman’s Complete Endgame Course'],
  ]) {
    await page.goto(path)
    // The page reloads by itself once (lib/chunkReload), and then offers it.
    await expect(page.getByText('Part of this page didn’t load')).toBeVisible()
    // Past the 4 seconds after which the text used to go.
    await page.waitForTimeout(4500)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(text)
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  }
  await page.unroute(code)
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.locator('#prerendered')).toHaveCount(0)
  await expect(page.getByText('Part of this page didn’t load')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('the landing page’s text comes back when its demos’ code does not load', async ({ page }) => {
  await page.route('**/assets/FeatureDemos-*.js', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByText('Part of this page didn’t load')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Play through your chess books',
  )
  await expect(page.getByText('Something went wrong')).toHaveCount(0)
})

test('an app screen whose code does not load shows the error, never a public page', async ({
  page,
}) => {
  await page.route('**/assets/AuthScreen-*.js', (route) => route.abort())
  await page.goto('/library')
  await expect(page.getByRole('alert')).toContainText('Something went wrong')
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
  await expect(page.locator('#prerendered')).toHaveCount(0)
})
