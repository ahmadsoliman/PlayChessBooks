// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const current = (page: Page) => page.locator('[aria-current="step"]')

async function saveSample(page: Page) {
  await page.goto('/lesson/sample?mode=explore')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Save to library' }).click()
  await expect(page).toHaveURL(/\/lesson\/(?!sample)[\w-]+/)
}

async function boardMove(page: Page, from: [number, number], to: [number, number]) {
  const board = page.getByTestId('board')
  await board.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = (await board.boundingBox())!
  const sq = ([file, rank]: [number, number]) => ({
    position: { x: (file + 0.5) * (box.width / 8), y: (8 - rank + 0.5) * (box.height / 8) },
  })
  await board.click(sq(from))
  await board.click(sq(to))
}

test('fix a misread move by typing it, undo it, and fix it on the board; it is saved', async ({
  page,
}) => {
  await saveSample(page)
  await page.getByRole('tab', { name: 'Explore' }).click()
  const tree = page.getByTestId('move-tree')
  await tree.getByRole('button', { name: '1... Ke7' }).click()
  await page.getByRole('button', { name: 'Fix move' }).click()
  const bar = page.getByTestId('fix-bar')
  await expect(bar).toContainText('Fix 1... Ke7')

  // Typed: not legal, then the right move.
  await bar.getByLabel('Move').fill('Qh5')
  await bar.getByRole('button', { name: 'Fix' }).click()
  await expect(bar).toContainText("isn't a legal move here")
  await bar.getByLabel('Move').fill('Ke8')
  await bar.getByRole('button', { name: 'Fix' }).click()
  await expect(current(page)).toHaveText('1... Ke8')
  await expect(page.getByTestId('fix-done')).toContainText('Fixed: 1... Ke8.')
  await expect(tree).toContainText('2. Kg5') // later moves that still fit stay

  await page.getByTestId('fix-done').getByRole('button', { name: 'Undo' }).click()
  await expect(tree.getByRole('button', { name: '1... Ke7' })).toBeVisible()

  // On the board this time: the board goes back to the position before the move.
  await tree.getByRole('button', { name: '1... Ke7' }).click()
  await page.getByRole('button', { name: 'Fix move' }).click()
  await boardMove(page, [3, 7], [4, 8]) // d7-e8
  await expect(current(page)).toHaveText('1... Ke8')
  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByTestId('move-tree')).toContainText('1... Ke8')
})

test('a group downloads as one PGN file and shares as one link', async ({ page, browserName }) => {
  await saveSample(page)
  // Open in Lichess: its analysis board, with the moves only.
  await page.getByLabel('Lesson menu').click()
  const lichess = page.getByRole('link', { name: /Open in Lichess/ })
  const href = (await lichess.getAttribute('href'))!
  expect(href).toMatch(/^https:\/\/lichess\.org\/analysis\/pgn\//)
  expect(decodeURIComponent(href)).not.toContain('{')

  await page.goto('/library')
  const section = page.getByRole('region', { name: 'Not in a group' })
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    section.getByRole('button', { name: 'Download Not in a group as PGN' }).click(),
  ])
  expect(file.suggestedFilename()).toBe('lessons.pgn')
  const pgn = readFileSync((await file.path())!, 'utf8')
  expect(pgn).toContain('[White "Nakamura"]')

  test.skip(browserName !== 'chromium', 'reads the clipboard, which only Chromium allows here')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await section.getByRole('button', { name: 'Copy share link to Not in a group' }).click()
  await expect(section.getByText('Link copied · moves only')).toBeAttached()
  const link = (await page.evaluate('navigator.clipboard.readText()')) as string
  expect(link).toMatch(/\/shared-group#[\w-]+$/)

  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Lessons' })).toBeVisible()
  await page.getByRole('link', { name: 'Nakamura – Hillarp Persson' }).first().click()
  await expect(page).toHaveURL(/\/lesson\/shared#/)
  await page.goBack()
  await page.getByRole('button', { name: 'Save all 1 to my library' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await expect(page.getByRole('region', { name: 'Lessons' })).toBeVisible()
})
