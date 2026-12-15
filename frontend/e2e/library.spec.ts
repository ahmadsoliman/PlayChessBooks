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

test('the phone Menu dropdown stays on screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the Menu button is phone only')
  await page.goto('/library')
  await page.getByText('Menu', { exact: true }).click()
  // The menu is moved into view by the details' toggle event, which fires after the click.
  const menu = page.locator('[data-menu]')
  await expect.poll(async () => (await menu.boundingBox())!.x).toBeGreaterThanOrEqual(0)
  const box = (await menu.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
})
