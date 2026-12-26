// SPDX-License-Identifier: GPL-3.0-or-later
// The author's introduction: its text and side lines come before the first move, and the move
// played before the diagram is marked, not put in the tree.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const lesson = JSON.parse(
  readFileSync(new URL('../src/fixtures/intro-line.lesson.json', import.meta.url), 'utf8'),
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
    route.fulfill({ json: { status: 'done', lesson: { ...lesson, id: 'intro1' } } }),
  )
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  await page.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/intro1/)
  await expect(page.getByTestId('board')).toBeVisible()
}

test('the introduction and its side lines come before the first move', async ({ page }) => {
  await open(page)
  const text = page.getByTestId('study-text')
  await expect(page.getByTestId('last-move')).toHaveText('Last move played: 12. Qe1')
  await expect(page.getByTestId('board').locator('square.last-move')).toHaveCount(1)
  await expect(text).not.toContainText('Qxh4')

  await page.getByRole('button', { name: "Read the author's intro" }).click()
  const intro = page.getByRole('region', { name: "Author's introduction" })
  await expect(intro).toContainText('who had just played 12.Qe1, expected 12... Qxh4')
  await expect(intro).toContainText('Black saw further:')
  await expect(text).not.toContainText('Bf3')

  // The side line can be played through without giving the first move away.
  await intro.getByRole('button', { name: '13. f4' }).click()
  await expect(page.locator('[aria-current="step"]')).toHaveText('13. f4')
  await expect(text).not.toContainText('Bf3')
})
