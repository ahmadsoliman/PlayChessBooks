// SPDX-License-Identifier: GPL-3.0-or-later
// A long lesson whose comments name moves before the game plays them: the game's moves are the
// main line, and "Hide side lines" leaves them alone in the text.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const lesson = JSON.parse(
  readFileSync(new URL('../src/fixtures/repeated-move.lesson.json', import.meta.url), 'utf8'),
)

async function open(page: Page) {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: lesson.startFen, lowConfidence: [], flipped: false, sideKnown: true },
    }),
  )
  await page.route('**/api/v1/extract', (route) =>
    route.fulfill({ status: 202, json: { jobId: 'job1' } }),
  )
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'done', lesson: { ...lesson, id: 'long1' } } }),
  )
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  await page.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/long1/)
  await expect(page.getByTestId('board')).toBeVisible()
}

async function options(page: Page) {
  const button = page.getByRole('button', { name: 'Study options' })
  if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) === 'false')
    await button.click()
}

test('Study shows the whole game, and side lines can be hidden', async ({ page }) => {
  await open(page)
  await options(page)
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByLabel('Reveal all text').check()
  const text = page.getByTestId('study-text')
  const hide = page.getByLabel('Hide side lines')
  await expect(hide).not.toBeChecked()

  // The game goes on after White's 6th move, to its last move.
  await expect(text.getByRole('button', { name: /^6\. Qf3/ })).toBeVisible()
  await expect(text.getByRole('button', { name: /Nd5$/ }).last()).toBeVisible()
  const lines = text.locator('[data-variation]')
  await expect(lines).toHaveCount(12)
  await expect(text).toContainText('Two more were tried')

  // From inside a side line: the board goes to the main move beside it.
  await text.getByRole('button', { name: '6. Qh5' }).click()
  await expect(page.locator('[aria-current="step"]')).toHaveText('6. Qh5')
  await options(page)
  await hide.check()
  await expect(lines).toHaveCount(0)
  await expect(page.locator('[aria-current="step"]')).toHaveText(/6\. Qf3/)
  await expect(text).not.toContainText('Two more were tried')
  await expect(text).toContainText('The knight had to go.')
  // No choice of lines before White's 6th move either.
  await page.getByRole('button', { name: 'Previous move (←)' }).click()
  await expect(page.getByTestId('fork-card')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Enter variation (↓)' })).toBeDisabled()

  // Explore has the same switch, and the choice is kept.
  await page.reload()
  await page.getByRole('tab', { name: 'Explore' }).click()
  const tree = page.getByTestId('move-tree')
  await expect(tree).toContainText('Qf3')
  await expect(tree).not.toContainText('Qh5')
  await page.getByLabel('Hide side lines').uncheck()
  await expect(tree).toContainText('Qh5')
})

test('The end of the lesson offers hidden side lines, only while they are hidden', async ({
  page,
}) => {
  await open(page)
  await options(page)
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByLabel('Hide side lines').check()
  const end = page.getByTestId('lesson-end')
  const show = end.getByRole('button', { name: 'Show side lines' })
  await expect(show).toHaveCount(0)
  await page.getByRole('button', { name: 'End of line (End)' }).filter({ visible: true }).click()
  const lines = page.getByTestId('study-text').locator('[data-variation]')
  await expect(end).toBeVisible()
  await expect(lines).toHaveCount(0)

  await show.click()
  await expect(lines).toHaveCount(12)
  await expect(end).toBeVisible()
  await expect(show).toHaveCount(0)
  await options(page)
  await expect(page.getByLabel('Hide side lines')).not.toBeChecked()
})
