// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'

const current = (page: Page) => page.locator('[aria-current="step"]')

/** Guess the move is on by default: turn it off to step through the moves. */
async function guessOff(page: Page) {
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
}

async function saveSample(page: Page) {
  await page.goto('/lesson/sample?mode=explore')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Save to library' }).click()
  await expect(page).toHaveURL(/\/lesson\/(?!sample)[\w-]+/)
}

test('a lesson opens where it was left, and the library offers to continue it', async ({
  page,
}) => {
  await saveSample(page)
  await guessOff(page)
  const next = page.getByRole('button', { name: 'Next move (→)' })
  await next.click()
  await next.click()
  await expect(current(page)).toHaveText('2. Kg5?')
  await page.waitForTimeout(600) // the position is saved shortly after it changes

  await page.goto('/library')
  await page.getByRole('link', { name: /^Continue:/ }).click()
  await expect(current(page)).toHaveText('2. Kg5?')
})

test('search finds lessons by player', async ({ page }) => {
  await saveSample(page)
  await page.goto('/library')
  const search = page.getByRole('searchbox', { name: 'Search lessons' })
  await search.fill('hillarp')
  await expect(page.getByText('Nakamura – Hillarp Persson').first()).toBeVisible()
  await search.fill('carlsen')
  await expect(page.getByText('No lessons match “carlsen”.')).toBeVisible()
})

test('a share link opens the moves without the book text', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'reads the clipboard, which only Chromium allows here')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/lesson/sample?mode=explore')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: /Copy share link/ }).click()
  await expect(page.getByRole('button', { name: /Link copied/ })).toBeVisible()
  const link = (await page.evaluate('navigator.clipboard.readText()')) as string
  expect(link).toMatch(/\/lesson\/shared#[\w-]+$/)

  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Nakamura – Hillarp Persson' })).toBeVisible()
  await guessOff(page)
  await page.getByRole('button', { name: 'Next move (→)' }).click()
  await expect(current(page)).toHaveText('1... Ke7')
  await expect(page.getByText('Bishop against three connected pawns')).toHaveCount(0)
  await page.getByLabel('Lesson menu').click()
  await expect(page.getByRole('button', { name: 'Save to library' })).toBeVisible()
})

test('the Tools menu stays on screen', async ({ page }) => {
  await page.goto('/library')
  await page.getByTestId('tools-menu').getByText('Tools').click()
  // The menu is moved into view by the details' toggle event, which fires after the click.
  const menu = page.locator('[data-menu]')
  await expect.poll(async () => (await menu.boundingBox())!.x).toBeGreaterThanOrEqual(0)
  const box = (await menu.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
})

const TITLE = 'Nakamura – Hillarp Persson'

test('a lesson can be marked done by hand, and done lessons hidden', async ({ page }) => {
  await saveSample(page)
  await page.goto('/library')
  const card = page.getByRole('listitem', { name: TITLE })
  await card.getByText('More', { exact: true }).click()
  await card.getByRole('button', { name: 'Mark as done' }).click()
  await expect(card.getByTestId('progress-pill')).toHaveText('✓ Done')

  // Hidden, but still counted in its group, and said to be hidden. Remembered after a reload.
  const hide = page.getByRole('checkbox', { name: 'Hide done' })
  await hide.check()
  await expect(card).toHaveCount(0)
  await expect(page.getByTestId('done-hidden')).toHaveText('1 done lesson hidden')
  await page.waitForTimeout(500) // let the choice reach the settings before reloading
  await page.reload()
  await expect(hide).toBeChecked()
  await expect(page.getByTestId('done-hidden')).toBeVisible()
  await expect(card).toHaveCount(0)

  await hide.uncheck()
  await card.getByText('More', { exact: true }).click()
  await card.getByRole('button', { name: 'Mark as not done' }).click()
  await expect(card.getByTestId('progress-pill')).toHaveText('Started')
})

test('a click on the lesson’s name renames it', async ({ page }) => {
  // The sample isn't in the library: no saved name to change.
  await page.goto('/lesson/sample')
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toHaveText(TITLE)
  await expect(heading.getByRole('button')).toHaveCount(0)

  await saveSample(page)
  await heading.getByRole('button', { name: TITLE }).click()
  const field = page.getByRole('textbox', { name: 'Lesson title' })
  await field.fill('Not this one')
  await field.press('Escape')
  await expect(heading).toHaveText(TITLE)

  await heading.getByRole('button').click()
  await field.fill('Bishop endgame')
  await field.press('Enter')
  await expect(heading).toHaveText('Bishop endgame')

  // Saved: the library shows it, and so does the lesson after a reload.
  await page.getByRole('link', { name: 'Library', exact: true }).click()
  const card = page.getByRole('listitem', { name: 'Bishop endgame' })
  await card.getByRole('link', { name: 'Bishop endgame' }).click()
  await expect(heading).toHaveText('Bishop endgame')
  await page.reload()
  await expect(heading).toHaveText('Bishop endgame')
})

test('the lesson menu closes on a click outside it, and on Escape', async ({ page }) => {
  await page.goto('/lesson/sample?mode=explore')
  const board = page.getByTestId('board')
  await expect(board).toBeVisible()
  const menu = page.locator('[data-menu]')
  await page.getByLabel('Lesson menu').click()
  await expect(menu).toBeVisible()
  const box = (await board.boundingBox())!
  await board.click({ position: { x: 10, y: box.height - 10 } })
  await expect(menu).toBeHidden()

  await page.getByLabel('Lesson menu').click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
})
