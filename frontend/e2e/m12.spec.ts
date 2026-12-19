// SPDX-License-Identifier: GPL-3.0-or-later
// Library, editor and analysis upgrades (PRD §25).
import { expect, test, type Locator, type Page } from '@playwright/test'

/** Centre of a square on a board element (White at the bottom), relative to the element. */
async function square(board: Locator, sq: string) {
  const box = (await board.boundingBox())!
  const file = sq.charCodeAt(0) - 97
  const rank = Number(sq[1]) - 1
  return {
    x: box.x + (file + 0.5) * (box.width / 8),
    y: box.y + (7.5 - rank) * (box.height / 8),
  }
}

async function move(page: Page, from: string, to: string) {
  const board = page.getByTestId('board')
  const a = await square(board, from)
  const b = await square(board, to)
  await page.mouse.click(a.x, a.y)
  await page.mouse.click(b.x, b.y)
}

async function saveSample(page: Page) {
  await page.goto('/lesson/sample?mode=explore')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Save to library' }).click()
  await expect(page).toHaveURL(/\/lesson\/(?!sample)[\w-]+/)
}

test('the header links the tools, and the library sorts, collapses and renames', async ({
  page,
}) => {
  await saveSample(page)
  await page.waitForTimeout(600) // the place in the lesson is saved shortly after it opens
  await page.goto('/library')

  // Header (§25.1): the Library, highlighted, and a Tools menu next to the logo; the account
  // as a circle with its initials; no About.
  const banner = page.getByRole('banner')
  const app = banner.getByRole('navigation', { name: 'App' })
  await expect(app.getByRole('link', { name: 'Library', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(banner.getByRole('link', { name: 'About' })).toHaveCount(0)
  await expect(banner.getByRole('link', { name: 'Account' })).toBeVisible()
  await expect(banner.getByTestId('account-initials')).toHaveText(/^[A-Z?]{1,2}$/)
  const tools = page.getByTestId('tools-menu')
  await tools.getByText('Tools').click()
  await expect(tools.getByRole('link')).toHaveText([
    'Play vs Stockfish',
    'Analyze',
    'Set up position (with image)',
    'Upload a book page',
    'Open a PDF book',
  ])
  await page.keyboard.press('Escape')
  await expect(tools.getByRole('link', { name: 'Analyze' })).toBeHidden()

  // Only two top actions, Open first; the landing page's footer at the bottom.
  const actions = page.getByTestId('library-actions').getByRole('link')
  await expect(actions).toHaveText(['Open a PDF book', 'Upload a book page'])
  await expect(page.getByTestId('site-footer')).toBeVisible()

  // New group can be cancelled, then made.
  await page.getByRole('button', { name: '+ New group' }).click()
  await page.getByLabel('Group name').fill('Never mind')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('Group name')).toHaveCount(0)
  await page.getByRole('button', { name: '+ New group' }).click()
  await page.getByLabel('Group name').fill('Endgames')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('region', { name: 'Endgames' })).toBeVisible()

  // Rename a lesson with its icon.
  const card = page.getByRole('listitem', { name: 'Nakamura – Hillarp Persson' })
  await card.getByRole('button', { name: /^Rename/ }).click()
  await card.getByLabel('Lesson title').fill('Zugzwang study')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('listitem', { name: 'Zugzwang study' })).toBeVisible()

  // Continue is a button under the search row.
  await expect(page.getByRole('link', { name: /^Continue:/ })).toBeVisible()

  // Collapse all hides the lessons, and the choice is kept.
  await page.getByRole('button', { name: 'Collapse all' }).click()
  await expect(page.getByRole('listitem', { name: 'Zugzwang study' })).toHaveCount(0)
  await page.waitForTimeout(500) // let the choice reach the settings before reloading
  await page.reload()
  await expect(page.getByRole('button', { name: 'Expand all' })).toBeVisible()
  await expect(page.getByRole('listitem', { name: 'Zugzwang study' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Expand Not in a group' }).click()
  await expect(page.getByRole('listitem', { name: 'Zugzwang study' })).toBeVisible()

  // Sort by name puts Endgames (A) before ... and the choice is kept.
  await page.getByLabel('Sort groups and lessons').selectOption('za')
  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByLabel('Sort groups and lessons')).toHaveValue('za')

  // Delete the group with its icon: it asks once.
  const group = page.getByRole('region', { name: 'Endgames' })
  await group.getByRole('button', { name: 'Delete Endgames' }).click()
  await group.getByRole('button', { name: /Delete group\? Lessons are kept/ }).click()
  await expect(page.getByRole('region', { name: 'Endgames' })).toHaveCount(0)
})

test('Explore keeps every line you try, copies them as PGN, and keeps them', async ({ page }) => {
  // e2e code has no DOM types, so the clipboard stand-in is a string.
  await page.addInitScript(`
    window.copied = []
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t) => void window.copied.push(t) },
    })
  `)
  await saveSample(page)
  const url = page.url()
  await page.getByRole('tab', { name: 'Explore' }).click()
  // From the start: 1...Kc7 (not in the book), back, then 1...Kc6.
  await move(page, 'd7', 'c7')
  await expect(page.getByTestId('your-line')).toContainText('1... Kc7')
  await page.getByTestId('your-line').getByRole('button', { name: 'Back to book moves' }).click()
  await move(page, 'd7', 'c6')
  const yours = page.getByTestId('move-tree').locator('[data-yours]')
  await expect(yours).toHaveText(['1... Kc7', '1... Kc6'])

  await page.getByTestId('explore-copy-pgn').click()
  const pgn = (await page.evaluate('window.copied[0]')) as string
  expect(pgn).toContain('( 1... Kc7 )')
  expect(pgn).toContain('( 1... Kc6 )')

  // Saved with the lesson: they come back after a reload.
  await page.waitForTimeout(1200)
  await page.goto(url.replace(/\?.*$/, '') + '?mode=explore')
  await expect(page.getByTestId('move-tree').locator('[data-yours]')).toHaveCount(2)

  // Study reads the book only.
  await page.getByRole('tab', { name: 'Study' }).click()
  await expect(page.locator('[data-yours]')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Explore' }).click()
  await page.getByRole('button', { name: 'Clear my moves' }).click()
  await expect(page.getByTestId('move-tree').locator('[data-yours]')).toHaveCount(0)
})

test('the analysis board starts from the beginning and shows the result after the moves', async ({
  page,
}) => {
  await page.goto('/analysis')
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('no-moves-yet')).toBeVisible()
  // Fool's mate: the result comes after the moves. Each move is checked before the next.
  for (const [from, to, n] of [
    ['f2', 'f3', 1],
    ['e7', 'e5', 2],
    ['g2', 'g4', 3],
    ['d8', 'h4', 4],
  ] as const) {
    await move(page, from, to)
    await expect(page.getByTestId('move-tree').locator('[data-yours]')).toHaveCount(n)
  }
  const panel = page.getByRole('region', { name: 'Explore' })
  await expect(panel.getByTestId('game-end')).toContainText('Checkmate')
  const treeBox = (await panel.getByTestId('move-tree').boundingBox())!
  const endBox = (await panel.getByTestId('game-end').boundingBox())!
  expect(endBox.y).toBeGreaterThan(treeBox.y)
})

test('Play opens a full game against the computer with graded levels', async ({ page }) => {
  await page.goto('/play')
  await expect(page.getByTestId('play-setup')).toBeVisible()
  const slider = page.getByLabel('Computer strength')
  await slider.fill('0')
  await expect(page.getByTestId('play-level')).toHaveText('Beginner (800)')
  await page.getByRole('button', { name: 'Start game' }).click()
  await move(page, 'e2', 'e4')
  await expect(page.getByLabel('Game moves').locator('li')).toHaveCount(2, { timeout: 15000 })
  await page.getByRole('button', { name: 'Resign' }).click()
  await page.getByRole('button', { name: 'Analyse in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('move-tree').locator('[data-yours]')).toHaveCount(2)
})

test('Play: Reset board goes back to the start, Edit position opens the board editor', async ({
  page,
}) => {
  const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'
  await page.goto(`/play?fen=${encodeURIComponent(fen)}`)
  const resetBtn = page.getByRole('button', { name: 'Reset board' })
  await page.getByLabel('Computer strength').fill('0')
  await page.getByRole('button', { name: 'Start game' }).click()
  await move(page, 'e2', 'e4')
  await expect(page.getByLabel('Game moves').locator('li')).toHaveCount(2, { timeout: 15000 })

  // A new game from the starting position, same side and strength.
  await resetBtn.click()
  await expect(page.getByLabel('Game moves').locator('li')).toHaveCount(0)
  await expect(resetBtn).toBeDisabled()
  await move(page, 'd2', 'd4')
  await expect(page.getByLabel('Game moves')).toContainText('d4')

  await page.getByRole('button', { name: 'Edit position' }).click()
  await expect(page).toHaveURL(/\/board\?fen=/)
  await expect(page.getByRole('heading', { name: 'Set up a position' })).toBeVisible()
  await expect(page.getByLabel('FEN')).toHaveValue(/\/3P4\//)
})

test('board editor: drag a piece from the tray, and a new piece replaces the old one', async ({
  page,
}) => {
  await page.goto('/board')
  const fen = page.getByLabel('FEN')
  const board = page.getByTestId('editor-board')
  // The tray above the board: on a phone the action bar covers the one below.
  const tray = page.getByRole('button', { name: 'black queen' })
  await tray.scrollIntoViewIfNeeded()
  const t = (await tray.boundingBox())!
  // Drag a black queen onto e4.
  const e4 = await square(board, 'e4')
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
  await page.mouse.down()
  await page.mouse.move(e4.x, e4.y, { steps: 8 })
  await page.mouse.up()
  await expect(fen).toHaveValue('rnbqkbnr/pppppppp/8/8/4q3/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
  // Dropped on a piece, it replaces it.
  const a2 = await square(board, 'a2')
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
  await page.mouse.down()
  await page.mouse.move(a2.x, a2.y, { steps: 8 })
  await page.mouse.up()
  await expect(fen).toHaveValue('rnbqkbnr/pppppppp/8/8/4q3/8/qPPPPPPP/RNBQKBNR w KQkq - 0 1')
  // Tap to place replaces too (clicks relative to the board, as in editor.spec.ts).
  const knight = page.getByRole('button', { name: 'black knight' })
  await knight.click()
  await expect(knight).toHaveAttribute('aria-pressed', 'true')
  const box = (await board.boundingBox())!
  await board.click({ position: { x: 1.5 * (box.width / 8), y: 1.5 * (box.height / 8) } }) // b7
  await expect(fen).toHaveValue('rnbqkbnr/pnpppppp/8/8/4q3/8/qPPPPPPP/RNBQKBNR w KQkq - 0 1')
})

test('board images can come from the camera and are cropped first', async ({ page }) => {
  await page.goto('/board')
  const camera = page.getByLabel('Take a photo of a board')
  await expect(camera).toHaveAttribute('capture', 'environment')
  await camera.setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: Buffer.from('x') })
  await expect(page.getByTestId('board-crop')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('board-drop')).toBeVisible()
})

test('a new group can be made while importing', async ({ page }) => {
  await page.goto('/import')
  await page.getByLabel('Group', { exact: true }).selectOption({ label: '+ New group…' })
  await page.getByLabel('Group name').fill('Rook endings')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByLabel('Group', { exact: true })).toHaveValue(/.+/)
  await expect(page.getByLabel('Group', { exact: true }).locator('option:checked')).toHaveText(
    'Rook endings',
  )
})

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('the sign-in form lets password managers fill it', async ({ page }) => {
    await page.goto('/login')
    const email = page.getByLabel('Email')
    await expect(email).toHaveAttribute('autocomplete', 'username')
    await expect(email).toHaveAttribute('name', 'email')
    const password = page.getByLabel('Password')
    await expect(password).toHaveAttribute('autocomplete', 'current-password')
    await expect(password).toHaveAttribute('name', 'password')
    await expect(page.locator('form')).toHaveAttribute('method', 'post')
    await page.getByRole('button', { name: 'New here? Create an account' }).click()
    await expect(page.getByLabel('Password')).toHaveAttribute('autocomplete', 'new-password')
    // Signed out, the header has no app links.
    await expect(page.getByRole('banner').getByRole('link', { name: 'Library' })).toHaveCount(0)
  })
})
