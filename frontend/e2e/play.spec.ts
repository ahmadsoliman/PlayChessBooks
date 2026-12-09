// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'

/** Click a square by file (0-7) and rank (1-8), for a board with White at the bottom. */
async function clickSquare(page: Page, square: string, orientation: 'white' | 'black' = 'white') {
  const box = (await page.locator('cg-board').boundingBox())!
  let file = square.charCodeAt(0) - 97
  let rank = Number(square[1])
  if (orientation === 'black') {
    file = 7 - file
    rank = 9 - rank
  }
  await page.mouse.click(
    box.x + (file + 0.5) * (box.width / 8),
    box.y + (8 - rank + 0.5) * (box.height / 8),
  )
}

test('engine shows an evaluation and lines', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('button', { name: 'Engine on (E)' }).click()
  await expect(page.getByTestId('eval-bar')).toBeVisible()
  await expect(page.getByTestId('engine-lines')).toContainText('depth', { timeout: 20_000 })
  await expect(page.getByTestId('engine-lines').locator('div.truncate')).toHaveCount(2)
})

test('play the position against the computer as Black', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('tab', { name: 'Play vs computer' }).click()
  await expect(page.getByTestId('play-setup')).toContainText('Black is to move')
  await page.getByLabel('Computer strength').fill('0')
  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(page.getByText('Your move.')).toBeVisible()

  // Board is oriented for Black now.
  await clickSquare(page, 'd7', 'black')
  await clickSquare(page, 'e7', 'black')
  const moves = page.getByRole('list', { name: 'Game moves' })
  await expect(moves).toContainText('Ke7')
  await expect(moves).toContainText('📖') // still the book move
  // The computer replies.
  await expect(moves.locator('li')).toHaveCount(2, { timeout: 15_000 })
  await expect(page.getByText('Your move.')).toBeVisible()

  await page.getByRole('button', { name: 'Take back' }).click()
  await expect(moves.locator('li')).toHaveCount(0)

  await page.getByRole('button', { name: 'Resign' }).click()
  await expect(page.getByTestId('end-card')).toContainText('1-0')
  await expect(page.getByRole('button', { name: 'Switch sides' })).toBeVisible()
})

test('computer moves first when it has the move', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('tab', { name: 'Play vs computer' }).click()
  await page.getByRole('radio', { name: 'White' }).check()
  await page.getByLabel('Computer strength').fill('0')
  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(page.getByRole('list', { name: 'Game moves' }).locator('li')).toHaveCount(1, {
    timeout: 15_000,
  })
  await expect(page.getByText('Your move.')).toBeVisible()
})
