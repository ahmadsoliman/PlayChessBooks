// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'

/**
 * Click a square, for a board with White at the bottom unless `orientation` says otherwise.
 * Clicks through the board's own wrapper: chessground rebuilds its cg-board element when the
 * board is resized (the eval bar appearing), so a box measured on it can go stale.
 */
async function clickSquare(page: Page, square: string, orientation: 'white' | 'black' = 'white') {
  const board = page.getByTestId('board')
  const box = (await board.boundingBox())!
  let file = square.charCodeAt(0) - 97
  let rank = Number(square[1])
  if (orientation === 'black') {
    file = 7 - file
    rank = 9 - rank
  }
  await board.click({
    position: { x: (file + 0.5) * (box.width / 8), y: (8 - rank + 0.5) * (box.height / 8) },
  })
}

test('Explore and Analysis open with the engine on; Study keeps it off', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByRole('button', { name: 'Engine on (E)' })).toBeVisible()
  await page.getByRole('tab', { name: 'Explore' }).click()
  await expect(page.getByTestId('engine-lines')).toContainText('depth', { timeout: 20_000 })
  await page.getByRole('tab', { name: 'Study' }).click()
  await expect(page.getByTestId('engine-lines')).toHaveCount(0)
  await page.goto('/analysis')
  await expect(page.getByRole('button', { name: 'Engine off (E)' })).toBeVisible()
})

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

test('the promotion panel stays open until a piece is chosen', async ({ page }) => {
  await page.goto(`/board?fen=${encodeURIComponent('8/4P3/8/8/8/k7/8/K7 w - - 0 1')}`)
  await page.getByRole('button', { name: 'Analyse in Explore' }).click()
  // Wait for the lesson screen's board: the editor's board is gone by then.
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('cg-board')).toBeVisible()
  await clickSquare(page, 'e7')
  await clickSquare(page, 'e8')
  const panel = page.getByRole('dialog', { name: 'Choose promotion piece' })
  await expect(panel).toBeVisible()

  // Clicking the board around the panel does not close it.
  await clickSquare(page, 'a8')
  await expect(panel).toBeVisible()

  await panel.getByRole('button', { name: 'Knight' }).click()
  await expect(panel).toBeHidden()
  await expect(page.locator('cg-board piece.white.knight')).toHaveCount(1)
  // The board still answers: Black can move.
  await clickSquare(page, 'a3')
  await clickSquare(page, 'b3')
  await expect(page.locator('cg-board piece.black.king')).toHaveCount(1)
  await expect(page.locator('cg-board square.last-move')).toHaveCount(2)
})

test('a finished game shows its result on the board, the eval bar and the engine line', async ({
  page,
}) => {
  await page.goto(`/board?fen=${encodeURIComponent('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1')}`)
  await page.getByRole('button', { name: 'Analyse in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  // Explore opens with the engine on.
  await expect(page.getByRole('button', { name: 'Engine off (E)' })).toBeVisible()
  // The eval bar narrows the board: wait for it before clicking squares.
  await expect(page.getByTestId('eval-bar')).toBeVisible()
  await expect(page.locator('cg-board')).toBeVisible()
  await clickSquare(page, 'a1')
  await clickSquare(page, 'a8')
  await expect(page.getByTestId('game-end')).toContainText('Checkmate')
  await expect(page.getByTestId('game-end')).toContainText('White wins.')
  await expect(page.getByTestId('engine-lines')).toContainText('game over')
  await expect(page.getByTestId('engine-result')).toContainText('Checkmate')
  await expect(page.getByTestId('eval-bar')).toHaveAttribute('aria-valuenow', '100')
})

test('the game moves can be looked back at without replaying them', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByRole('tab', { name: 'Play vs computer' }).click()
  await page.getByLabel('Computer strength').fill('0')
  await page.getByRole('button', { name: 'Start game' }).click()
  await clickSquare(page, 'd7', 'black')
  await clickSquare(page, 'e7', 'black')
  const moves = page.getByRole('list', { name: 'Game moves' })
  await expect(moves.locator('li')).toHaveCount(2, { timeout: 15_000 })

  // Back to the first move: the board shows it, the game is untouched.
  await moves.getByRole('button', { name: /Ke7/ }).click()
  await expect(moves.getByRole('button', { name: /Ke7/ })).toHaveAttribute('aria-current', 'step')
  await expect(page.getByTestId('play-looking-back')).toBeVisible()
  await page.getByRole('button', { name: 'Start (Home)' }).click()
  await expect(page.getByTestId('play-looking-back')).toContainText('start position')
  await expect(moves.locator('li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Back to the game', exact: true }).click()
  await expect(page.getByTestId('play-looking-back')).toHaveCount(0)
  await expect(page.getByText('Your move.')).toBeVisible()
})
