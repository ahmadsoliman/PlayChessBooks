// SPDX-License-Identifier: GPL-3.0-or-later
// Whole-book PDF import (PRD §24) with a mocked API: open a PDF, lessons get borders, one
// becomes a Study lesson through the position review, another opens in Explore.
import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

const PDF = new URL('./fixtures/book.pdf', import.meta.url).pathname
// The same two pages, then ten pages of plain notes ("Notes, page 3" ... "Notes, page 12").
const LONG_PDF = new URL('./fixtures/book-long.pdf', import.meta.url).pathname
const lesson = JSON.parse(
  readFileSync(new URL('../src/fixtures/bishop-vs-pawns.lesson.json', import.meta.url), 'utf8'),
)
const START_FEN = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
const EXERCISE_FEN = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'

// What the backend finds on the fixture's two pages (made by scripts/make_book_pdf.py).
const PAGE_1 = {
  regions: [
    {
      id: 'r1',
      boxes: [[0.1016, 0.3719, 0.8896, 0.9156]],
      boardBox: [0.3304, 0.3756, 0.6687, 0.6144],
      kind: 'lesson',
      score: 1,
      continues: true,
    },
  ],
  columns: [[0.1016, 0.8896]],
  lead: null,
}
const PAGE_2 = {
  regions: [
    {
      id: 'r1',
      boxes: [[0.1007, 0.2281, 0.894, 0.5094]],
      boardBox: [0.3304, 0.2319, 0.6687, 0.4706],
      kind: 'position',
      score: 1,
      continues: false,
    },
  ],
  columns: [[0.1007, 0.894]],
  lead: [0.1007, 0.0806, 0.894, 0.1956],
}

// In the long book, a position half way down page 9.
const PAGE_9 = {
  regions: [
    {
      id: 'r1',
      boxes: [[0.1, 0.55, 0.9, 0.85]],
      boardBox: [0.33, 0.56, 0.67, 0.8],
      kind: 'position',
      score: 1,
      continues: false,
    },
  ],
  columns: [[0.1, 0.9]],
  lead: null,
}
const NOTHING = { regions: [], columns: [[0.1, 0.9]], lead: null }

// In the long book, the lesson of page 1 can fill page 2 and end on page 3.
const LONG_LESSON = {
  page2: { regions: [], columns: [[0.1, 0.9]], lead: [0.1, 0.08, 0.9, 0.92], leadContinues: true },
  page3: { regions: [], columns: [[0.1, 0.9]], lead: [0.1, 0.08, 0.9, 0.92] },
}

async function mockApi(page: Page, { page2Lesson = false, longLesson = false } = {}) {
  const seen = { regions: 0, extract: '' }
  const page2 = longLesson
    ? LONG_LESSON.page2
    : page2Lesson
      ? { ...PAGE_2, regions: PAGE_2.regions.map((r) => ({ ...r, kind: 'lesson' })) }
      : PAGE_2
  await page.route('**/api/v1/regions', (route) => {
    seen.regions++
    // The page's own text goes along, so the server can tell lessons from positions.
    const body = route.request().postData() ?? ''
    if (body.includes('Chapter 2')) return route.fulfill({ json: PAGE_1 })
    if (body.includes('White to play and win')) return route.fulfill({ json: page2 })
    if (longLesson && body.includes('Notes, page 3'))
      return route.fulfill({ json: LONG_LESSON.page3 })
    if (body.includes('Notes, page 9')) return route.fulfill({ json: PAGE_9 })
    if (body.includes('Notes, page')) return route.fulfill({ json: NOTHING })
    return route.fulfill({ status: 500, json: {} })
  })
  await page.route('**/api/v1/board', (route) => {
    const body = route.request().postDataBuffer()
    // Both crops are JPEG images cut out of the page. (Checked by the part's content type:
    // WebKit doesn't hand Playwright the file's bytes.)
    if (body) expect(body.includes('Content-Type: image/jpeg')).toBe(true)
    return route.fulfill({
      json: {
        fen: seen.extract ? EXERCISE_FEN : START_FEN,
        lowConfidence: [],
        flipped: false,
        sideKnown: true,
      },
    })
  })
  await page.route('**/api/v1/extract', (route) => {
    seen.extract = route.request().postData() ?? ''
    return route.fulfill({ status: 202, json: { jobId: 'job1' } })
  })
  await page.route('**/api/v1/jobs/job1*', (route) =>
    route.fulfill({ json: { status: 'done', lesson: { ...lesson, id: 'from-pdf' } } }),
  )
  return seen
}

test('open a PDF book, turn a lesson into a Study lesson, load a position', async ({ page }) => {
  const seen = await mockApi(page)
  await page.goto('/library')
  await page.getByRole('link', { name: 'Open a PDF book' }).first().click()
  await expect(page).toHaveURL(/\/book$/)
  await page.getByLabel('PDF book').setInputFiles(PDF)

  // The viewer: the book's title, its pages, and a border around each lesson.
  await expect(page.getByRole('heading', { name: 'Endgame Studies (sample)' })).toBeVisible()
  await expect(page).toHaveURL(/\/book\/[0-9a-f-]{36}\?page=1/)
  const lessonBorder = page.getByRole('button', { name: 'Lesson on page 1' }).first()
  await expect(lessonBorder).toBeVisible()
  // Its text runs on to the top of page 2: the same lesson, drawn there too.
  await expect(
    page.getByTestId('page-2').getByRole('button', { name: 'Lesson on page 1' }),
  ).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Position on page 2' })).toHaveCount(1)

  // Turn into a lesson → position review → Study. A right-click opens the same menu.
  await lessonBorder.click({ button: 'right' })
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  // With the plan, making a lesson shows no free lessons left and no lock.
  await expect(menu.getByTestId('free-lessons-mark')).toHaveCount(0)
  await expect(menu.getByTestId('lesson-lock')).toHaveCount(0)
  await menu.getByRole('button', { name: 'Turn into a lesson' }).click()
  await expect(page).toHaveURL(/\/import\/review$/)
  await expect(page.getByRole('heading', { name: 'Endgame Studies (sample)' })).toBeVisible()
  const review = page.getByRole('region', { name: 'Check the board' })
  await expect(review.getByLabel('FEN')).toHaveValue(START_FEN)
  // A change to the board can be undone back to the board as read.
  await review.getByRole('button', { name: 'Clear board' }).click()
  await expect(review.getByLabel('FEN')).not.toHaveValue(START_FEN)
  await review.getByRole('button', { name: 'Back to the board as read' }).click()
  await expect(review.getByLabel('FEN')).toHaveValue(START_FEN)
  await review.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)
  // The PDF's own text went with the crop, so the server can skip OCR. The part on page 2
  // goes as its own image.
  expect(seen.extract).toContain('textLayer')
  expect(seen.extract.match(/name="continuations"/g)).toHaveLength(1)
  expect(seen.extract).toContain('Kg5')
  expect(seen.extract).toContain(START_FEN)

  // Back to the book, also after a reload: the lesson has a check mark and opens from its menu.
  await page.reload()
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page).toHaveURL(/\/book\/.*page=1/)
  const done = page.getByRole('button', { name: 'Lesson on page 1, already a lesson' }).first()
  await expect(done).toBeVisible()
  await expect(page.getByTestId('lesson-mark')).toHaveText('Lesson')

  // Just load the position → review → Explore, with a way back to the book.
  const position = page.getByRole('button', { name: 'Position on page 2' })
  await position.scrollIntoViewIfNeeded()
  await position.click()
  const pmenu = page.getByRole('dialog', { name: 'Position' })
  await expect(pmenu.getByRole('button', { name: 'Turn into a lesson' })).toHaveCount(0)
  await pmenu.getByRole('button', { name: 'Just load the position' }).click()
  await expect(page).toHaveURL(/\/import\/review$/)
  await page.getByRole('button', { name: 'Open in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(/back=%2Fbook%2F/)
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page).toHaveURL(/\/book\/.*page=2/)

  // The library shows the book as a group with its lesson.
  await page.getByRole('link', { name: 'Library' }).click()
  const group = page.getByRole('region', { name: 'Endgame Studies (sample)' })
  // Its lesson card, and the book's home: contents in page order and where to go on.
  await expect(group.locator('ul > li')).toHaveCount(1)
  const home = group.getByTestId('book-home')
  await expect(home.getByRole('list', { name: /contents/ }).getByRole('listitem')).toHaveCount(1)
  await expect(home.getByRole('link', { name: /^Start:/ })).toBeVisible()
  await expect(group.getByRole('link', { name: 'Open book' })).toBeVisible()
  expect(seen.regions).toBe(2) // each page was looked at once

  // Opened from the library, the same lesson goes back to the library...
  await home.getByRole('link', { name: /^Start:/ }).click()
  await expect(page.getByRole('tab', { name: 'Study' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to the book' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Library', exact: true }).click()
  await expect(page).toHaveURL(/\/library$/)

  // ... and opened from the book's page, to the book.
  await group.getByRole('link', { name: /^Open book/ }).click()
  await done.click()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Open the lesson' })
    .click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*back=%2Fbook%2F/)
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page).toHaveURL(/\/book\/.*page=1/)
})

test('a border can be drawn by hand and removed', async ({ page }) => {
  await mockApi(page)
  await page.goto('/book')
  // Not kept in the account: reopening asks for the PDF again.
  await page.getByLabel(/Keep this PDF in my account/).uncheck()
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByRole('button', { name: 'Lesson on page 1' }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Draw a border' }).click()
  const p1 = page.getByTestId('page-1')
  await p1.scrollIntoViewIfNeeded()
  const box = (await p1.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.32, { steps: 5 })
  await page.mouse.up()
  // The new border is selected, with its menu open.
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  await expect(menu).toBeVisible()
  await expect(p1.getByTestId('region')).toHaveCount(2)
  await menu.getByRole('button', { name: 'Remove this border' }).click()
  await expect(p1.getByTestId('region')).toHaveCount(1)
  await expect(page.getByTestId('saving-border')).toHaveCount(0)

  // Reopening the book (same PDF) keeps what was found: no new requests for page 1.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Endgame Studies (sample)' })).toBeVisible()
  await expect(page.getByText("It isn't saved in your account")).toBeVisible()
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(p1.getByTestId('region')).toHaveCount(1)
})

test('where a lesson goes on can be added by hand and taken away', async ({ page }) => {
  await mockApi(page)
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  const p2 = page.getByTestId('page-2')
  const onP2 = p2.getByRole('button', { name: 'Lesson on page 1' })
  await expect(onP2).toHaveCount(1) // found: the top of page 2

  await page.getByRole('button', { name: 'Lesson on page 1' }).first().click()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Add where it goes on' })
    .click()
  await expect(
    page.getByText(/Drag over the text where the lesson from page 1 goes on/),
  ).toBeVisible()
  await p2.scrollIntoViewIfNeeded()
  const box = (await p2.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.8, { steps: 5 })
  await page.mouse.up()
  await expect(onP2).toHaveCount(2)
  // The lesson's menu is open again, at the part just drawn and not back on page 1.
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  await expect(p2.getByRole('dialog', { name: 'Lesson' })).toBeInViewport({ ratio: 0.99 })

  // Pointing at one part lights up every part, on every page.
  // (Its left edge, halfway down: clear of the open menu and the sticky header.)
  const lead = page.getByTestId('page-1').getByRole('button', { name: 'Lesson on page 1' })
  await lead.scrollIntoViewIfNeeded()
  const leadBox = (await lead.boundingBox())!
  await page.mouse.move(leadBox.x + 6, leadBox.y + leadBox.height / 2)
  await expect(onP2.first()).toHaveAttribute('data-linked', 'true')
  await expect(onP2.last()).toHaveAttribute('data-linked', 'true')

  // The menu can take the part away.
  await menu.getByRole('button', { name: 'Remove its last part' }).click()
  await expect(onP2).toHaveCount(1)
})

/** Opens the long book at page 3, where the lesson that starts on page 1 ends. */
async function openAtLastPart(page: Page) {
  await mockApi(page, { longLesson: true })
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(LONG_PDF)
  const p3 = page.getByTestId('page-3')
  await p3.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await expect(page.getByLabel('Page', { exact: true })).toHaveValue('3')
  const border = p3.getByRole('button', { name: 'Lesson on page 1' })
  await expect(border).toBeVisible()
  await expect(page.getByTestId('finding-status')).toHaveCount(0)
  return { p3, border, menu: page.getByRole('dialog', { name: 'Lesson' }) }
}

/** The part of a border that can be clicked now: on screen and below the header. */
async function clickable(page: Page, border: Locator) {
  const b = (await border.boundingBox())!
  const head = (await page.getByRole('banner').boundingBox())!
  const { width, height } = page.viewportSize()!
  return {
    left: Math.max(b.x, 0),
    top: Math.max(b.y, head.y + head.height),
    right: Math.min(b.x + b.width, width),
    bottom: Math.min(b.y + b.height, height),
  }
}

/** The menu is right beside the point, fully on screen and not under the header. */
async function expectMenuAt(page: Page, menu: Locator, at: { x: number; y: number }) {
  await expect(menu).toBeVisible()
  const m = (await menu.boundingBox())!
  const head = (await page.getByRole('banner').boundingBox())!
  const { width, height } = page.viewportSize()!
  expect(Math.max(m.x - at.x, at.x - m.x - m.width)).toBeLessThanOrEqual(6)
  expect(Math.max(m.y - at.y, at.y - m.y - m.height)).toBeLessThanOrEqual(6)
  expect(m.x).toBeGreaterThanOrEqual(0)
  expect(m.x + m.width).toBeLessThanOrEqual(width)
  expect(m.y).toBeGreaterThanOrEqual(head.y + head.height)
  expect(m.y + m.height).toBeLessThanOrEqual(height)
}

test('the menu of a lesson over several pages opens where its border is clicked', async ({
  page,
}) => {
  const { p3, border, menu } = await openAtLastPart(page)
  const scrollY = () => page.evaluate<number>('scrollY')
  const before = await scrollY()

  // In the middle and in each corner of what is on screen. A second click closes it. (On a phone
  // the menu is taller than half the screen, so there the middle one is a little higher.)
  const a = await clickable(page, border)
  const middle = { x: (a.left + a.right) / 2, y: a.top + 0.35 * (a.bottom - a.top) }
  for (const at of [
    middle,
    { x: a.left + 10, y: a.top + 10 },
    { x: a.right - 10, y: a.top + 10 },
    { x: a.left + 10, y: a.bottom - 10 },
    { x: a.right - 10, y: a.bottom - 10 },
  ]) {
    await page.mouse.click(at.x, at.y)
    await expectMenuAt(page, menu, at)
    await page.mouse.click(at.x, at.y)
    await expect(menu).toBeHidden()
  }

  // A right-click moves an open menu to the new point.
  await page.mouse.click(a.left + 10, a.top + 10)
  await page.mouse.click(a.right - 10, a.bottom - 10, { button: 'right' })
  await expectMenuAt(page, menu, { x: a.right - 10, y: a.bottom - 10 })
  await page.mouse.click(a.right - 10, a.bottom - 10)
  await expect(menu).toBeHidden()

  // None of this moved the book (it used to scroll back to page 1).
  await page.waitForTimeout(400)
  expect(Math.abs((await scrollY()) - before)).toBeLessThanOrEqual(1)

  // The open menu scrolls with the page, and stays at its spot when the page is zoomed.
  await page.mouse.click(middle.x, middle.y)
  await expectMenuAt(page, menu, middle)
  const opened = (await menu.boundingBox())!
  await page.evaluate('scrollBy({ top: 40, behavior: "instant" })')
  await expect
    .poll(async () => Math.abs((await menu.boundingBox())!.y - (opened.y - 40)))
    .toBeLessThanOrEqual(2)
  const small = (await p3.boundingBox())!
  const spot = {
    x: (middle.x - small.x) / small.width,
    y: (middle.y - 40 - small.y) / small.height,
  }
  await page.getByRole('button', { name: 'Zoom in' }).focus()
  await page.keyboard.press('Enter') // (a click would close the menu)
  await expect.poll(async () => (await p3.boundingBox())!.width).toBeGreaterThan(small.width + 20)
  await expect(async () => {
    const big = (await p3.boundingBox())!
    await expectMenuAt(page, menu, {
      x: big.x + spot.x * big.width,
      y: big.y + spot.y * big.height,
    })
  }).toPass({ timeout: 5000 })

  // Its buttons are about the whole lesson, whichever page it was opened on.
  await menu.getByRole('button', { name: 'Turn into a lesson' }).click()
  await expect(page).toHaveURL(/\/import\/review$/)
})

test('the menu of a lesson opens at its border from the keyboard', async ({ page }) => {
  const { border, menu } = await openAtLastPart(page)
  await border.focus()
  await page.keyboard.press('Enter')
  const a = await clickable(page, border)
  await expectMenuAt(page, menu, { x: a.left + 8, y: a.top + 8 })
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
})

/** Drags a corner of the border being adjusted: 0 top left, 1 top right, 2 bottom right, 3 bottom
 * left. */
async function dragCorner(page: Page, on: Locator, k: number, dx: number, dy: number) {
  const corner = on.locator('.cursor-move').nth(k)
  await corner.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const c = (await corner.boundingBox())!
  const [x, y] = [c.x + c.width / 2, c.y + c.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}

test('Adjust the border changes the part of the lesson its menu was opened on', async ({
  page,
}) => {
  const { p3, border, menu } = await openAtLastPart(page)
  const first = page.getByTestId('page-1').getByRole('button', { name: 'Lesson on page 1' })
  const firstBefore = (await first.boundingBox())!
  const before = (await border.boundingBox())!
  await border.click()
  await menu.getByRole('button', { name: 'Adjust the border' }).click()
  await expect(page.locator('.cursor-move')).toHaveCount(4)

  await dragCorner(page, p3, 0, 40, 30)
  await menu.getByRole('button', { name: 'Save the border' }).click()
  await expect(page.locator('.cursor-move')).toHaveCount(0)
  await expect(menu).toBeHidden() // done: not the border's menu again

  await expect.poll(async () => (await border.boundingBox())!.width).toBeLessThan(before.width - 30)
  expect((await first.boundingBox())!.width).toBeCloseTo(firstBefore.width, 0)
})

/** Draw a border over text without a diagram and turn it into a lesson; the server finds no
 * board in it. */
async function drawWithoutBoard(page: Page, code = 'BOARD_NOT_FOUND') {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({ status: 422, json: { error: { code, message: 'No board.', detail: {} } } }),
  )
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByRole('button', { name: 'Lesson on page 1' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Draw a border' }).click()
  const p1 = page.getByTestId('page-1')
  await p1.scrollIntoViewIfNeeded()
  const box = (await p1.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.32, { steps: 5 })
  await page.mouse.up()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Turn into a lesson' })
    .click()
  await expect(page).toHaveURL(/\/import\/review$/)
}

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

test('a border without a board: a notice, then the text read from the starting position', async ({
  page,
}) => {
  const seen = await mockApi(page)
  await drawWithoutBoard(page)
  await expect(page.getByRole('alert')).toContainText('We couldn’t find a board in this selection')
  await expect(page.getByRole('link', { name: 'Back to the book' })).toBeVisible()
  expect(seen.extract).toBe('') // nothing is read before the choice

  // Cancelling the reading comes back to the choice, not to another look for a board.
  await page.route('**/api/v1/jobs/job1*', (route) =>
    route.fulfill({ json: { status: 'running', step: 'text' } }),
  )
  const start = page.getByRole('button', { name: 'Read from the starting position' })
  await start.click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('alert')).toContainText('We couldn’t find a board in this selection')
  await page.unroute('**/api/v1/jobs/job1*')
  await page.route('**/api/v1/jobs/job1*', (route) =>
    route.fulfill({ json: { status: 'done', lesson: { ...lesson, id: 'from-pdf' } } }),
  )

  await start.click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)
  expect(seen.extract).toContain(INITIAL_FEN)
})

test('a border without a board: the position can be set up by hand', async ({ page }) => {
  const seen = await mockApi(page)
  await drawWithoutBoard(page)
  await page.getByRole('button', { name: 'Set up the board by hand' }).click()

  const setUp = page.getByRole('region', { name: 'Set up the board' })
  await expect(setUp.getByLabel('FEN')).toHaveValue(INITIAL_FEN)
  // Nothing was read from the page, so there is no read board to go back to.
  await expect(setUp.getByRole('button', { name: 'Back to the board as read' })).toHaveCount(0)
  await setUp.getByLabel('FEN').fill(EXERCISE_FEN)
  await setUp.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)
  expect(seen.extract).toContain(EXERCISE_FEN)
})

test('a border whose board can’t be read opens the editor, with a note', async ({ page }) => {
  await mockApi(page)
  await drawWithoutBoard(page, 'BOARD_INVALID')
  const setUp = page.getByRole('region', { name: 'Set up the board' })
  await expect(setUp.getByRole('alert')).toContainText('We couldn’t read the board in this picture')
  await expect(setUp.getByLabel('FEN')).toHaveValue(INITIAL_FEN)
  await expect(page.getByRole('link', { name: 'Back to the book' })).toBeVisible()
})

test('a border without a board, on a free account: going on costs one lesson', async ({ page }) => {
  await mockApi(page)
  await page.goto('/')
  await page.evaluate(() =>
    localStorage.setItem(
      'pcb-e2e-access',
      JSON.stringify({ has_access: false, status: 'none', free_lessons_left: 2 }),
    ),
  )
  await drawWithoutBoard(page)
  await expect(page.getByTestId('free-lessons-left')).toContainText('2 free lessons left')
  const start = page.getByRole('button', { name: /^Read from the starting position/ })
  await expect(start.getByTestId('free-lessons-mark')).toContainText('2 free left')
  await start.click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('pcb-e2e-access')!).free_lessons_left),
    )
    .toBe(1)
})

const inView = async (page: Page, testId: string) => {
  const box = (await page.getByTestId(testId).boundingBox())!
  const vh = page.viewportSize()!.height
  return box.y < vh * 0.6 && box.y + box.height > vh * 0.3
}

test('the page counter follows the scroll; bookmarks; back from a lesson to its page', async ({
  page,
}) => {
  await mockApi(page)
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(LONG_PDF)
  const counter = page.getByLabel('Page', { exact: true })
  await expect(counter).toHaveValue('1')

  // Scrolling through the book moves the counter, both ways.
  await page.getByTestId('page-7').evaluate((el) => el.scrollIntoView())
  await expect(counter).toHaveValue('7')
  await page.evaluate('scrollBy(0, -400)')
  await expect(counter).toHaveValue('6')
  await expect(page).toHaveURL(/page=6/)

  // Typing a page number goes there.
  await counter.fill('4')
  await counter.press('Enter')
  await expect(counter).toHaveValue('4')
  await expect.poll(() => inView(page, 'page-4')).toBe(true)

  // Bookmark page 4 and page 11, then jump back to them from the list.
  await page.getByRole('button', { name: 'Bookmark page 4' }).click()
  await expect(page.getByRole('button', { name: 'Bookmark page 4' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByTestId('page-4').getByTestId('bookmark-ribbon')).toBeVisible()
  await page.getByTestId('page-11').evaluate((el) => el.scrollIntoView())
  await expect(counter).toHaveValue('11')
  await page.getByRole('button', { name: 'Bookmark page 11' }).click()
  await page.getByRole('button', { name: /Bookmarks|Marks/ }).click()
  const list = page.getByRole('dialog', { name: 'Bookmarks' })
  await expect(list.getByRole('button', { name: /^Page/ })).toHaveText(['Page 4', 'Page 11'])
  await list.getByRole('button', { name: 'Page 4', exact: true }).click()
  await expect(counter).toHaveValue('4')
  await expect(list).toBeHidden()

  // Bookmarks are kept with the book, and the PDF kept in the account (the default) opens
  // the book again without choosing it.
  await expect(page).toHaveURL(/page=4/)
  await page.reload()
  await expect(counter).toHaveValue('4')
  await page.getByRole('button', { name: /Bookmarks|Marks/ }).click()
  await expect(list.getByRole('button', { name: /^Page/ })).toHaveText(['Page 4', 'Page 11'])
  await list.getByRole('button', { name: 'Remove the bookmark on page 11' }).click()
  await expect(list.getByRole('button', { name: /^Page/ })).toHaveText(['Page 4'])
  await page.keyboard.press('Escape')

  // Load the position on page 9, then come back: the book opens at page 9 with it in view.
  await counter.fill('9')
  await counter.press('Enter')
  const position = page.getByRole('button', { name: 'Position on page 9' })
  await position.scrollIntoViewIfNeeded()
  await position.click()
  await page
    .getByRole('dialog', { name: 'Position' })
    .getByRole('button', { name: 'Just load the position' })
    .click()
  await page.getByRole('button', { name: 'Open in Explore' }).click()
  await page.evaluate('scrollTo(0, 0)')
  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(page).toHaveURL(/\/book\/.*page=9/)
  await expect(counter).toHaveValue('9')
  await expect(position).toBeInViewport()
  await expect(position).toHaveClass(/region-returned/)

  // It stays there when the pages change size right after (a scroll bar that appears).
  const { width, height } = page.viewportSize()!
  await page.setViewportSize({ width: Math.min(width - 40, 820), height })
  await page.waitForTimeout(300)
  await expect(position).toBeInViewport()
  await expect(counter).toHaveValue('9')
})

test('opening a book says what is happening', async ({ page }) => {
  await mockApi(page)
  // Slow the PDF reader and the lesson finder down, so each step can be seen.
  await page.route('**/pdf.worker*', async (route) => {
    await new Promise((r) => setTimeout(r, 1500))
    await route.continue()
  })
  await page.route('**/api/v1/regions', async (route) => {
    await new Promise((r) => setTimeout(r, 1500))
    await route.fallback()
  })
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)

  const steps = page.getByTestId('open-steps')
  await expect(steps).toBeVisible()
  await expect(steps.locator('li[data-state="now"]')).toHaveText(/Opening the PDF/)
  await expect(steps.getByText('Uploading the PDF to your account')).toBeVisible()

  // The viewer, while its first pages are searched for lessons.
  await expect(page.getByTestId('finding-status')).toContainText('Looking for lessons on page')
  await expect(page.getByRole('button', { name: 'Lesson on page 1' }).first()).toBeVisible()
  await expect(page.getByTestId('finding-status')).toHaveCount(0)
})

test('at the end of a book lesson, Next lesson takes the next one on the pages to its review', async ({
  page,
}) => {
  await mockApi(page, { page2Lesson: true })
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await page.getByRole('button', { name: 'Lesson on page 1' }).first().click()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Turn into a lesson' })
    .click()
  await page
    .getByRole('region', { name: 'Check the board' })
    .getByRole('button', { name: 'Looks right, read the text' })
    .click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)

  // Read to the end without guessing.
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  const end = page.getByTestId('lesson-end')
  await end.getByRole('button', { name: 'Next lesson in the book →' }).click()

  // The viewer finds the lesson on page 2 and cuts it out for the board review.
  await expect(page).toHaveURL(/\/import\/review$/)
  const review = page.getByRole('region', { name: 'Check the board' })
  await expect(review.getByLabel('FEN')).toHaveValue(EXERCISE_FEN)
})

test('Next lesson in the book keeps the way back to the library', async ({ page }) => {
  await mockApi(page, { page2Lesson: true })
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await page.getByRole('button', { name: 'Lesson on page 1' }).first().click()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Turn into a lesson' })
    .click()
  const review = page.getByRole('region', { name: 'Check the board' })
  await review.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*back=/)

  // Opened from the library this time, and read to the end without guessing.
  await page.goto('/library')
  await page.getByRole('link', { name: /^Start:/ }).click()
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  await page
    .getByTestId('lesson-end')
    .getByRole('button', { name: 'Next lesson in the book →' })
    .click()

  await expect(page).toHaveURL(/\/import\/review$/)
  await review.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?/)
  await page.getByRole('link', { name: 'Library', exact: true }).click()
  await expect(page).toHaveURL(/\/library$/)
})

test('without the plan, the buttons that make a lesson show the free lessons left, then a lock', async ({
  page,
}) => {
  await mockApi(page, { page2Lesson: true })
  await page.goto('/')
  await page.evaluate(() =>
    localStorage.setItem(
      'pcb-e2e-access',
      JSON.stringify({ has_access: false, status: 'none', free_lessons_left: 1 }),
    ),
  )
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await page.getByRole('button', { name: 'Lesson on page 1' }).first().click()
  const turn = page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Turn into a lesson' })
  await expect(turn.getByTestId('free-lessons-mark')).toContainText('1 free left')
  await turn.click()
  const read = page
    .getByRole('region', { name: 'Check the board' })
    .getByRole('button', { name: 'Looks right, read the text' })
  await expect(read.getByTestId('free-lessons-mark')).toContainText('1 free left')
  await read.click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)

  // That was the last free one: Next lesson in the book shows a lock and opens the offer.
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  const next = page
    .getByTestId('lesson-end')
    .getByRole('button', { name: /^Next lesson in the book/ })
  await expect(next.getByTestId('lesson-lock')).toBeVisible()
  // From the keyboard: on the iPhone the page still settles from the text's smooth scroll to
  // the last move, and a mouse click can land on the card instead of the button.
  await next.focus()
  await page.keyboard.press('Enter')
  const paywall = page.getByTestId('paywall')
  await expect(paywall).toBeVisible()
  await expect(page).toHaveURL(/\/lesson\/from-pdf/)
  await expect(paywall.getByRole('heading')).toHaveText('You’ve made your 3 free lessons')
  await paywall.getByRole('button', { name: 'Close' }).click()
  await expect(paywall).toBeHidden()

  // So does Read the text too, on a position loaded from the book.
  await page.getByRole('link', { name: 'Back to the book' }).click()
  const position = page.getByRole('button', { name: /^Lesson on page 2/ }).first()
  await position.scrollIntoViewIfNeeded()
  await position.click()
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  await expect(
    menu.getByRole('button', { name: /^Turn into a lesson/ }).getByTestId('lesson-lock'),
  ).toBeVisible()
  await menu.getByRole('button', { name: 'Just load the position' }).click()
  await expect(page).toHaveURL(/\/import\/review$/)
  const readToo = page.getByRole('button', { name: /^Read the text too/ })
  await expect(readToo.getByTestId('lesson-lock')).toBeVisible()
  await readToo.click()
  await expect(paywall.getByRole('heading')).toHaveText('You’ve made your 3 free lessons')
  await expect(page).toHaveURL(/\/import\/review$/)
})

test('a lesson read to its end is marked done on the page, apart from one only made', async ({
  page,
}) => {
  await mockApi(page)
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await page.getByRole('button', { name: 'Lesson on page 1' }).first().click()
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Turn into a lesson' })
    .click()
  await page
    .getByRole('region', { name: 'Check the board' })
    .getByRole('button', { name: 'Looks right, read the text' })
    .click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)

  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await page.getByLabel('Guess the move as').filter({ visible: true }).uncheck()
  await page.getByRole('button', { name: 'End of line (End)' }).click()
  await expect(page.getByTestId('lesson-end')).toBeVisible()
  await page.waitForTimeout(300) // progress is saved shortly after the end

  await page.getByRole('link', { name: 'Back to the book' }).click()
  await expect(
    page.getByRole('button', { name: 'Lesson on page 1, lesson done' }).first(),
  ).toBeVisible()
  const mark = page.getByTestId('lesson-mark')
  await expect(mark).toHaveText('✓ Done')
  await expect(mark).toHaveAttribute('data-state', 'finished')
  await expect(page.locator('.region-finished').first()).toBeVisible()
})

test('menus stay on screen on a narrow page', async ({ page }) => {
  await mockApi(page)
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByRole('button', { name: 'Lesson on page 1' }).first()).toBeVisible()
  const width = page.viewportSize()!.width
  const onScreen = async (name: string) => {
    const box = (await page.getByRole('dialog', { name }).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
  }

  // A border in the left column: its menu opens at the border's right edge.
  await page.getByRole('button', { name: 'Draw a border' }).click()
  const p1 = page.getByTestId('page-1')
  await p1.scrollIntoViewIfNeeded()
  const box = (await p1.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.04, box.y + box.height * 0.1)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByRole('dialog', { name: 'Lesson' })).toBeVisible()
  await onScreen('Lesson')
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Remove this border' })
    .click()

  await page.getByRole('button', { name: /Bookmarks|Marks/ }).click()
  await onScreen('Bookmarks')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Book ▾' }).click()
  await onScreen('Book')
})

// Where the diagram is on page 1 of the book of games, when it has one (squares of 20 pt).
const DIAGRAM = { box: [0.36, 0.55, 0.36 + 160 / 595, 0.55 + 160 / 842] }

/** A four-page book of games with a title and no diagram, made here: "Game 1" to "Game 4", each
 * 30% down its page, after the end of the game before it. `diagram`: one inside "Game 1". */
function gamesPdf(diagram = false): Buffer {
  const [w, h, size] = [595, 842, 11]
  const note = 'White has more room here and can wait. Black must find a plan before the end.'
  const text = (s: string, x: number, top: number) =>
    `BT /F1 ${size} Tf ${x.toFixed(1)} ${(h - top * h - size).toFixed(1)} Td (${s}) Tj ET\n`
  /** An empty board with the numbers left of it and the letters under it. */
  const board = () => {
    const [x0, y0, x1] = DIAGRAM.box
    const square = ((x1 - x0) * w) / 8
    const [left, top] = [x0 * w, h - y0 * h]
    let s = `${left} ${top - 8 * square} ${8 * square} ${8 * square} re S\n0.6 g\n`
    for (let r = 0; r < 8; r++)
      for (let f = 1 - (r % 2); f < 8; f += 2)
        s += `${left + f * square} ${top - (r + 1) * square} ${square} ${square} re f\n`
    s += '0 g\n'
    for (let k = 0; k < 8; k++) {
      const middle = (k + 0.5) * square
      s += text(String(8 - k), left - 12, y0 + (middle - size / 2) / h)
      s += text('abcdefgh'[k], left + middle - 3, y0 + (8 * square + 2) / h)
    }
    return s
  }
  const pages = [1, 2, 3, 4].map((n) => {
    let s = ''
    for (let y = 0.07; y < 0.27; y += 0.02) s += text(note, 80, y)
    s += text(`Game ${n}`, 278, 0.3) + text('Smith - Jones', 262, 0.32)
    s += text('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6', 80, 0.35)
    for (let y = 0.37; y < 0.88; y += 0.02) {
      if (diagram && n === 1 && y > DIAGRAM.box[1] - 0.02 && y < DIAGRAM.box[3] + 0.02) continue
      s += text(note, 80, y)
    }
    return diagram && n === 1 ? s + board() : s
  })
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count 4 /Kids [${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...pages.flatMap((s, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${5 + 2 * i} 0 R ` +
        '/Resources << /Font << /F1 3 0 R >> >> >>',
      `<< /Length ${s.length} >>\nstream\n${s}endstream`,
    ]),
  ]
  let pdf = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const start = pdf.length
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
    return start
  })
  const xref = pdf.length
  pdf += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n`
  pdf += at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

/** Opens that book. The server finds the title on page 1 and misses the others. */
async function openGames(page: Page, diagram = false) {
  const seen = await mockApi(page)
  const whole = [0.12, 0.06, 0.88, 0.9]
  const columns = [[0.12, 0.88]]
  await page.route('**/api/v1/regions', (route) => {
    const first = (route.request().postData() ?? '').includes('"Game 1"')
    const regions = [
      {
        id: 't1-300',
        boxes: [[0.12, 0.296, 0.88, 0.9]],
        boardBox: null,
        kind: 'lesson',
        score: 1,
        continues: true,
      },
      ...(diagram
        ? [
            {
              id: 'r1',
              boxes: [[0.12, 0.54, 0.88, 0.9]],
              boardBox: DIAGRAM.box,
              kind: 'lesson',
              score: 1,
              continues: false,
            },
          ]
        : []),
    ]
    return route.fulfill({
      json: first
        ? { regions, columns, lead: [0.12, 0.06, 0.88, 0.28], gameLead: null, rest: [] }
        : { regions: [], columns, lead: whole, gameLead: null, rest: [] },
    })
  })
  let boards = 0
  await page.route('**/api/v1/board', (route) => {
    boards++
    return route.fulfill({ status: 500, json: {} })
  })
  await page.goto('/book')
  await page
    .getByLabel('PDF book')
    .setInputFiles({ name: 'games.pdf', mimeType: 'application/pdf', buffer: gamesPdf(diagram) })
  await expect(page.getByRole('button', { name: 'Lesson on page 1' }).first()).toBeVisible()
  await expect(page.getByTestId('finding-status')).toHaveCount(0)
  return { seen, boards: () => boards }
}

/** Brings a height of a page of the book (a page fraction) to the middle of the screen. */
async function scrollTo(page: Page, n: number, y: number) {
  const el = page.getByTestId(`page-${n}`)
  await el.evaluate(async (e, at) => {
    // A message that just came or went under the header moves the page for a frame.
    const settled = async () => {
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r))
    }
    await settled()
    const r = e.getBoundingClientRect()
    window.scrollBy({ top: r.top + at * r.height - innerHeight / 2, behavior: 'instant' })
    await settled()
  }, y)
  return (await el.boundingBox())!
}

/** Clicks a page of the book at a point (page fractions), scrolled to the middle of the screen. */
async function clickPage(page: Page, n: number, x: number, y: number) {
  const b = await scrollTo(page, n, y)
  await page.mouse.click(b.x + x * b.width, b.y + y * b.height)
}

test('a game without a diagram has its own border and is read from move 1', async ({ page }) => {
  const { seen, boards } = await openGames(page)
  await clickPage(page, 1, 0.5, 0.5)
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  await expect(menu.getByRole('button', { name: 'Just load the position' })).toHaveCount(0)
  await menu.getByRole('button', { name: 'Turn into a lesson' }).click()
  await expect(page).toHaveURL(/\/import\/review$/)
  await expect(page.getByRole('alert')).toContainText('This game starts from move 1')
  await page.getByRole('button', { name: 'Read from the starting position' }).click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)
  expect(seen.extract).toContain(INITIAL_FEN)
  expect(seen.extract).toContain('Smith - Jones')
  expect(boards()).toBe(0) // there is no board to look for
})

test('a diagram inside a game is not sent to be read, nor the letters and numbers around it', async ({
  page,
}) => {
  // The picture that is sent, looked at in the browser: WebKit doesn't hand Playwright the bytes.
  await page.addInitScript(() => {
    const send = window.fetch
    window.fetch = async (to, init) => {
      const image = init?.body instanceof FormData ? init.body.get('image') : null
      if (String(to).includes('/extract') && image instanceof Blob) {
        const url = URL.createObjectURL(image)
        const img = new Image()
        img.src = url
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const rows = Array.from({ length: canvas.height }, () => 0)
        for (let i = 0; i < data.length; i += 4)
          if (data[i] < 128) rows[Math.floor(i / 4 / canvas.width)]++
        Object.assign(window, { sentRows: rows })
      }
      return send(to, init)
    }
  })
  const { seen } = await openGames(page, true)
  await clickPage(page, 1, 0.5, 0.45)
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Turn into a lesson' })
    .click()
  await page.getByRole('button', { name: 'Read from the starting position' }).click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf/)
  const rows = await page.evaluate(() => (window as unknown as { sentRows: number[] }).sentRows)
  // The border goes from 0.296 to 0.9 of the page.
  const ink = (from: number, to: number) =>
    rows
      .slice(
        Math.round(((from - 0.296) / 0.604) * rows.length),
        Math.round(((to - 0.296) / 0.604) * rows.length),
      )
      .reduce((a, b) => a + b, 0)
  const [, top, , bottom] = DIAGRAM.box
  expect(ink(top - 0.004, bottom + 0.02)).toBe(0)
  expect(ink(0.37, 0.52)).toBeGreaterThan(1000)
  expect(ink(bottom + 0.03, 0.88)).toBeGreaterThan(1000)
  // Nor in the text that the PDF itself has.
  const layer = JSON.parse(/\[\{"text".*?\}\]/s.exec(seen.extract)![0]) as { text: string }[]
  expect(layer.map((t) => t.text).filter((t) => /^[a-h1-8]$/.test(t))).toEqual([])
})

test('a reader starts a lesson at a title, then at the titles like it, and joins it again', async ({
  page,
}) => {
  await openGames(page)
  const on = (n: number) => page.getByTestId(`page-${n}`).getByTestId('region')
  await expect(on(2)).toHaveCount(1) // the game from page 1 runs on over the next title

  // Clicked on the title: from there on it is a lesson of its own.
  await clickPage(page, 2, 0.5, 0.327)
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  await menu.getByRole('button', { name: 'Split here' }).click()
  await expect(on(2)).toHaveCount(2)
  const started = page.getByRole('button', { name: 'Lesson on page 2' })
  await expect(started).toHaveCount(1)
  const p2 = (await page.getByTestId('page-2').boundingBox())!
  const top = ((await started.boundingBox())!.y - p2.y) / p2.height
  expect(top).toBeGreaterThan(0.285)
  expect(top).toBeLessThan(0.31) // at "Game 2", the line above the names

  // The same on the other pages, in one go. Undo takes it back.
  const notice = page.getByTestId('border-notice')
  await expect(notice).toContainText('2 more titles in the book look like this one.')
  await expect(on(3)).toHaveCount(0)
  await notice.getByRole('button', { name: 'Start borders there too' }).click()
  await expect(on(3)).toHaveCount(1)
  await expect(on(4)).toHaveCount(1)
  await notice.getByRole('button', { name: 'Undo' }).click()
  await expect(on(3)).toHaveCount(0)
  await expect(on(2)).toHaveCount(2)

  // It is saved with the book.
  await page.reload()
  await expect(on(2)).toHaveCount(2)
  await expect(on(3)).toHaveCount(0)

  // Joined again with the game above it.
  await clickPage(page, 2, 0.5, 0.5)
  await menu.getByRole('button', { name: 'Join with the lesson above' }).click()
  await expect(on(2)).toHaveCount(1)

  // Text in no border has a menu too; a click next to it closes the menu and opens none.
  await clickPage(page, 3, 0.5, 0.306)
  const own = page.getByRole('dialog', { name: 'Page' })
  await expect(own.getByRole('button', { name: 'Start a border here' })).toBeVisible()
  await clickPage(page, 3, 0.5, 0.2)
  await expect(own).toBeHidden()
})

test('what the reader sees about the borders is saved: a reload right after it changes nothing', async ({
  page,
}) => {
  await openGames(page)
  const on3 = page.getByTestId('page-3').getByTestId('region')
  const notice = page.getByTestId('border-notice')
  for (let round = 0; round < 4; round++) {
    await expect(on3).toHaveCount(0)
    await clickPage(page, 3, 0.5, 0.306)
    await page
      .getByRole('dialog', { name: 'Page' })
      .getByRole('button', { name: 'Start a border here' })
      .click()
    await expect(on3).toHaveCount(1)
    if (round % 2) {
      await notice.getByRole('button', { name: 'Undo' }).click()
      await expect(on3).toHaveCount(0)
    }
    await page.reload()
    await expect(page.getByTestId('page-1').getByTestId('region')).toHaveCount(1)
    await expect(on3).toHaveCount(round % 2 ? 0 : 1)
    if (round % 2) continue
    // Away again, through the border's own menu.
    await clickPage(page, 3, 0.5, 0.5)
    await page
      .getByRole('dialog', { name: 'Lesson' })
      .getByRole('button', { name: 'Remove this border' })
      .click()
    await expect(on3).toHaveCount(0)
    await expect(page.getByTestId('saving-border')).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('page-1').getByTestId('region')).toHaveCount(1)
  }
})

test('a border drawn by hand joins the lesson above; where that can’t be done, the menu says why', async ({
  page,
}) => {
  await openGames(page)
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  const join = menu.getByRole('button', { name: 'Join with the lesson above' })

  // The first lesson of the book: greyed out, with the reason in words. The keyboard reaches it.
  await clickPage(page, 1, 0.5, 0.5)
  await expect(join).toHaveAttribute('aria-disabled', 'true')
  await expect(menu.getByText('There is no lesson above it')).toBeInViewport()
  await join.focus()
  await expect(join).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible() // nothing happened
  await page.keyboard.press('Escape')

  // One drawn on page 3 joins the game that starts on page 1. Undo brings it back.
  const on3 = page.getByTestId('page-3').getByTestId('region')
  await page.getByRole('button', { name: 'Draw a border' }).click()
  const box = await scrollTo(page, 3, 0.16)
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.06)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.27, { steps: 5 })
  await page.mouse.up()
  await expect(on3).toHaveAttribute('aria-label', 'Lesson on page 3')
  await expect(join).not.toHaveAttribute('aria-disabled')
  await join.click()
  await expect(on3).toHaveAttribute('aria-label', 'Lesson on page 1')
  const notice = page.getByTestId('border-notice')
  await expect(notice).toContainText('Joined with the lesson above.')
  await notice.getByRole('button', { name: 'Undo' }).click()
  await expect(on3).toHaveAttribute('aria-label', 'Lesson on page 3')
  await expect(page.getByTestId('page-2').getByTestId('region')).toHaveCount(1)
})

test('the menus close on a click outside them, also outside the book', async ({ page }) => {
  await openGames(page)
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  const { height } = page.viewportSize()!
  const outside: [string, () => Promise<void>][] = [
    ['the header', () => page.getByText('/ 4', { exact: true }).click()],
    ['beside the pages', () => page.mouse.click(3, height - 40)],
    ['another page', () => clickPage(page, 2, 0.03, 0.5)],
    ['Escape', () => page.keyboard.press('Escape')],
  ]
  for (const [where, click] of outside) {
    await clickPage(page, 1, 0.5, 0.5)
    await expect(menu, where).toBeVisible()
    await click()
    await expect(menu, where).toBeHidden()
  }
  const book = page.getByRole('dialog', { name: 'Book' })
  await page.getByRole('button', { name: 'Book ▾' }).click()
  await expect(book).toBeVisible()
  await page.mouse.click(3, height - 40)
  await expect(book).toBeHidden()
})

test('a border being adjusted: Enter saves it at once, Escape and Cancel leave it', async ({
  page,
}) => {
  await openGames(page)
  const p1 = page.getByTestId('page-1')
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  const border = p1.getByTestId('region')
  const handles = page.locator('.cursor-move')
  const width = async () => (await border.boundingBox())!.width
  const adjust = async () => {
    await clickPage(page, 1, 0.5, 0.5)
    await menu.getByRole('button', { name: 'Adjust the border' }).click()
    await expect(handles).toHaveCount(4)
    await dragCorner(page, p1, 2, -40, -30)
  }
  const before = await width()

  // Left as it was, and the border's menu does not come back.
  for (const leave of [
    () => page.keyboard.press('Escape'),
    () => menu.getByRole('button', { name: 'Cancel' }).click(),
  ]) {
    await adjust()
    expect(await width()).toBeLessThan(before - 30)
    await leave()
    await expect(handles).toHaveCount(0)
    await expect(menu).toBeHidden()
    expect(await width()).toBeCloseTo(before, 0)
  }

  // A click beside the border does not throw the new size away.
  await adjust()
  await clickPage(page, 1, 0.5, 0.02)
  await clickPage(page, 1, 0.5, 0.45)
  await expect(handles).toHaveCount(4)

  // Saved with Enter: from then on, no frame shows the old size.
  const after = await width()
  await border.evaluate((el) => {
    const seen: number[] = []
    Object.assign(window, { seen })
    const look = () => {
      seen.push(el.getBoundingClientRect().width)
      if (seen.length < 40) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.keyboard.press('Enter')
  await expect(handles).toHaveCount(0)
  await expect(menu).toBeHidden()
  await expect.poll(() => page.evaluate<number>('seen.length')).toBe(40)
  for (const w of await page.evaluate<number[]>('seen')) expect(w).toBeCloseTo(after, 0)
  await expect(page.getByTestId('saving-border')).toHaveCount(0)
  await page.reload()
  await expect(border).toHaveCount(1)
  expect(await width()).toBeCloseTo(after, 0)
})

test('a border cut in two can be made larger again', async ({ page }) => {
  await openGames(page)
  const p1 = page.getByTestId('page-1')
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  const heights = async () => {
    const h = (await p1.boundingBox())!.height
    const all = await p1.getByTestId('region').all()
    return Promise.all(all.map(async (r) => (await r.boundingBox())!.height / h))
  }
  const [whole] = await heights()
  await clickPage(page, 1, 0.5, 0.376)
  await menu.getByRole('button', { name: 'Split here' }).click()
  await expect(p1.getByTestId('region')).toHaveCount(2)
  const [upper, lower] = await heights()
  expect(upper).toBeLessThan(0.1)
  expect(upper + lower).toBeCloseTo(whole, 1)

  await clickPage(page, 1, 0.3, 0.33)
  await menu.getByRole('button', { name: 'Adjust the border' }).click()
  await dragCorner(page, p1, 2, 0, 90)
  const [larger] = await heights()
  expect(larger).toBeGreaterThan(upper + 0.05)
  await menu.getByRole('button', { name: 'Save the border' }).click()
  await expect(menu).toBeHidden()
  await expect(page.getByTestId('saving-border')).toHaveCount(0)
  expect((await heights())[0]).toBeCloseTo(larger, 2)
  await page.reload()
  await expect(p1.getByTestId('region')).toHaveCount(2)
  expect((await heights())[0]).toBeCloseTo(larger, 2)
})

test('Split here inside a diagram does not cut the board', async ({ page }) => {
  await mockApi(page)
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  const p1 = page.getByTestId('page-1')
  await expect(p1.getByTestId('region')).toHaveCount(1)
  await expect(page.getByTestId('finding-status')).toHaveCount(0)
  await clickPage(page, 1, 0.5, 0.42) // on the second rank
  await page
    .getByRole('dialog', { name: 'Lesson' })
    .getByRole('button', { name: 'Split here' })
    .click()
  await expect(page.getByTestId('border-notice')).toContainText('A border already starts here.')
  await expect(p1.getByTestId('region')).toHaveCount(1)
})

test('a click on a page that is still being looked at says so', async ({ page }) => {
  await mockApi(page)
  let ready = () => {}
  const looked = new Promise<void>((r) => (ready = r))
  await page.route('**/api/v1/regions', async (route) => {
    await looked
    await route.fallback()
  })
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByTestId('finding-status')).toBeVisible()
  await clickPage(page, 1, 0.5, 0.2)
  await expect(page.getByTestId('border-notice')).toContainText('Still looking for lessons')
  ready()
  await expect(page.getByRole('button', { name: 'Lesson on page 1' }).first()).toBeVisible()
  await clickPage(page, 1, 0.5, 0.2)
  await expect(page.getByRole('dialog', { name: 'Page' })).toBeVisible()
})
