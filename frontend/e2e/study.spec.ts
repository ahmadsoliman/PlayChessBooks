// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'

/** A move in the book text, scrolled to the middle so the sticky breadcrumb bar can't cover it. */
const chip = (page: Page, label: string) => {
  const button = page.getByTestId('study-text').getByRole('button', { name: label, exact: true })
  return {
    click: async () => {
      await button.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await button.click()
    },
  }
}

const current = (page: Page) => page.locator('[aria-current="step"]')

/** On phones the study options are folded away. */
async function openOptions(page: Page) {
  // Screens load lazily: wait for the lesson before checking whether the options are folded.
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
}

/** Guess the move is on by default; tests that step through the book turn it off. */
async function guessOff(page: Page) {
  await openOptions(page)
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
}

/** Play a move on the board by clicking its two squares (files and ranks from 0 and 1). */
async function boardMove(page: Page, from: [number, number], to: [number, number]) {
  // Through the board's wrapper: chessground can rebuild cg-board when the board resizes.
  const board = page.getByTestId('board')
  await board.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = (await board.boundingBox())!
  const sq = ([file, rank]: [number, number]) => ({
    position: { x: (file + 0.5) * (box.width / 8), y: (8 - rank + 0.5) * (box.height / 8) },
  })
  await board.click(sq(from))
  await board.click(sq(to))
}

test('study mode hides the text until it is reached', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByRole('button', { name: "Read the author's intro" })).toBeVisible()
  await expect(page.getByText('Bishop against three connected pawns')).toBeHidden()
  await page.getByRole('button', { name: "Read the author's intro" }).click()
  await expect(page.getByText('Bishop against three connected pawns')).toBeVisible()
  await expect(page.getByTestId('study-text')).not.toContainText('Kg5')
})

test('navigate the variation tree with the keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard flow is desktop only')
  await page.goto('/lesson/sample')
  await guessOff(page)
  await page.getByRole('heading').first().click() // move focus off the checkbox
  await page.keyboard.press('ArrowRight') // 1...Ke7
  await expect(current(page)).toHaveText('1... Ke7')
  await expect(page.getByTestId('live-region')).toHaveText('Black king to e7')

  // Fork card offers the main move and the alternative once 2. Kg5 is revealed.
  await page.keyboard.press('ArrowRight') // 2. Kg5?
  await expect(current(page)).toHaveText('2. Kg5?')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('fork-card')).toContainText('Alternative: 2. Kg6!')

  // Into 2. Kg6!, then the nested 2...Bf7+ line.
  await page.keyboard.press('ArrowDown')
  await expect(current(page)).toHaveText('2. Kg6!')
  await page.keyboard.press('ArrowDown')
  await expect(current(page)).toHaveText('2... Bf7+')
  await expect(page.getByRole('navigation', { name: 'Variation path' })).toContainText('2. Kg6')

  // To the end of the sub-line, then out one level at a time.
  await page.keyboard.press('End')
  await expect(page.getByTestId('end-card')).toContainText('Next alternative: 2... Bf3')
  await page.keyboard.press('ArrowUp')
  await expect(current(page)).toHaveText('2. Kg6!')
  await page.keyboard.press('ArrowUp')
  await expect(current(page)).toHaveText('1... Ke7')

  // Main line to the end.
  await page.keyboard.press('End')
  await expect(current(page)).toHaveText('17. Kg6')
  await expect(page.getByText('1-0', { exact: true })).toBeVisible()
})

test('both alternatives at move 5 are separate lines', async ({ page }) => {
  await page.goto('/lesson/sample')
  await openOptions(page)
  await page.getByLabel('Reveal all text').filter({ visible: true }).check()
  await chip(page, '5. h6+').click()
  await expect(current(page)).toHaveText('5. h6+')
  await chip(page, '5. f6+').click()
  await expect(current(page)).toHaveText('5. f6+')
  await chip(page, '5... Bd1?').click()
  await expect(page.getByTestId('fork-card')).toHaveCount(0)
  await chip(page, '5... Be4!').click()
  await expect(current(page)).toHaveText('5... Be4!')
})

test('guess the move is on by default', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByText('Your guess:')).toBeVisible()
  await openOptions(page)
  await expect(page.getByLabel('Guess the move as').filter({ visible: true })).toBeChecked()
  await page.getByRole('button', { name: 'Show the move' }).click()
  await expect(current(page)).toHaveText('1... Ke7')
})

test('a guess in no line is refused; a guess in a side line opens it', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByText('Your guess:')).toBeVisible()
  // 1...Kc7 is not in the book: guess again, the board takes the move back.
  await boardMove(page, [3, 7], [2, 7])
  await expect(page.getByTestId('guess-bar')).toContainText("Kc7 isn't mentioned in the book.")
  await expect(page.getByTestId('turn')).toHaveText(/Black to move/)
  await boardMove(page, [3, 7], [4, 7]) // 1...Ke7, the book move
  await expect(current(page)).toHaveText('1... Ke7')
  await page.getByRole('button', { name: 'Next move (→)' }).filter({ visible: true }).click()
  await expect(current(page)).toHaveText('2. Kg5?')
})

test('guessing a side line opens and highlights it, then back to guess the main move', async ({
  page,
}) => {
  await page.goto('/lesson/sample')
  await openOptions(page)
  await page.getByLabel('Side to guess').filter({ visible: true }).selectOption('white')
  await page.getByRole('button', { name: 'Next move (→)' }).filter({ visible: true }).click()
  await expect(page.getByText('Your guess:')).toBeVisible()
  await boardMove(page, [7, 5], [6, 6]) // 2. Kg6!, a side line (the game went 2. Kg5)
  await expect(current(page)).toHaveText('2. Kg6!')
  const bar = page.getByTestId('side-line-bar')
  await expect(bar).toContainText('Kg6 is in the book, but as a side line, not the main line.')
  await expect(page.locator('[data-variation][data-active]')).toContainText('2. Kg6!')
  // The main move stays hidden so it can still be guessed.
  await expect(page.getByTestId('study-text').getByRole('button', { name: '2. Kg5?' })).toHaveCount(
    0,
  )
  await bar.getByRole('button', { name: 'Back to main line' }).click()
  await expect(current(page)).toHaveText('1... Ke7')
  await expect(page.getByText('Your guess:')).toBeVisible()
  await boardMove(page, [7, 5], [6, 5]) // 2. Kg5
  await expect(current(page)).toHaveText('2. Kg5?')
  await expect(page.getByText('You found the book move Kg5.')).toBeVisible()
})

test('guess the move auto-plays the book reply by default', async ({ page }) => {
  await page.goto('/lesson/sample')
  await openOptions(page)
  // Guess mode turns Auto-play into an on/off toggle for the other side's replies.
  const toggle = page.getByRole('button', { name: 'Auto-play replies' }).filter({ visible: true })
  // On by default.
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Show the move' }).click()
  await expect(current(page)).toHaveText('1... Ke7')
  // White's book reply follows on its own, then the board waits for the next guess.
  await expect(current(page)).toHaveText('2. Kg5?')
  await expect(page.getByText('Your guess:')).toBeVisible()
})

test('next and end are off while a guess is due, and guessing works again after the end', async ({
  page,
}) => {
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('turn')).toHaveText(/Black to move/)
  const end = page.getByRole('button', { name: 'End of line (End)' })
  const next = page.getByRole('button', { name: 'Next move (→)' })
  await guessOff(page)
  await end.click() // read the whole lesson first
  await page.getByLabel('Guess the move as').filter({ visible: true }).check()
  await page.getByRole('button', { name: 'Start (Home)' }).click()
  await expect(page.getByText('Your guess:')).toBeVisible()
  await expect(page.getByTestId('turn')).toHaveText(/Black to move\s*· your guess/)
  await expect(next).toBeDisabled()
  await expect(end).toBeDisabled()
  await page.getByRole('button', { name: 'Show the move' }).click()
  await expect(current(page)).toHaveText('1... Ke7')
  await expect(next).toBeEnabled()
  await expect(page.getByTestId('turn')).toHaveText(/White to move/)
})

test('restart lesson hides the text again', async ({ page }) => {
  await page.goto('/lesson/sample')
  await guessOff(page)
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  await expect(page.getByTestId('study-text')).toContainText('Kg5')
  await page.getByRole('button', { name: 'Restart lesson' }).click()
  await expect(page.getByRole('button', { name: "Read the author's intro" })).toBeVisible()
  await expect(page.getByTestId('study-text')).not.toContainText('Kg5')
})

test('explore off-book moves and come back', async ({ page }) => {
  await page.goto('/lesson/sample?mode=explore')
  await expect(page.getByTestId('move-tree')).toBeVisible()
  // Play 1...Kc7 by clicking the king, then c7.
  // Through the board's wrapper: chessground can rebuild cg-board when the board resizes.
  const board = page.getByTestId('board')
  const box = (await board.boundingBox())!
  const sq = (file: number, rank: number) => ({
    position: { x: (file + 0.5) * (box.width / 8), y: (8 - rank + 0.5) * (box.height / 8) },
  })
  await board.click(sq(3, 7)) // d7
  await board.click(sq(2, 7)) // c7
  await expect(page.getByTestId('your-line')).toContainText('1... Kc7')
  await page.getByTestId('your-line').getByRole('button', { name: 'Back to book moves' }).click()
  await expect(page.getByTestId('your-line')).toHaveCount(0)
})

test("author's ideas are drawn on the board and can be turned off", async ({ page }) => {
  await page.goto('/lesson/sample')
  const arrows = page.locator('[data-testid="board"] svg.cg-shapes line')
  await guessOff(page)
  await page.getByRole('button', { name: 'Next move (→)' }).filter({ visible: true }).click() // 1...Ke7
  // "Black wants ...Kf7 to blockade the pawns." → an idea arrow e7→f7.
  await expect(arrows).toHaveCount(1)
  await page.getByLabel("Show author's ideas on the board").filter({ visible: true }).uncheck()
  await expect(arrows).toHaveCount(0)
})
