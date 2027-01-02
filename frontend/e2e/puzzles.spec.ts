// SPDX-License-Identifier: GPL-3.0-or-later
// Puzzle mode (docs/puzzles.md) with a mocked API: a page of four puzzles, one with its answer
// under it and two with theirs on a page of solutions. The book offers puzzle mode, a puzzle
// opens to be solved, "Next puzzle" goes on, and the book counts what was solved and missed.
import { expect, test, type Page } from '@playwright/test'

// Made by backend/scripts/make_puzzle_pdf.py.
const PDF = new URL('./fixtures/puzzles.pdf', import.meta.url).pathname
const FENS = [
  '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  '6k1/5ppp/8/8/8/8/6PP/1Q4K1 w - - 0 1',
  '3r2k1/8/8/8/8/8/5PPP/6K1 b - - 0 1',
  '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
]
const region = (id: string, boxes: number[], boardBox: number[]) => ({
  id,
  boxes: [boxes],
  boardBox,
  kind: 'position',
  score: 1,
  continues: false,
})
const PAGE_1 = {
  regions: [
    region('r1', [0.1042, 0.1117, 0.4166, 0.3967], [0.1176, 0.1425, 0.4032, 0.3445]),
    region('r2', [0.5241, 0.1117, 0.8366, 0.3753], [0.5376, 0.1425, 0.8231, 0.3445]),
    region('r3', [0.1042, 0.4918, 0.4166, 0.7554], [0.1176, 0.5226, 0.4032, 0.7246]),
    region('r4', [0.5241, 0.4918, 0.8366, 0.7554], [0.5376, 0.5226, 0.8231, 0.7246]),
  ],
  columns: [[0.1, 0.9]],
  lead: null,
}
const NOTHING = { regions: [], columns: [[0.1, 0.9]], lead: null }

async function mockApi(page: Page) {
  // The boards are read in the order the puzzles are opened.
  const boards = [...FENS]
  await page.route('**/api/v1/regions', (route) => {
    const body = route.request().postData() ?? ''
    return route.fulfill({ json: body.includes('Chapter 3') ? PAGE_1 : NOTHING })
  })
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: boards.shift(), lowConfidence: [], flipped: false, sideKnown: true },
    }),
  )
}

/** Scroll page `n` so that the point `y` down it is in view, and click at (x, y) on it. */
async function clickPage(page: Page, n: number, x: number, y: number) {
  const el = page.getByTestId(`page-${n}`)
  await el.evaluate(async (e, at) => {
    const settled = async () => {
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r))
    }
    await settled()
    const r = e.getBoundingClientRect()
    window.scrollBy({ top: r.top + at * r.height - innerHeight / 2, behavior: 'instant' })
    await settled()
  }, y)
  const b = (await el.boundingBox())!
  await page.mouse.click(b.x + x * b.width, b.y + y * b.height)
}

/** Click a square of the puzzle's board, White or Black at the bottom. */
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

async function move(page: Page, from: string, to: string, orientation?: 'white' | 'black') {
  await clickSquare(page, from, orientation)
  await clickSquare(page, to, orientation)
}

test('a puzzle book: puzzle mode, answers by number, next puzzle and the count', async ({
  page,
}) => {
  await mockApi(page)
  await page.goto('/library')
  await page.getByRole('link', { name: 'Open a PDF book' }).first().click()
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByRole('heading', { name: 'Mates in One (sample)' })).toBeVisible()

  // Four bare positions on a page: the book offers puzzle mode.
  await expect(page.getByRole('button', { name: 'Position on page 1' })).toHaveCount(4)
  await page
    .getByTestId('puzzle-suggest')
    .getByRole('button', { name: 'Switch to puzzles' })
    .click()
  await expect(page.getByTestId('puzzle-counts')).toContainText('Click a puzzle’s border')
  await expect(page.getByRole('button', { name: 'Puzzle on page 1' })).toHaveCount(4)
  // The answer under puzzle 1 is hidden until asked for.
  await expect(page.getByTestId('answer-cover')).toHaveCount(1)

  // Page 2 holds the answers: read by number, then covered.
  await clickPage(page, 2, 0.16, 0.08) // the heading "Solutions"
  await page
    .getByRole('dialog', { name: 'Page' })
    .getByRole('button', { name: 'These are the answers' })
    .click()
  await expect(page.getByTestId('border-notice')).toContainText('Read 2 answers on this page.')
  await expect(page.getByTestId('answers-cover')).toBeVisible()

  // Puzzle 1: the board is read without doubt and the page says who moves, so it opens at once.
  const first = page.getByRole('button', { name: 'Puzzle on page 1' }).first()
  await first.scrollIntoViewIfNeeded()
  await first.click()
  await page
    .getByRole('dialog', { name: 'Position' })
    .getByRole('button', { name: 'Solve this puzzle' })
    .click()
  await expect(page).toHaveURL(/\/puzzle$/)
  await expect(page.getByRole('heading', { name: 'Puzzle 1' })).toBeVisible()
  await expect(page.getByTestId('puzzle-task')).toHaveText('White to play')
  await move(page, 'd1', 'd8')
  await expect(page.getByTestId('puzzle-message')).toHaveText('Right. Solved.')
  await expect(page.getByTestId('puzzle-answer')).toContainText('1.Rd8#')

  // Next puzzle: number 2, with its answer from the page of solutions.
  await page.getByRole('button', { name: 'Next puzzle →' }).click()
  await expect(page.getByRole('heading', { name: 'Puzzle 2' })).toBeVisible()
  await move(page, 'b1', 'b8')
  await expect(page.getByTestId('puzzle-message')).toHaveText('Right. Solved.')
  await expect(page.getByTestId('puzzle-answer')).toContainText('1.Qb8#')

  // Puzzle 3, Black to move: shown without solving, it counts as missed.
  await page.getByRole('button', { name: 'Next puzzle →' }).click()
  await expect(page.getByRole('heading', { name: 'Puzzle 3' })).toBeVisible()
  await expect(page.getByTestId('puzzle-task')).toHaveText('Black to play')
  await page.getByRole('button', { name: 'Show answer' }).click()
  await expect(page.getByTestId('puzzle-answer')).toContainText('1...Rd1#')

  // Back in the book: each puzzle's mark, the count, and a round of the missed ones.
  await page.getByRole('link', { name: 'Back to the book' }).first().click()
  await expect(page.getByTestId('puzzle-counts')).toContainText('2 solved, 1 missed')
  await expect(page.locator('[data-testid="puzzle-mark"][data-state="solved"]')).toHaveCount(2)
  await expect(page.locator('[data-testid="puzzle-mark"][data-state="missed"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Retry missed puzzles' }).click()
  // Tried before, the puzzle opens straight away, with the board as confirmed then.
  await expect(page.getByRole('heading', { name: 'Puzzle 3' })).toBeVisible()
  await move(page, 'd8', 'd1', 'black')
  await expect(page.getByTestId('puzzle-message')).toHaveText('Right. Solved.')

  // Lesson mode is one click away, and the borders are lessons' again.
  await page.getByRole('link', { name: 'Back to the book' }).first().click()
  // Under Book on every screen (wide screens also show it in the header).
  await page.getByRole('button', { name: 'Book ▾' }).click()
  await page
    .getByRole('group', { name: 'Use this book’s borders as' })
    .getByRole('button', { name: 'Lessons' })
    .click()
  await expect(page.getByRole('button', { name: 'Position on page 1' })).toHaveCount(4)
  await expect(page.getByTestId('puzzle-mark')).toHaveCount(0)
})
