// SPDX-License-Identifier: GPL-3.0-or-later
// The move review's side to move and "Read the text again" (mocked /extract and /reread).
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/review/${name}.json`, import.meta.url), 'utf8'))
const wrongTurn = load('wrong-turn')
const rightTurn = load('right-turn')
const misread = load('misread-turn')

/** Import a page whose reading is `first`; a second reading answers `again`. */
async function openReview(page: Page, first: unknown, again: unknown) {
  const extracts: string[] = []
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: wrongTurn.startFen, lowConfidence: [], flipped: false, sideKnown: false },
    }),
  )
  await page.route('**/api/v1/extract', (route) => {
    extracts.push(route.request().postData() ?? '')
    return route.fulfill({ status: 202, json: { jobId: `job${extracts.length}` } })
  })
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'done', lesson: first } }),
  )
  await page.route('**/api/v1/jobs/job2', (route) => route.fulfill({ json: again }))
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  await page.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page.getByRole('heading', { name: 'Check the moves' })).toBeVisible()
  return extracts
}

test('the other side is suggested, and switching checks every move again', async ({ page }) => {
  await openReview(page, wrongTurn, {})
  const sent: string[] = []
  await page.route('**/api/v1/reread', (route) => {
    sent.push(route.request().postData() ?? '')
    const black = JSON.parse(sent.at(-1)!).startFen.includes(' b ')
    return route.fulfill({ json: { lesson: black ? rightTurn : wrongTurn } })
  })
  await expect(page.getByRole('radio', { name: 'White' })).toBeChecked()
  await expect(page.getByTestId('turn-suggestion')).toContainText('they start with 12...Bf3')
  await page.getByRole('button', { name: 'Switch to Black' }).click()
  await expect(page.getByTestId('review-left')).toHaveText('✓ All moves read')
  await expect(page.getByRole('radio', { name: 'Black' })).toBeChecked()
  await expect(page.getByTestId('turn-suggestion')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Black to move.')
  expect(JSON.parse(sent[0]).startFen.split(' ')[1]).toBe('b')

  // By hand, the other way round; and Undo.
  await page.getByRole('radio', { name: 'White' }).click()
  await expect(page.getByTestId('turn-suggestion')).toBeVisible()
  await page.getByRole('button', { name: '↶ Undo' }).click()
  await expect(page.getByRole('radio', { name: 'Black' })).toBeChecked()
})

test('the page is read again once, then the button is gone', async ({ page }) => {
  const extracts = await openReview(page, misread, { status: 'done', lesson: rightTurn })
  await expect(page.getByTestId('turn-switched')).toContainText('Set to Black')
  await page.getByTestId('review-reread').click()
  await expect(page.getByTestId('review-left')).toHaveText('✓ All moves read')
  await expect(page.getByRole('status')).toContainText('every move on it is read now')
  await expect(page.getByTestId('review-reread')).toHaveCount(0)
  expect(extracts).toHaveLength(2)
  expect(extracts[0]).not.toContain('rereadOf')
  expect(extracts[1]).toContain('rereadOf')
  expect(extracts[1]).toContain('turn1')
  // The first reading is one Undo away, but the page can't be read a third time.
  await page.getByRole('button', { name: '↶ Undo' }).click()
  await expect(page.getByTestId('review-left')).toHaveText('1 to check')
  await expect(page.getByTestId('review-reread')).toHaveCount(0)
})

test('a page the server has already read again hides the button', async ({ page }) => {
  await openReview(page, misread, {
    status: 'error',
    error: { code: 'REREAD_USED', message: 'This page was already read again.', detail: {} },
  })
  await page.getByTestId('review-reread').click()
  await expect(page.getByRole('status')).toContainText('already read again')
  await expect(page.getByTestId('review-reread')).toHaveCount(0)
  await expect(page.getByTestId('review-left')).toHaveText('1 to check')
})
