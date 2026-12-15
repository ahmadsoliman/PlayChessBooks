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

test('Retry mistakes asks each missed move again, then returns to the end', async ({ page }) => {
  await page.goto('/lesson/sample')
  const end = page.getByTestId('lesson-end')
  // Two misses: the first two moves to find are shown, the rest are read with guessing off.
  await page.getByRole('button', { name: 'Show the move' }).click()
  await page.getByRole('button', { name: 'Show the move' }).click()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  if (await summary.isVisible()) await summary.click()
  await page.getByRole('button', { name: 'End of line (End)' }).filter({ visible: true }).click()
  await expect(end).toBeVisible()
  // Retry turns guessing back on for the moves to find.
  await page.getByRole('button', { name: 'Retry 2 mistakes' }).click()
  await expect(end).toBeHidden()
  const bar = page.getByTestId('retry-bar')
  await expect(bar.getByTestId('retry-count')).toHaveText('1 of 2')
  await expect(page.getByText('Your guess:')).toBeVisible()
  await page.getByRole('button', { name: 'Show the move' }).click()
  // On to the next mistake by itself.
  await expect(bar.getByTestId('retry-count')).toHaveText('2 of 2')
  await expect(page.getByText('Your guess:')).toBeVisible()
  await page.getByRole('button', { name: 'Show the move' }).click()
  await bar.getByRole('button', { name: 'Back to the end →' }).click()
  await expect(bar).toBeHidden()
  await expect(end).toBeVisible()
  await expect(end.getByRole('button', { name: 'Play it out vs the computer' })).toBeVisible()
  // Guess the move is back off, as it was before the retry.
  if (await summary.isVisible()) await summary.click()
  await expect(page.getByLabel('Guess the move as').filter({ visible: true })).not.toBeChecked()
})
