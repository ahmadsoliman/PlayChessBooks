// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

// Hovering a move shows a small board with the position after it. Mouse only.
test.skip(({ isMobile }) => isMobile, 'a phone has no hover')

const AFTER_KE7 = '8/4k3/8/3b1P1K/7P/6P1/8/8'

test('hovering a move in the text, the tree, and the engine lines shows the board after it', async ({
  page,
}) => {
  await page.goto('/lesson/sample?mode=explore')
  const preview = page.getByTestId('move-preview')
  const ke7 = page.getByTestId('move-tree').getByRole('button', { name: '1... Ke7' })
  await ke7.hover()
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('data-fen', new RegExp(`^${AFTER_KE7} w`))
  // Below the pointer, and the board isn't moved by hovering.
  const chip = (await ke7.boundingBox())!
  expect((await preview.boundingBox())!.y).toBeGreaterThan(chip.y)
  await expect(page.locator('[aria-current="step"]')).toHaveCount(0)

  // Off the move, it goes; a click hides it too.
  await page.getByRole('heading', { name: 'Nakamura – Hillarp Persson' }).hover()
  await expect(preview).toBeHidden()

  // Study text, once reached.
  await page.getByRole('tab', { name: 'Study' }).click()
  await page.getByRole('button', { name: 'Show the move' }).click()
  await page.getByTestId('study-text').getByRole('button', { name: '1... Ke7' }).hover()
  await expect(preview).toHaveAttribute('data-fen', new RegExp(`^${AFTER_KE7} w`))
  await page.getByTestId('study-text').getByRole('button', { name: '1... Ke7' }).click()
  await expect(preview).toBeHidden()

  // Engine lines: each move on its own.
  await page.keyboard.press('e')
  const pv = page.getByTestId('engine-pv').first().locator('span')
  await expect(pv.nth(1)).toBeVisible({ timeout: 20_000 })
  await pv.first().hover()
  await expect(preview).toBeVisible()
  const first = await preview.getAttribute('data-fen')
  await pv.nth(1).hover()
  await expect(preview).not.toHaveAttribute('data-fen', first!)
})

test('hovering a game move in Play vs computer shows the board after it', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('tab', { name: 'Play vs computer' }).click()
  await page.getByRole('radio', { name: 'White' }).check()
  await page.getByLabel('Computer strength').fill('0')
  await page.getByRole('button', { name: 'Start game' }).click()
  const move = page.getByRole('list', { name: 'Game moves' }).locator('li').first()
  await expect(move).toBeVisible({ timeout: 15_000 })
  await move.hover()
  const preview = page.getByTestId('move-preview')
  await expect(preview).toBeVisible()
  // The computer played Black's first move from the start position.
  await expect(preview).toHaveAttribute('data-fen', / w /)
})
