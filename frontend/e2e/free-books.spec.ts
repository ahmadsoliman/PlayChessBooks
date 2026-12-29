// SPDX-License-Identifier: GPL-3.0-or-later
// The free books: the first lessons for everyone, and the rest, with the book's PDF, for signed-in
// readers. The server (api/src/library.ts) is mocked with what it really has; its own tests check
// that nothing is answered without an account.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const PDF = readFileSync(new URL('./fixtures/book-long.pdf', import.meta.url))
const library = JSON.parse(
  readFileSync(new URL('../../api/library/chess-fundamentals.json', import.meta.url), 'utf8'),
) as { book: Record<string, unknown>; lessons: Record<string, string> }
// Two of its lessons, on the pages of the test PDF.
const BORDERS = {
  'example-15': [[1, 0.1, 0.1, 0.9, 0.45]],
  'example-16': [
    [1, 0.1, 0.5, 0.9, 0.9],
    [2, 0.1, 0.1, 0.9, 0.4],
  ],
}

async function mockLibrary(page: Page) {
  const asked: string[] = []
  await page.route('**/files/v1/library/**', (route) => {
    const path = new URL(route.request().url()).pathname.split('/chess-fundamentals')[1]
    asked.push(path)
    if (path === '/pdf') return route.fulfill({ body: PDF, contentType: 'application/pdf' })
    const lesson = library.lessons[path.replace('/lessons/', '')]
    if (lesson) return route.fulfill({ body: lesson, contentType: 'application/json' })
    return route.fulfill({ json: { ...library.book, pages: 12, borders: BORDERS } })
  })
  return asked
}

async function toTheEnd(page: Page) {
  await expect(page.getByTestId('board')).toBeVisible()
  const options = page.getByText('Study options')
  if (await options.isVisible()) await options.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
}

test.describe('without an account', () => {
  test.use({ storageState: 'e2e/fixtures/signed-out.json' })

  test('the first lessons open, and the next one asks to sign up', async ({ page }) => {
    const asked = await mockLibrary(page)
    await page.goto('/free-books')
    await page
      .getByRole('link', { name: /Chess Fundamentals/ })
      .first()
      .click()
    await expect(page).toHaveURL(/\/free-books\/chess-fundamentals$/)
    await expect(page.getByText('New York: Harcourt, Brace and Company, 1921.')).toBeVisible()
    await expect(page.getByTestId('free-book-access')).toContainText('The first 4 of the 84')
    await expect(page.getByTestId('needs-account')).toHaveCount(80)
    await page.getByRole('link', { name: /^Example 4 / }).click()
    await expect(page).toHaveURL(/\/example-4$/)
    await expect(page.getByTestId('board')).toBeVisible()
    await toTheEnd(page)
    await expect(page.getByTestId('free-book-credit')).toContainText('Capablanca')

    await page.getByRole('button', { name: /^Next lesson: Example 5/ }).click()
    await expect(page.getByTestId('free-lesson-locked')).toContainText('Sign up free')
    await expect(page.getByTestId('board')).toHaveCount(0)
    expect(asked).toEqual([])

    // Signing up opens the lesson that was asked for.
    await page.getByRole('link', { name: 'Sign up free' }).click()
    await expect(page).toHaveURL(/\/signup\?next=/)
    await page.getByLabel('Email').fill('new@example.com')
    await page.getByLabel('Password').fill('long-enough-password')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page).toHaveURL(/\/free-books\/chess-fundamentals\/example-5(\?|$)/)
    await expect(page.getByTestId('board')).toBeVisible()
    expect(asked).toEqual(['/lessons/example-5'])
  })

  test('a lesson that isn’t in the book shows the book', async ({ page }) => {
    await page.goto('/free-books/chess-fundamentals/no-such-lesson')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Chess Fundamentals')
  })
})

test('signed in, a lesson that is only a position shows its text at once', async ({ page }) => {
  await mockLibrary(page)
  await page.goto('/free-books/chess-fundamentals/example-33')
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(page.getByText('Now try it on the board.')).toBeVisible()
  // Back in the book, the lesson is in view, not the top of the page; and nothing is locked.
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page.getByRole('link', { name: /^Example 33/ })).toBeInViewport()
  await expect(page.getByTestId('needs-account')).toHaveCount(0)
  await expect(page.getByText('Read this section').first()).toBeVisible()
})

test('signed in, the PDF opens with a border on every lesson, linked to it', async ({ page }) => {
  await mockLibrary(page)
  await page.goto('/library')
  await page.getByTestId('free-shelf').getByRole('button', { name: 'Open the book' }).click()
  await expect(page).toHaveURL(/\/book\/[0-9a-f-]{36}\?page=1/)
  await expect(page.getByRole('heading', { name: 'Chess Fundamentals' })).toBeVisible()
  const first = page.getByRole('button', { name: 'Lesson on page 1, already a lesson' }).first()
  await expect(first).toBeVisible()
  await first.click()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Open the lesson' })
    .click()
  await expect(page).toHaveURL(/\/free-books\/chess-fundamentals\/example-15\?mode=study&back=/)

  // On to the next border, and back to it in the book.
  await toTheEnd(page)
  await page.getByRole('button', { name: /^Next lesson: Example 16/ }).click()
  await expect(page).toHaveURL(/\/example-16\?mode=study&back=/)
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page).toHaveURL(/\/book\/.*page=1/)
  // The border shows how far the reader got, as for their own lessons.
  await expect(page.getByRole('button', { name: 'Lesson on page 1, lesson done' })).toBeVisible()

  // The library has it like the reader's own books, once.
  await page.goto('/library')
  const home = page.getByTestId('shared-book')
  await expect(home).toHaveCount(1)
  await expect(home).toContainText('12 pages · 2 lessons')
  await home.getByRole('link', { name: /^Open book/ }).click()
  await expect(first).toBeVisible()
})
