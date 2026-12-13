// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('the first-run tour shows on an empty library, and Skip hides it for good', async ({
  page,
}) => {
  await page.goto('/library')
  const tour = page.getByTestId('first-run-tour')
  await expect(tour).toContainText('Bring in a page')
  await tour.getByRole('button', { name: 'Next' }).click()
  await expect(tour).toContainText('Study it move by move')
  await tour.getByRole('button', { name: 'Skip' }).click()
  await expect(tour).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('No lessons yet')).toBeVisible()
  await expect(tour).toHaveCount(0)
})

test('hints, the score at the end, the next step, and progress in the library', async ({
  page,
}) => {
  await page.goto('/lesson/sample?mode=explore')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Save to library' }).click()
  await expect(page).toHaveURL(/\/lesson\/(?!sample)[\w-]+/)
  await page.getByRole('tab', { name: 'Study' }).click()

  // A hint marks the piece to move; H again shows the move.
  await expect(page.getByText('Your guess:')).toBeVisible()
  await page.getByRole('button', { name: 'Hint' }).click()
  await expect(page.getByTestId('hint-text')).toHaveText('Hint: the piece on d7 moves.')
  await page.keyboard.press('h')
  await expect(page.locator('[aria-current="step"]')).toHaveText('1... Ke7')

  // Play to the end, showing every move.
  const end = page.getByTestId('lesson-end')
  for (let i = 0; i < 60 && !(await end.isVisible()); i++) {
    const show = page.getByRole('button', { name: 'Show the move' })
    if (await show.isVisible()) await show.click()
    else await page.getByRole('button', { name: 'Next move (→)' }).filter({ visible: true }).click()
  }
  await expect(end.getByTestId('lesson-score')).toContainText(/You found 0 of \d+ moves/)
  await expect(end).toContainText('1 more with a hint')
  await expect(end.getByRole('button', { name: 'Play it out vs the computer' })).toBeVisible()
  await page.waitForTimeout(300)

  // The library shows the lesson as done, with its score.
  await page.goto('/library')
  await expect(page.getByTestId('progress-pill')).toContainText(/✓ Done · 0\/\d+/)
})

test('the shortcuts sheet opens with ? and turns sounds off', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('board')).toBeVisible()
  await page.keyboard.press('?')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  await sheet.getByLabel('Move sounds').uncheck()
  expect(await page.evaluate(() => localStorage.getItem('pcb-sound'))).toBe('off')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})
