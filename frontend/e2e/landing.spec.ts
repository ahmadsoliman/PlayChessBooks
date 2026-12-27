// SPDX-License-Identifier: GPL-3.0-or-later
// Landing page (PRD §23).
import { expect, test, type Page } from '@playwright/test'

test('landing page explains the app and its calls to action open the app', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Play through your chess books.')
  await expect(page.getByLabel('Book text')).toContainText('Black must hurry.')

  // The hero animation moves on by itself, and can be paused.
  const hero = page.getByTestId('hero-demo')
  // It plays only while on screen; on a short phone screen it starts below the fold.
  await hero.scrollIntoViewIfNeeded()
  await expect(hero).not.toHaveAttribute('data-frame', '0', { timeout: 5000 })
  await page.getByRole('button', { name: 'Pause animation' }).click()
  const frame = await hero.getAttribute('data-frame')
  await page.waitForTimeout(2500)
  await expect(hero).toHaveAttribute('data-frame', frame!)
  await page.getByRole('button', { name: 'Play animation' }).click()

  await page.getByRole('link', { name: 'Try the sample lesson' }).first().click()
  await expect(page).toHaveURL(/\/sample(\?|$)/)
  await expect(page.getByRole('heading', { name: 'Nakamura – Hillarp Persson' })).toBeVisible()

  await page.goto('/')
  await page.getByRole('link', { name: 'Upload a book page' }).first().click()
  await expect(page).toHaveURL(/\/import$/)

  await page.goto('/')
  await page.getByRole('link', { name: 'Play the sample position' }).click()
  await expect(page).toHaveURL(/\/sample\?.*mode=play/)

  // Signed in, the landing page links the Library and none of the other tools (PRD §25.1).
  await page.goto('/')
  await page.getByRole('banner').getByRole('link', { name: 'Library' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await page.goto('/')
  await expect(page.getByRole('link', { name: /Set up a position/ })).toHaveCount(0)
  await expect(page.getByRole('banner').getByText('Menu')).toHaveCount(0)
})

test('reduced motion shows the final frames and no pause button', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const hero = page.getByTestId('hero-demo')
  // The jump to the final frame happens once the page has started; wait for it before reading.
  await expect.poll(async () => Number(await hero.getAttribute('data-frame'))).toBeGreaterThan(10)
  const last = await hero.getAttribute('data-frame')
  await page.waitForTimeout(2500)
  await expect(hero).toHaveAttribute('data-frame', last!)
  expect(Number(last)).toBeGreaterThan(10)
  await expect(page.getByRole('button', { name: /animation/ })).toHaveCount(0)
  await expect(page.getByTestId('editor-demo')).toContainText('Legal, Black to move.')
})

test('landing page fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  const width = await page.locator('html').evaluate((el) => el.scrollWidth)
  expect(width).toBeLessThanOrEqual(360)
})

/** The demos load after the first screen and are taller than the space kept for them, so on a
 * phone everything below moves down. Wait for them before clicking there: a link that moves
 * between press and release gets no click. */
const demosLoaded = (page: Page) => expect(page.getByTestId('game-demo')).toBeVisible()

test('landing page links the famous games, quiz, books and openings', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Play a famous game' }).click()
  await expect(page).toHaveURL(/\/games$/)

  await page.goto('/')
  const demo = page.getByTestId('game-demo')
  await demo.scrollIntoViewIfNeeded()
  await expect(demo).not.toHaveAttribute('data-frame', '0', { timeout: 5000 })
  await page.getByRole('link', { name: 'Morphy’s Opera Game' }).click()
  await expect(page).toHaveURL(/\/games\/opera-game$/)

  await page.goto('/')
  await demosLoaded(page)
  await page.getByRole('link', { name: /Which classic fits your style/ }).click()
  await expect(page).toHaveURL(/\/quiz$/)

  await page.goto('/')
  await demosLoaded(page)
  await page.getByRole('link', { name: 'club players' }).click()
  await expect(page).toHaveURL(/\/best-chess-books\/club-players$/)
})
