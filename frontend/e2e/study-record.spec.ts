// SPDX-License-Identifier: GPL-3.0-or-later
// The study record: streak, daily goal and badges (src/lib/study.ts).
import { expect, test, type Page } from '@playwright/test'

/** The sample lesson to its end, with Guess the move off. */
async function playSampleThrough(page: Page) {
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  if (await summary.isVisible()) await summary.click()
  await page.getByRole('button', { name: 'End of line (End)' }).filter({ visible: true }).click()
  await expect(page.getByTestId('lesson-end')).toBeVisible()
}

async function skipFirstRunTour(page: Page) {
  const tour = page.getByTestId('first-run-tour')
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
  if (await tour.isVisible()) await tour.getByRole('button', { name: 'Skip' }).click()
}

test('a lesson played through counts toward today, and shows in the library', async ({ page }) => {
  await playSampleThrough(page)
  const line = page.getByTestId('study-end-line')
  await expect(line).toContainText('Today’s goal is done: 1 of 1 lesson.')
  await expect(line.getByTestId('new-badge')).toContainText('First lesson')

  // The badge opens the badges sheet.
  await line.getByTestId('new-badge').click()
  const sheet = page.getByTestId('badges-dialog').filter({ visible: true })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId('badge-first-lesson')).toHaveAttribute('data-earned', 'yes')
  await expect(sheet.getByTestId('badge-sharp-eye')).toHaveAttribute('data-earned', 'no')
  await page.keyboard.press('Escape')

  await page.goto('/library')
  await skipFirstRunTour(page)
  const study = page.getByTestId('study-summary')
  await expect(study.getByTestId('study-streak')).toHaveText('1')
  await expect(study).toContainText('1 day of study')
  await expect(study.getByTestId('study-goal')).toContainText('Today’s goal is done')
  await expect(study.getByTestId('open-badges')).toContainText('1 of 11 badges')

  // A bigger goal, kept after a reload.
  await study.getByRole('button', { name: 'Daily goal' }).click()
  await page.getByRole('group', { name: 'Daily goal' }).getByText('3', { exact: true }).click()
  await expect(study.getByTestId('study-goal')).toContainText('1 of 3 lessons')
  await page.reload()
  await expect(page.getByTestId('study-goal')).toContainText('1 of 3 lessons')
})

test('streak, goal and badges can be hidden, and come back from the account page', async ({
  page,
}) => {
  await playSampleThrough(page)
  await expect(page.getByTestId('study-end-line')).toBeVisible()
  await page.goto('/library')
  await skipFirstRunTour(page)
  const study = page.getByTestId('study-summary')
  await study.getByRole('button', { name: 'Daily goal' }).click()
  await page.getByRole('button', { name: 'Hide streak, goal and badges' }).click()
  await expect(study).toHaveCount(0)

  // Hidden on the end card too.
  await playSampleThrough(page)
  await page.waitForTimeout(300)
  await expect(page.getByTestId('study-end-line')).toHaveCount(0)

  await page.goto('/account')
  await page.getByLabel('Show streak, daily goal and badges').check()
  await page.goto('/library')
  await skipFirstRunTour(page)
  await expect(page.getByTestId('study-summary')).toBeVisible()
})

test('a round of Retry mistakes earns Second chance', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('button', { name: 'Show the move' }).click()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  if (await summary.isVisible()) await summary.click()
  await page.getByRole('button', { name: 'End of line (End)' }).filter({ visible: true }).click()
  await expect(page.getByTestId('study-end-line').getByTestId('new-badge')).toContainText(
    'First lesson',
  )
  await page.getByRole('button', { name: 'Retry 1 mistake' }).click()
  await page.getByRole('button', { name: 'Show the move' }).click()
  // Back to the end by itself a moment later.
  await expect(page.getByTestId('retry-bar')).toBeHidden()
  await expect(page.getByTestId('study-end-line').getByTestId('new-badge')).toHaveText([
    /First lesson/,
    /Second chance/,
  ])
})

test.describe('without an account', () => {
  test.use({
    storageState: 'e2e/fixtures/signed-out.json',
    // Days are the reader's own: far from UTC, "yesterday" is another date than on the server.
    timezoneId: 'Pacific/Kiritimati',
  })

  test('the record stays in the browser and the streak counts local days', async ({ page }) => {
    await page.goto('/free-books')
    // Studied on the two days before today, by this browser's clock.
    await page.evaluate(() => {
      const key = (n: number) => {
        const d = new Date()
        d.setHours(12)
        d.setDate(d.getDate() - n)
        const p = (x: number) => String(x).padStart(2, '0')
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
      }
      const days = {
        [key(2)]: { lessons: ['game-a'], found: 0, retries: 0 },
        [key(1)]: { lessons: ['game-b'], found: 0, retries: 0 },
      }
      localStorage.setItem(
        'pcb-study:guest',
        JSON.stringify({ v: 1, days, badges: { 'first-lesson': key(2) } }),
      )
    })
    await playSampleThrough(page)
    const line = page.getByTestId('study-end-line')
    await expect(line).toContainText('3 days in a row.')
    await expect(line.getByTestId('new-badge')).toContainText('Three days')

    // The free book's page shows the record to a visitor who has one.
    await page.goto('/free-books/chess-fundamentals')
    const study = page.getByTestId('study-summary')
    await expect(study.getByTestId('study-streak')).toHaveText('3')
    await expect(study.getByTestId('study-week').locator('li')).toHaveCount(7)
  })

  test('a free book’s page shows nothing to a visitor with no record', async ({ page }) => {
    await page.goto('/free-books/chess-fundamentals')
    await expect(page.getByRole('heading', { name: 'Chess Fundamentals', level: 1 })).toBeVisible()
    await expect(page.getByTestId('study-summary')).toHaveCount(0)
  })
})
