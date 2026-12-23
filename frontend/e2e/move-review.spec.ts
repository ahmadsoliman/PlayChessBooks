// SPDX-License-Identifier: GPL-3.0-or-later
// A page with a misread move opens the move review before the lesson: fix the move in place,
// the text is read again (mocked /reread) and the lesson starts with every move read.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/review/${name}.json`, import.meta.url), 'utf8'))
const misread = load('misread')
const oneFixed = load('one-fixed')
const fixed = load('fixed')

test('fix misread moves in the move review, then start the lesson', async ({ page }) => {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: misread.startFen, lowConfidence: [], flipped: false, sideKnown: true },
    }),
  )
  await page.route('**/api/v1/extract', (route) =>
    route.fulfill({ status: 202, json: { jobId: 'job1' } }),
  )
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'done', lesson: misread } }),
  )
  const sent: string[] = []
  await page.route('**/api/v1/reread', (route) => {
    const body = route.request().postData() ?? ''
    sent.push(body)
    return route.fulfill({ json: { lesson: sent.length === 1 ? oneFixed : fixed } })
  })

  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  await page.getByRole('button', { name: 'Looks right, read the text' }).click()

  await expect(page).toHaveURL(/\/lesson\/review1\/review/)
  await expect(page.getByRole('heading', { name: 'Check the moves' })).toBeVisible()
  await expect(page.getByTestId('review-left')).toHaveText('1 to check')
  await expect(page.getByTestId('review-image')).toBeVisible()
  await expect(page.getByRole('heading', { name: "Couldn't play 3.g5" })).toBeVisible()

  // An illegal typed move is caught before anything is sent.
  await page.getByTestId('review-input').fill('Kh8')
  await page.getByRole('button', { name: 'Fix', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('isn’t a legal move here')
  expect(sent).toHaveLength(0)

  // Fixed in place: the move's text changes and the whole page is read again.
  await page.getByTestId('review-input').fill('g4')
  await page.getByRole('button', { name: 'Fix', exact: true }).click()
  await expect.poll(() => sent.length).toBe(1)
  expect(
    JSON.parse(sent[0])
      .paragraphs.flat()
      .map((r: { text: string }) => r.text)
      .join(''),
  ).toContain('3 g4')
  await expect(page.getByRole('status')).toContainText('more moves read')
  await expect(page.getByRole('heading', { name: "Couldn't play 7.g6" })).toBeVisible()

  await page.getByTestId('review-input').fill('g5')
  await page.getByRole('button', { name: 'Fix', exact: true }).click()
  await expect(page.getByTestId('review-left')).toHaveText('✓ All moves read')
  await page.getByTestId('review-start').click()
  await expect(page).toHaveURL(/\/lesson\/review1\?mode=study/)
  await expect(page.getByTestId('reading-notes')).toHaveCount(0)
})

test('an edited paragraph is saved and its moves checked again', async ({ page }) => {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: misread.startFen, lowConfidence: [], flipped: false, sideKnown: true },
    }),
  )
  await page.route('**/api/v1/extract', (route) =>
    route.fulfill({ status: 202, json: { jobId: 'job1' } }),
  )
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'done', lesson: misread } }),
  )
  const sent: string[] = []
  await page.route('**/api/v1/reread', (route) => {
    sent.push(route.request().postData() ?? '')
    // The first check fails: the edit must be kept all the same.
    return sent.length === 1
      ? route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'The server is busy.' } },
        })
      : route.fulfill({ json: { lesson: oneFixed } })
  })

  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  await page.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page.getByRole('heading', { name: "Couldn't play 3.g5" })).toBeVisible()

  // The user's own text for the whole paragraph is what gets sent, not the text as read.
  await page.getByRole('button', { name: '✎ Edit the paragraph' }).click()
  const box = page.getByTestId('review-paragraph')
  await box.fill((await box.inputValue()).replace('3 g5', '3 g4') + ' My own note.')
  await expect(page.getByRole('button', { name: 'Read it again' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Recheck moves' }).click()
  await expect(page.getByRole('status')).toBeVisible()
  expect(sent).toHaveLength(1)
  const text = JSON.parse(sent[0])
    .paragraphs.flat()
    .map((r: { text: string }) => r.text)
    .join('')
  expect(text).toContain('3 g4')
  expect(text).toContain('My own note.')
  await expect(page.getByRole('status')).toContainText(
    'Your paragraph is saved, but its moves couldn’t be checked: The server is busy.',
  )
  const readText = page.getByRole('region', { name: 'The text as read' })
  await expect(readText).toContainText('3 g4 Bf3 4 h5 Kg7! My own note.')
  // Saved in the library, not only on screen.
  await page.reload()
  await expect(readText).toContainText('3 g4 Bf3 4 h5 Kg7! My own note.')

  // Checked again: the editor opens with the saved text, not the text as first read.
  await page.getByRole('button', { name: 'Edit paragraph 10' }).click()
  await expect(box).toHaveValue('**2...Kf7 3 g4 Bf3 4 h5 Kg7!** My own note.')
  await page.getByRole('button', { name: 'Recheck moves' }).click()
  await expect(page.getByRole('status')).toContainText('Your paragraph is saved. 39 more')
  expect(sent).toHaveLength(2)
  expect(sent[1]).toContain('My own note.')
  await expect(page.getByRole('heading', { name: "Couldn't play 7.g6" })).toBeVisible()
})
