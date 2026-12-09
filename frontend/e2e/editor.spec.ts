// SPDX-License-Identifier: GPL-3.0-or-later
// Board editor page (PRD §22).
import { expect, test, type Page } from '@playwright/test'

/** Click the centre of a square on the editor board (White at the bottom). */
async function clickSquare(page: Page, square: string) {
  const box = (await page.getByTestId('editor-board').boundingBox())!
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1]) - 1
  const size = box.width / 8
  await page.mouse.click(box.x + (file + 0.5) * size, box.y + (7.5 - rank) * size)
}

const fen = (page: Page) => page.getByLabel('FEN')

test('set up a position by hand and play it', async ({ page }) => {
  await page.goto('/board')
  await expect(fen(page)).toHaveValue('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')

  await page.getByRole('button', { name: 'Clear board' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('White has no king')
  await expect(page.getByRole('button', { name: 'Play vs computer' })).toHaveCount(0)

  await page.getByRole('button', { name: 'white king' }).click()
  await clickSquare(page, 'e1')
  await page.getByRole('button', { name: 'black king' }).click()
  await clickSquare(page, 'e8')
  await page.getByRole('button', { name: 'white rook' }).click()
  await clickSquare(page, 'h1')
  await expect(fen(page)).toHaveValue('4k3/8/8/8/8/8/8/4K2R w - - 0 1')

  // Castling: only White O-O is possible here.
  await expect(page.getByLabel('White O-O', { exact: true })).toBeEnabled()
  await expect(page.getByLabel('White O-O-O')).toBeDisabled()
  await page.getByLabel('White O-O', { exact: true }).check()
  await expect(fen(page)).toHaveValue('4k3/8/8/8/8/8/8/4K2R w K - 0 1')

  // A rook giving check while it is White's move is not legal.
  await clickSquare(page, 'e5')
  await expect(page.getByRole('alert')).toContainText('Black is in check')
  await page.getByLabel('Black', { exact: true }).check()
  await expect(page.getByRole('alert')).toHaveCount(0)

  await page.getByRole('button', { name: 'Play vs computer' }).click()
  await expect(page.getByRole('tab', { name: 'Play vs computer' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(page.getByTestId('play-setup')).toBeVisible()
})

test('load a FEN, erase a piece and explore it', async ({ page }) => {
  await page.goto('/board')
  await fen(page).fill('8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1')
  await expect(page.getByLabel('Black', { exact: true })).toBeChecked()
  await page.getByRole('button', { name: '⌫ Eraser' }).click()
  await clickSquare(page, 'd5')
  await fen(page).blur()
  await expect(fen(page)).toHaveValue('8/3k4/8/5P1K/7P/6P1/8/8 b - - 0 1')
  await page.getByRole('button', { name: 'Analyse in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
})

test('a bad FEN is flagged and the URL keeps the position', async ({ page }) => {
  await page.goto('/board?fen=' + encodeURIComponent('4k3/8/8/8/8/8/8/4K3 w - - 0 1'))
  await expect(fen(page)).toHaveValue('4k3/8/8/8/8/8/8/4K3 w - - 0 1')
  await fen(page).fill('not a fen')
  await expect(page.getByText('This is not a valid FEN yet.')).toBeVisible()
})

test('edit the current position of a lesson', async ({ page }) => {
  await page.goto('/lesson/sample')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Edit this position' }).click()
  await expect(fen(page)).toHaveValue('8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1')
})
