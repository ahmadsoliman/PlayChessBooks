// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test("Play it out starts the game from the lesson's first position", async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  // At the end the black bishop is gone; the first position has it.
  await expect(page.getByTestId('board').locator('piece.black.bishop')).toHaveCount(0)
  await page
    .getByTestId('lesson-end')
    .getByRole('button', { name: 'Play it out vs the computer' })
    .click()
  await expect(page.getByTestId('play-setup')).toBeVisible()
  await expect(page.getByTestId('board').locator('piece.black.bishop')).toHaveCount(1)
})

test('the shortcuts button sits in the header, next to the theme switch', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('button', { name: 'Shortcuts and sound (?)' }).click()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Lesson menu').click()
  await expect(page.getByRole('button', { name: /Shortcuts and sound/ })).toHaveCount(1)
})
