// SPDX-License-Identifier: GPL-3.0-or-later
// The guided tours of the book viewer and Study mode (PRD §26). The other browser tests start as
// readers who have seen both (e2e/fixtures/signed-in.json); these start as new ones.
import { expect, test, type Locator, type Page } from '@playwright/test'

const PDF = new URL('./fixtures/book.pdf', import.meta.url).pathname
const NOTHING = { regions: [], columns: [[0.1, 0.9]], lead: null }
const LESSON = {
  regions: [
    {
      id: 'r1',
      boxes: [[0.1016, 0.3719, 0.8896, 0.9156]],
      boardBox: [0.3304, 0.3756, 0.6687, 0.6144],
      kind: 'lesson',
      score: 1,
      continues: false,
    },
  ],
  columns: [[0.1016, 0.8896]],
  lead: null,
}

const account = { name: 'pcb-e2e-account', value: 'reader@example.com' }
const newReader = (localStorage: { name: string; value: string }[]) => ({
  cookies: [],
  origins: [{ origin: 'http://localhost:4173', localStorage }],
})
test.use({ storageState: newReader([account]) })

const card = (page: Page) => page.getByTestId('tour-card')
const press = (page: Page, name: string) =>
  card(page).getByRole('button', { name, exact: true }).click()

/** The card is all on screen, and what is lit is where the thing is. */
async function wellPlaced(page: Page, thing?: Locator) {
  const { width, height } = page.viewportSize()!
  const box = (await card(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width)
  expect(box.y + box.height).toBeLessThanOrEqual(height)
  if (!thing) return
  await expect(async () => {
    const [lit, at] = [
      (await page.getByTestId('tour-lit').first().boundingBox())!,
      (await thing.boundingBox())!,
    ]
    expect(Math.abs(lit.x - at.x)).toBeLessThan(12)
    expect(Math.abs(lit.width - at.width)).toBeLessThan(24)
  }).toPass()
}

async function openBook(page: Page, page1: object) {
  await page.route('**/api/v1/regions', (route) =>
    route.fulfill({
      json: (route.request().postData() ?? '').includes('Chapter 2') ? page1 : NOTHING,
    }),
  )
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByRole('heading', { name: 'Endgame Studies (sample)' })).toBeAttached()
}

test('the PDF view: every step, the border’s real menu, and it stays away after', async ({
  page,
}) => {
  await openBook(page, LESSON)
  await expect(card(page)).toContainText('Each lesson has a border')
  await expect(card(page)).toContainText('“Turn into a lesson”')
  await wellPlaced(page, page.getByTestId('region').first())

  await press(page, 'Next')
  await expect(card(page)).toContainText('A border isn’t quite right?')
  const menu = page.locator('[data-tour="border-menu"]')
  await expect(menu).toContainText('Split here')
  // The menu is what is lit, not dimmed with the page.
  await wellPlaced(page, menu)

  await press(page, 'Next')
  await expect(card(page)).toContainText('A lesson has no border?')
  await expect(menu).toHaveCount(0)
  await wellPlaced(page, page.locator('[data-tour="draw"]'))
  await press(page, 'Back')
  await expect(menu).toBeVisible()
  await press(page, 'Next')
  await press(page, 'Next')
  await expect(card(page)).toContainText('Find your way around')
  await press(page, 'Next')
  await expect(card(page)).toContainText('More in these two')
  await press(page, 'Done')
  await expect(card(page)).toHaveCount(0)

  // The page works as before: a press on the border opens its menu.
  await page.getByTestId('region').first().click()
  await expect(page.getByRole('dialog', { name: 'Lesson' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByTestId('region').first()).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(card(page)).toHaveCount(0)

  // The "?" sheet has it.
  await page.getByRole('button', { name: 'Help (?)' }).click()
  const sheet = page.getByRole('dialog', { name: 'Help' })
  await expect(sheet).toContainText('A dashed border is a guess')
  await sheet.getByRole('button', { name: 'Take the tour' }).click()
  await expect(sheet).toBeHidden()
  await expect(card(page)).toContainText('Each lesson has a border')
})

test('a book page without lessons: the tour says what will come', async ({ page }) => {
  await openBook(page, NOTHING)
  await expect(card(page)).toContainText('As you scroll, the app looks for lessons')
  await expect(page.getByTestId('tour-lit')).toHaveCount(0)
  await press(page, 'Next')
  await expect(card(page)).toContainText('Its menu fixes that too')
  await press(page, 'Next')
  await wellPlaced(page, page.locator('[data-tour="draw"]'))
})

test('Study mode: every step, on what it is about', async ({ page }) => {
  await page.goto('/lesson/sample?mode=study')
  await expect(card(page)).toContainText('Find the book’s next move')
  await expect(card(page)).toContainText('Take a hint')
  await expect(page.getByTestId('tour-lit')).toHaveCount(2)
  await wellPlaced(page, page.locator('[data-tour="board"]'))
  for (const [title, name] of [
    ['The text moves the board', 'study-text'],
    ['Go through the moves', 'moves'],
    [
      'Study it your way',
      page.viewportSize()!.width < 1024 ? 'study-options-button' : 'study-options',
    ],
    ['Go on from any position', 'modes'],
    ['More in these two', 'lesson-menu'],
  ]) {
    await press(page, 'Next')
    await expect(card(page)).toContainText(title)
    await wellPlaced(page, page.locator(`[data-tour="${name}"]`))
  }
  await expect(card(page)).toContainText('6 of 6')
  await press(page, 'Done')
  await expect(card(page)).toHaveCount(0)
  // The board is the reader's.
  await page.getByRole('button', { name: 'Hint' }).click()
  await expect(page.getByTestId('hint-text')).toBeVisible()
})

test('with the keyboard: the page’s keys wait, Escape skips, and Study is not new again', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'a keyboard')
  await page.goto('/lesson/sample?mode=study')
  await expect(card(page)).toBeVisible()
  const next = card(page).getByRole('button', { name: 'Next' })
  await expect(next).toBeFocused()
  // "h" would give a hint, "?" would open the sheet, and F would turn the board.
  for (const key of ['h', '?', 'f']) await page.keyboard.press(key)
  await expect(page.getByTestId('hint-text')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(card(page)).toContainText('The text moves the board')
  await expect(next).toBeFocused()
  // Back to the first step, where there is no Back: the focus goes to Next.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(card(page)).toContainText('Find the book’s next move')
  await expect(next).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await page.keyboard.press('h')
  await expect(page.getByTestId('hint-text')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('guess-bar')).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(card(page)).toHaveCount(0)

  // From Explore, the "?" sheet's tour goes to Study first.
  await page.getByRole('tab', { name: 'Explore' }).click()
  await page.keyboard.press('?')
  await page.getByRole('button', { name: 'Take the tour' }).click()
  await expect(card(page)).toContainText('Find the book’s next move')
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveText('Study')
})

test('seen on one device, it is not shown on another one with the same account', async ({
  page,
}) => {
  await page.goto('/lesson/sample?mode=study')
  await expect(card(page)).toBeVisible()
  await press(page, 'Skip')
  await expect(card(page)).toHaveCount(0)
  await page.waitForTimeout(500) // saving to the account
  // Another browser: nothing remembered here, but the account knows.
  await page.evaluate(() => localStorage.removeItem('pcb-tour:study'))
  await page.reload()
  await expect(page.getByTestId('guess-bar')).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(card(page)).toHaveCount(0)
})

test.describe('signed out', () => {
  test.use({ storageState: newReader([]) })
  test('the sample lesson has the tour too, once', async ({ page }) => {
    await page.goto('/sample')
    await expect(card(page)).toContainText('Find the book’s next move')
    await press(page, 'Skip')
    await page.reload()
    await expect(page.getByTestId('guess-bar')).toBeVisible()
    await page.waitForTimeout(1000)
    await expect(card(page)).toHaveCount(0)
  })
})

test('from right to left, the card and its buttons turn around', async ({ page }) => {
  await page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => (document.documentElement.dir = 'rtl')),
  )
  await page.goto('/lesson/sample?mode=study')
  await expect(card(page)).toBeVisible()
  await wellPlaced(page, page.locator('[data-tour="board"]'))
  const [skip, next] = await Promise.all(
    ['Skip', 'Next'].map((name) => card(page).getByRole('button', { name }).boundingBox()),
  )
  expect(skip!.x).toBeGreaterThan(next!.x)
})
