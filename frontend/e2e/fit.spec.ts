// SPDX-License-Identifier: GPL-3.0-or-later
// The lesson page fits the window exactly: no scrolling of the page itself, the board and its
// controls in view.
import { expect, test, type Page } from '@playwright/test'

async function expectFits(page: Page) {
  await expect(page.getByTestId('board')).toBeVisible()
  await page.waitForTimeout(400) // the board's size settles after the layout
  const height = page.viewportSize()!.height
  const scroll = Math.max(
    await page.locator('html').evaluate((el) => el.scrollHeight),
    await page.locator('body').evaluate((el) => el.scrollHeight),
  )
  expect(scroll).toBeLessThanOrEqual(height)
  const board = (await page.getByTestId('board').boundingBox())!
  expect(board.y + board.height).toBeLessThanOrEqual(height)
  const next = (await page.getByRole('button', { name: 'Next move (→)' }).boundingBox())!
  expect(next.y + next.height).toBeLessThanOrEqual(height)
  return board
}

for (const [width, height] of [
  [1440, 900],
  [1280, 720],
  [1920, 1080],
]) {
  test(`the lesson page fits a ${width}x${height} window`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'window sizes are set on the desktop project')
    await page.setViewportSize({ width, height })
    for (const mode of ['study', 'explore']) {
      await page.goto(`/lesson/sample?mode=${mode}`)
      const board = await expectFits(page)
      // The board still takes most of the height.
      expect(board.height).toBeGreaterThan(height * 0.6)
    }
  })
}

test('the lesson page fits a phone screen', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'phones only')
  for (const mode of ['study', 'explore']) {
    await page.goto(`/lesson/sample?mode=${mode}`)
    await expectFits(page)
  }
})
