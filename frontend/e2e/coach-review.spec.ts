// SPDX-License-Identifier: GPL-3.0-or-later
// The coach's phase 3 (docs/ai-coach.md): lesson summary and retry of missed moves on the end
// card, the plan button and the game review in Play. The coach API is mocked.
import { expect, test, type Page } from '@playwright/test'

interface Seen {
  kind?: string
  [k: string]: unknown
}

async function mockCoach(page: Page, text: string): Promise<Seen[]> {
  const seen: Seen[] = []
  await page.route('**/api/v1/coach', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } })
    seen.push(route.request().postDataJSON())
    await route.fulfill({
      json: {
        paragraphs: [
          [
            { kind: 'text', text },
            {
              kind: 'line',
              from: 'end',
              moves: [
                {
                  san: 'Kd6',
                  uci: 'c7d6',
                  fenAfter: '8/8/3k4/8/8/8/8/4K3 w - - 0 1',
                },
              ],
              source: 'engine',
            },
          ],
        ],
        remaining: 39,
        dropped: 0,
      },
    })
  })
  return seen
}

/** Play the sample lesson to its end with Guess the move on, showing every move (all missed). */
async function showEveryMove(page: Page) {
  const end = page.getByTestId('lesson-end')
  for (let i = 0; i < 200 && !(await end.isVisible()); i++) {
    const show = page.getByRole('button', { name: 'Show the move' })
    if (await show.isVisible()) await show.click()
    else await page.keyboard.press('ArrowRight')
  }
  await expect(end).toBeVisible()
}

test('the end card summarizes the lesson and offers the missed moves again', async ({ page }) => {
  const seen = await mockCoach(page, 'The king walks to the pawns first. ')
  await page.goto('/lesson/sample')
  await expect(page.getByText('Your guess:')).toBeVisible()
  await showEveryMove(page)

  const retry = page.getByTestId('retry-mistakes')
  await expect(retry).toBeVisible()
  const count = Number((await retry.textContent())!.match(/\d+/)![0])
  expect(count).toBeGreaterThan(0)

  await page.getByRole('button', { name: 'Summarize this lesson' }).click()
  const answer = page.getByTestId('coach-summary')
  await expect(answer.getByTestId('coach-reply')).toContainText('The king walks to the pawns')
  await expect(answer.getByTestId('coach-line')).toContainText('Kd6')
  await expect(answer).toContainText('39 explanations left today')
  expect(seen[0].kind).toBe('summary')
  expect(String(seen[0].lessonText)).toMatch(/\d+\.{1,3} \S/)
  expect((seen[0].missed as string[]).length).toBe(count)

  // Retry mistakes: back before the first missed move, waiting for the guess.
  await retry.click()
  await expect(page.getByTestId('lesson-end')).toBeHidden()
  await expect(page.getByTestId('retry-count')).toHaveText(`1 of ${count}`)
  await expect(page.getByText('Your guess:')).toBeVisible()
  await page.getByTestId('retry-bar').getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByTestId('lesson-end')).toBeVisible()
})

test('no coach buttons when the server has the coach off', async ({ page }) => {
  await page.route('**/api/v1/coach', (route) => route.fulfill({ json: { enabled: false } }))
  await page.goto('/lesson/sample')
  await showEveryMove(page)
  await expect(page.getByTestId('retry-mistakes')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Summarize this lesson' })).toHaveCount(0)
})

test('Play: a plan on your move, and a review after the game', async ({ page }) => {
  const seen = await mockCoach(page, 'Your king had to stay near the pawn. ')
  await page.goto('/lesson/sample')
  await page.getByRole('tab', { name: 'Play vs computer' }).click()
  await page.getByLabel('Computer strength').fill('0')
  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(page.getByText('Your move.')).toBeVisible()

  await page.getByRole('button', { name: 'What should I think about?' }).click()
  await expect(page.getByTestId('coach-plan').getByTestId('coach-reply')).toContainText(
    'Your king had to stay',
  )
  expect(seen.at(-1)!.kind).toBe('plan')
  expect(seen.at(-1)!.side).toBe('b')

  // One move, then resign: the review checks the move and asks the coach.
  const board = page.getByTestId('board')
  const box = (await board.boundingBox())!
  const sq = (s: string) => ({
    x: (7 - (s.charCodeAt(0) - 97) + 0.5) * (box.width / 8),
    y: (Number(s[1]) - 1 + 0.5) * (box.height / 8),
  })
  await board.click({ position: sq('d7') })
  await board.click({ position: sq('e7') })
  await expect(page.getByRole('list', { name: 'Game moves' })).toContainText('Ke7')
  await expect(page.getByText('Your move.')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Resign' }).click()
  await page.getByRole('button', { name: 'Review my game' }).click()
  await expect(page.getByTestId('coach-review').getByTestId('coach-reply')).toBeVisible({
    timeout: 20_000,
  })
  const review = seen.at(-1)!
  expect(review.kind).toBe('review')
  expect((review.positions as { id: string }[]).map((p) => p.id)).toEqual(['m1', 'played1'])
})
