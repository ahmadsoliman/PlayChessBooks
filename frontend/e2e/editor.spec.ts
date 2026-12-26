// SPDX-License-Identifier: GPL-3.0-or-later
// Board editor page (PRD §22).
import { expect, test, type Page } from '@playwright/test'

/** Click the centre of a square on the editor board (White at the bottom). */
async function clickSquare(page: Page, square: string) {
  // Click relative to the board, not the page: Playwright scrolls it into view
  // and measures it at click time, so a layout shift can't send the click elsewhere.
  const board = page.getByTestId('editor-board')
  const box = (await board.boundingBox())!
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1]) - 1
  const size = box.width / 8
  await board.click({ position: { x: (file + 0.5) * size, y: (7.5 - rank) * size } })
}

const fen = (page: Page) => page.getByLabel('FEN')

test('set up a position by hand and play it', async ({ page }) => {
  await page.goto('/board')
  await expect(fen(page)).toHaveValue('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')

  await page.getByRole('button', { name: 'Clear board' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('White has no king')
  await expect(page.getByRole('button', { name: 'Play vs computer' })).toBeDisabled()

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
  await page.getByRole('button', { name: 'Erase' }).click()
  await clickSquare(page, 'd5')
  await fen(page).blur()
  await expect(fen(page)).toHaveValue('8/3k4/8/5P1K/7P/6P1/8/8 b - - 0 1')
  await page.getByRole('button', { name: 'Analyse in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')

  // A position from the editor has no book: no Study tab and no book moves.
  await expect(page.getByRole('tab', { name: 'Study' })).toHaveCount(0)
  await expect(page.getByText(/book/i)).toHaveCount(0)
  await expect(page.getByTestId('no-moves-yet')).toBeVisible()
  await page.getByRole('link', { name: 'Back to set up' }).click()
  await expect(fen(page)).toHaveValue('8/3k4/8/5P1K/7P/6P1/8/8 b - - 0 1')
})

const image = { name: 'board.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') }

test('read a board image by choosing a file', async ({ page }) => {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: {
        fen: '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1',
        lowConfidence: ['d5'],
        flipped: false,
        sideKnown: true,
      },
    }),
  )
  await page.goto('/board')
  await page.getByLabel('Board image').setInputFiles(image)
  // The image waits in the crop frame first (PRD §25.3).
  await expect(page.getByTestId('board-crop')).toBeVisible()
  await page.getByRole('button', { name: 'Read the board' }).click()
  await expect(fen(page)).toHaveValue('8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1')
  await expect(page.getByTestId('unsure-note')).toContainText('d5')
  await expect(page.getByTestId('board-drop')).toContainText('Use another board image')

  // Edit it, then go back to the board as read, unsure squares and all.
  const back = page.getByRole('button', { name: 'Back to the board as read' })
  await expect(back).toBeDisabled()
  await page.getByRole('button', { name: 'Clear board' }).click()
  await expect(fen(page)).toHaveValue('8/8/8/8/8/8/8/8 b - - 0 1')
  await back.click()
  await expect(fen(page)).toHaveValue('8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1')
  await expect(page.getByTestId('unsure-note')).toContainText('d5')
})

test('read a board image by dropping it on the zone', async ({ page }) => {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: '4k3/8/8/8/8/8/8/4K2R w - - 0 1', lowConfidence: [], flipped: false },
    }),
  )
  await page.goto('/board')
  // e2e code has no DOM types, so the DataTransfer is built from a string.
  const drop = await page.evaluateHandle(`(() => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array([1, 2, 3])], 'board.png', { type: 'image/png' }))
    return dt
  })()`)
  const zone = page.getByTestId('board-drop')
  await zone.dispatchEvent('dragenter', { dataTransfer: drop })
  await expect(zone).toHaveAttribute('data-over', 'true')
  await zone.dispatchEvent('drop', { dataTransfer: drop })
  await page.getByRole('button', { name: 'Read the board' }).click()
  await expect(fen(page)).toHaveValue('4k3/8/8/8/8/8/8/4K2R w - - 0 1')
  await expect(page.getByTestId('board-drop')).toHaveAttribute('data-over', 'false')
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

const PGN = '[White "Ana"]\n[Black "Ben"]\n\n1. e4 e5 2. Nf3 (2. f4 {the gambit}) 2... Nc6 3. Bb5 *'
const AFTER_BB5 = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 1'

test('load a PGN and analyse it with its moves', async ({ page }) => {
  await page.goto('/board')
  const pgn = page.getByLabel('PGN', { exact: true })
  await pgn.fill(PGN)
  await expect(fen(page)).toHaveValue(AFTER_BB5)
  await expect(page.getByTestId('pgn-status')).toContainText('up to 3. Bb5')

  // Explore opens on the last move, with the game, its variation and its comment.
  await page.getByRole('button', { name: 'Analyse in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  const tree = page.getByTestId('move-tree')
  await expect(tree.locator('[data-node-id]')).toHaveCount(6)
  await expect(tree).toContainText('the gambit')
  await expect(tree.locator('[aria-current="step"]')).toContainText('Bb5')
  await expect(page.getByRole('heading', { name: 'Game moves' })).toBeVisible()
  await expect(page.getByText('Ana – Ben')).toBeVisible()

  // Back in the editor the moves are still there; an edited board leaves them out.
  await page.getByRole('link', { name: 'Back to set up' }).click()
  await expect(fen(page)).toHaveValue(AFTER_BB5)
  await expect(page.getByTestId('pgn-status')).toContainText('up to 3. Bb5')
  await page.getByRole('button', { name: 'Start position' }).click()
  await expect(page.getByTestId('pgn-status')).toContainText('its moves are left out')
  await page.getByRole('button', { name: 'Load the PGN again' }).click()
  await expect(fen(page)).toHaveValue(AFTER_BB5)

  // Play vs computer starts from the loaded position.
  await page.getByRole('button', { name: 'Play vs computer' }).click()
  await expect(page.getByTestId('play-setup')).toContainText('Black is to move')
  await page.getByRole('button', { name: 'Edit position' }).click()
  await expect(fen(page)).toHaveValue(AFTER_BB5)
})

test('load a .pgn file, and say what is wrong with a bad PGN', async ({ page }) => {
  await page.goto('/board')
  await page
    .getByLabel('PGN file')
    .setInputFiles({ name: 'game.pgn', mimeType: '', buffer: Buffer.from(PGN) })
  await expect(fen(page)).toHaveValue(AFTER_BB5)
  const pgn = page.getByLabel('PGN', { exact: true })
  await pgn.fill('1. e4 e5 2. Ke4')
  await expect(page.getByTestId('pgn-status')).toContainText("Stopped at 2. Ke4, which can't be")
  await pgn.fill('hello')
  await expect(pgn).toHaveAttribute('aria-invalid', 'true')
})
