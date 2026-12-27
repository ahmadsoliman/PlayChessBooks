// SPDX-License-Identifier: GPL-3.0-or-later
// Whole-book PDF import (PRD §24) with a mocked API: open a PDF, lessons get borders, one
// becomes a Study lesson through the position review, another opens in Explore.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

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

async function mockApi(page: Page, { page2Lesson = false } = {}) {
  const seen = { regions: 0, extract: '' }
  const page2 = page2Lesson
    ? { ...PAGE_2, regions: PAGE_2.regions.map((r) => ({ ...r, kind: 'lesson' })) }
    : PAGE_2
  await page.route('**/api/v1/regions', (route) => {
    seen.regions++
    // The page's own text goes along, so the server can tell lessons from positions.
    const body = route.request().postData() ?? ''
    if (body.includes('Chapter 2')) return route.fulfill({ json: PAGE_1 })
    if (body.includes('White to play and win')) return route.fulfill({ json: page2 })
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
  await page.route('**/api/v1/jobs/job1', (route) =>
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

  // Pointing at one part lights up every part, on every page.
  // (Its left edge, halfway down: clear of the open menu and the sticky header.)
  const lead = page.getByTestId('page-1').getByRole('button', { name: 'Lesson on page 1' })
  await lead.scrollIntoViewIfNeeded()
  const leadBox = (await lead.boundingBox())!
  await page.mouse.move(leadBox.x + 6, leadBox.y + leadBox.height / 2)
  await expect(onP2.first()).toHaveAttribute('data-linked', 'true')
  await expect(onP2.last()).toHaveAttribute('data-linked', 'true')

  // The lesson's menu (on page 1) is open again and can take the part away.
  const menu = page.getByRole('dialog', { name: 'Lesson' })
  await menu.getByRole('button', { name: 'Remove its last part' }).click()
  await expect(onP2).toHaveCount(1)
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
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'running', step: 'text' } }),
  )
  const start = page.getByRole('button', { name: 'Read from the starting position' })
  await start.click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('alert')).toContainText('We couldn’t find a board in this selection')
  await page.unroute('**/api/v1/jobs/job1')
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'done', lesson: { ...lesson, id: 'from-pdf' } } }),
  )

  await start.click()
  await expect(page).toHaveURL(/\/lesson\/from-pdf\?.*mode=study/)
  expect(seen.extract).toContain(INITIAL_FEN)
})

test('a border without a board: the position can be set up by hand', async ({ page }) => {
  const seen = await mockApi(page)
  await drawWithoutBoard(page, 'BOARD_INVALID')
  await expect(page.getByRole('alert')).toContainText('We couldn’t read a board in this selection')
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
