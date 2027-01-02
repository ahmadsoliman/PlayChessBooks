// SPDX-License-Identifier: GPL-3.0-or-later
// Import flow with a mocked API: upload → lesson → library → group → Copy PGN.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const lesson = JSON.parse(
  readFileSync(new URL('../src/fixtures/bishop-vs-pawns.lesson.json', import.meta.url), 'utf8'),
)
const START_FEN = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'

async function mockApi(page: Page, final: object) {
  let polls = 0
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: START_FEN, lowConfidence: ['d5'], flipped: false, sideKnown: true },
    }),
  )
  await page.route('**/api/v1/extract', (route) => {
    // The confirmed position from the review step goes with the image.
    expect(route.request().postData()).toContain(START_FEN)
    return route.fulfill({ status: 202, json: { jobId: 'job1' } })
  })
  await page.route('**/api/v1/jobs/job1*', (route) =>
    route.fulfill({ json: polls++ === 0 ? { status: 'running', step: 'board' } : final }),
  )
}

async function upload(page: Page) {
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  // Review step: the board read from the photo, with the unsure square named.
  const review = page.getByRole('region', { name: 'Check the board' })
  await expect(review.getByTestId('unsure-note')).toContainText('d5')
  await expect(review.getByLabel('FEN')).toHaveValue(START_FEN)
  await review.getByRole('button', { name: 'Looks right, read the text' }).click()
}

test('import a page, find it in the library, group it and copy its PGN', async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/library')
  await expect(page.getByText('No lessons yet')).toBeVisible()

  await mockApi(page, { status: 'done', lesson: { ...lesson, id: 'abc' } })
  await upload(page)
  await expect(page.getByRole('heading', { name: 'Nakamura – Hillarp Persson' })).toBeVisible()
  await expect(page).toHaveURL(/\/lesson\/abc/)

  await page.getByRole('link', { name: 'Library' }).click()
  const card = page.getByRole('listitem', { name: 'Nakamura – Hillarp Persson' })
  await expect(card).toBeVisible()

  await page.getByRole('button', { name: 'New group' }).click()
  await page.getByLabel('Group name').fill('Endgames')
  await page.getByRole('button', { name: 'Create' }).click()
  await card.getByText('More').click()
  await card.getByLabel('Move to group').selectOption({ label: 'Endgames' })
  await expect(page.getByRole('region', { name: 'Endgames' }).getByRole('listitem')).toHaveCount(1)

  const moved = page.getByRole('region', { name: 'Endgames' }).getByRole('listitem')
  await moved.getByText('More').click()
  await moved.getByRole('button', { name: 'Copy PGN' }).click()
  await expect(moved.getByRole('button', { name: 'PGN copied' })).toBeVisible()
  // Only Chromium lets a test read the clipboard.
  if (browserName === 'chromium') {
    const clip = (await page.evaluate('navigator.clipboard.readText()')) as string
    expect(clip).toContain('[White "Nakamura"]')
    expect(clip).toContain('17. Kg6 1-0')
  }

  // Still there after a reload: stored in IndexedDB.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Endgames' }).getByRole('listitem')).toHaveCount(1)
})

test('a reading error explains itself and can open the board in Explore', async ({ page }) => {
  await mockApi(page, {
    status: 'error',
    error: {
      code: 'ILLEGAL_MOVE',
      message: 'The move 2...Ke3 is not legal in this position.',
      detail: { move: '2...Ke3', line: '1... Ke7 2. Kg5', sentence: '1...Ke7 2 Kg5 Ke3' },
    },
    partial: { startFen: START_FEN },
  })
  await upload(page)
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('2...Ke3 is not legal')
  await expect(alert).toContainText('1... Ke7 2. Kg5')
  await alert.getByRole('button', { name: 'Open the board in Explore' }).click()
  await expect(page.getByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Save to library' }).click()
  await expect(page).toHaveURL(/\/lesson\/[0-9a-f-]{36}/)
})

/** Upload a photo whose board the server answers with an error. */
async function uploadUnreadable(page: Page, status: number, code: string, message: string) {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({ status, json: { error: { code, message, detail: {} } } }),
  )
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
}

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

for (const [code, message] of [
  ['BOARD_INVALID', "The diagram doesn't look like a legal position: White has 2 kings"],
  ['BOARD_NOT_FOUND', 'No chess diagram was found in the image.'],
])
  test(`a photo whose board can’t be read opens the editor, with a note (${code})`, async ({
    page,
  }) => {
    await mockApi(page, { status: 'done', lesson: { ...lesson, id: 'by-hand' } })
    await uploadUnreadable(page, 422, code, message)
    const setUp = page.getByRole('region', { name: 'Set up the board' })
    await expect(setUp.getByRole('alert')).toContainText('We couldn’t read the board')
    await expect(setUp.getByRole('alert')).toContainText('set it up by hand')
    await expect(setUp.getByLabel('FEN')).toHaveValue(INITIAL_FEN)
    // The text is read from the position set up by hand.
    await setUp.getByLabel('FEN').fill(START_FEN)
    await setUp.getByRole('button', { name: 'Looks right, read the text' }).click()
    await expect(page).toHaveURL(/\/lesson\/by-hand/)
  })

test('an error that isn’t about the board can be tried again, or the board set up', async ({
  page,
}) => {
  await uploadUnreadable(page, 429, 'RATE_LIMITED', 'Too many pages for now.')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Too many pages for now.')
  await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible()
  await alert.getByRole('button', { name: 'Set up the board by hand' }).click()
  const setUp = page.getByRole('region', { name: 'Set up the board' })
  await expect(setUp.getByLabel('FEN')).toHaveValue(INITIAL_FEN)
  await expect(setUp.getByRole('alert')).toHaveCount(0)
})

test('the review shows only the board part of the photo, or the whole photo', async ({ page }) => {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: {
        fen: START_FEN,
        lowConfidence: [],
        flipped: false,
        sideKnown: true,
        boardBox: [0.25, 0.1, 0.75, 0.9], // 200 x 160 px of a 400 x 200 photo
      },
    }),
  )
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAZAAAADICAIAAABJdyC1AAACAElEQVR42u3UMQ0AAAgEMcC/50cFA0kr4YbrJAXwwUgAGBaAYQGGBWBYAIYFGBaAYQEYFmBYAIYFYFiAYQEYFoBhAYYFYFgAhgUYFoBhARgWYFgAhgVgWIBhARgWgGEBhgVgWIBhARgWgGEBhgVgWACGBRgWgGEBGBZgWACGBWBYgGEBGBaAYQGGBWBYAIYFGBaAYQEYFmBYAIYFYFiAYQEYFoBhAYYFYFiAYQEYFoBhAYYFYFgAhgUYFoBhARgWYFgAhgVgWIBhARgWgGEBhgVgWACGBRgWgGEBGBZgWACGBWBYgGEBGBaAYQGGBWBYgGEBGBaAYQGGBWBYAIYFGBaAYQEYFmBYAIYFYFiAYQEYFoBhAYYFYFgAhgUYFoBhARgWYFgAhgVgWIBhARgWgGEBhgVgWIBhARgWgGEBhgVgWACGBRgWgGEBGBZgWACGBWBYgGEBGBaAYQGGBWBYAIYFGBaAYQEYFmBYAIYFYFiAYQEYFoBhAYYFYFiAYQEYFoBhAYYFYFgAhgUYFoBhARgWYFgAhgVgWIBhARgWgGEBhgVgWACGBRgWgGEBGBZgWACGBWBYgGEBGBaAYQGGBWBYgGEBGBaAYQGGBWBYAIYFGBaAYQEYFmBYAIYFYFiAYQEYFoBhAYYFYFgAhgUYFoBhARgWYFgAhgVgWIBhAdxZVTEEjVPcQrEAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  const review = page.getByRole('region', { name: 'Check the board' })
  const crop = review.getByTestId('board-photo-crop')
  await expect(crop).toBeVisible()
  const { width, height } = (await crop.boundingBox())!
  expect(width / height).toBeCloseTo(200 / 160, 1)
  await review.getByRole('button', { name: 'Show the whole photo' }).click()
  await expect(crop).toHaveCount(0)
  await expect(review.getByAltText('Your photo')).toBeVisible()
  await review.getByRole('button', { name: 'Show only the board' }).click()
  await expect(crop).toBeVisible()
})

test('a page with a move that could not be read still opens, with the problem shown', async ({
  page,
}) => {
  // The reader stopped after White's 2nd move; the rest of the page is kept as text.
  const notes = [
    {
      kind: 'illegalMove',
      nodeId: lesson.root.children[0].children[0].id,
      message: 'The move 2...Ke3 is not legal in this position.',
      move: '2...Ke3',
      sentence: '2 Kg5 Ke3 3 Kf6',
    },
  ]
  await mockApi(page, { status: 'done', lesson: { ...lesson, id: 'soft', readingNotes: notes } })
  await upload(page)
  await expect(page).toHaveURL(/\/lesson\/soft/)
  const box = page.getByTestId('reading-notes')
  await expect(box).toContainText('One part of this page wasn’t read as moves')
  await box.getByRole('button', { name: 'Details' }).click()
  await expect(box).toContainText("Couldn't play 2...Ke3")
  await box.getByRole('button', { name: 'Show' }).click()
  await expect(page).toHaveURL(new RegExp(`node=${notes[0].nodeId}`))

  await page.getByRole('tab', { name: 'Explore' }).click()
  await expect(page.getByTestId('move-tree').getByTestId('reading-stop')).toHaveCount(1)
})

test('a lesson that goes on: add a photo of the next page, its text preselected', async ({
  page,
}) => {
  let extract = ''
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({ json: { fen: START_FEN, lowConfidence: [], flipped: false, sideKnown: true } }),
  )
  // The next page: the end of the lesson at the top of its two columns.
  await page.route('**/api/v1/regions', (route) =>
    route.fulfill({
      json: {
        regions: [],
        columns: [
          [0.05, 0.48],
          [0.52, 0.95],
        ],
        lead: [0.05, 0.05, 0.48, 0.95],
        leadParts: [
          [0.05, 0.05, 0.48, 0.95],
          [0.52, 0.05, 0.95, 0.3],
        ],
        leadContinues: false,
      },
    }),
  )
  await page.route('**/api/v1/extract', (route) => {
    extract = route.request().postData() ?? ''
    return route.fulfill({ status: 202, json: { jobId: 'job1' } })
  })
  let polls = 0
  await page.route('**/api/v1/jobs/job1*', (route) =>
    route.fulfill({
      json:
        polls++ === 0
          ? { status: 'running', step: 'text' }
          : { status: 'done', lesson: { ...lesson, id: 'two-photos' } },
    }),
  )
  await page.goto('/import')
  const photo = await page.screenshot() // any real image will do
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: photo,
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  const review = page.getByRole('region', { name: 'Check the board' })
  await expect(review.getByLabel('FEN')).toHaveValue(START_FEN)

  const more = page.getByRole('region', { name: 'Where the lesson goes on' })
  await more.getByLabel('Next page photo').setInputFiles({
    name: 'next.png',
    mimeType: 'image/png',
    buffer: photo,
  })
  // Both columns' text is offered in turn; the reader confirms each.
  await more.getByRole('button', { name: 'Add this part' }).click()
  await expect(more.getByText('The text goes on in 1 more part')).toBeVisible()
  await more.getByRole('button', { name: 'Add this part' }).click()
  await expect(more.getByText('The text goes on in 2 more parts')).toBeVisible()
  await expect(more.getByRole('button', { name: 'Move part 3 later' })).toBeDisabled()
  await more.getByRole('button', { name: 'Move part 3 earlier' }).click()
  await more.getByRole('button', { name: 'Remove part 3' }).click()
  await expect(more.getByText('The text goes on in 1 more part')).toBeVisible()

  await review.getByRole('button', { name: 'Looks right, read the text' }).click()
  // While the text is read, every part of the lesson is shown.
  await expect(page.getByRole('list', { name: "The lesson's parts" }).getByRole('img')).toHaveCount(
    2,
  )
  await expect(page).toHaveURL(/\/lesson\/two-photos/)
  expect(extract.match(/name="continuations"/g)).toHaveLength(1)
})

test('upload several photos at once, put them in order, take one out', async ({ page }) => {
  let extract = ''
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({ json: { fen: START_FEN, lowConfidence: [], flipped: false, sideKnown: true } }),
  )
  await page.route('**/api/v1/extract', (route) => {
    extract = route.request().postData() ?? ''
    return route.fulfill({ status: 202, json: { jobId: 'job1' } })
  })
  await page.route('**/api/v1/jobs/job1*', (route) =>
    route.fulfill({ json: { status: 'done', lesson: { ...lesson, id: 'three-photos' } } }),
  )
  await page.goto('/import')
  await expect(page.getByRole('heading', { name: 'Upload a book page' })).toBeVisible()
  const photo = await page.screenshot()
  await page
    .getByLabel('Page image')
    .setInputFiles(
      ['a.png', 'b.png', 'c.png'].map((name) => ({ name, mimeType: 'image/png', buffer: photo })),
    )
  const parts = page.getByRole('list', { name: 'Photos in reading order' })
  await expect(parts.getByRole('listitem')).toHaveCount(3)
  // The last photo chosen is the one being cropped.
  await expect(parts.getByRole('button', { name: 'Crop part 3' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(parts.getByRole('button', { name: 'Move part 1 earlier' })).toBeDisabled()
  await parts.getByRole('button', { name: 'Move part 3 earlier' }).click()
  await expect(parts.getByRole('button', { name: 'Crop part 2' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await parts.getByRole('button', { name: 'Remove part 1' }).click()
  await expect(parts.getByRole('listitem')).toHaveCount(2)
  await expect(parts.getByRole('listitem').first()).toHaveAccessibleName('1 · Diagram')

  await page.getByRole('button', { name: 'Read the lesson' }).click()
  const review = page.getByRole('region', { name: 'Check the board' })
  await expect(review.getByLabel('FEN')).toHaveValue(START_FEN)
  const more = page.getByRole('region', { name: 'Where the lesson goes on' })
  await expect(more.getByText('The text goes on in 1 more part')).toBeVisible()
  await review.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page).toHaveURL(/\/lesson\/three-photos/)
  expect(extract.match(/name="continuations"/g)).toHaveLength(1)
})
