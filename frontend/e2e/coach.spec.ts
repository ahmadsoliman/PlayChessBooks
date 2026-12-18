// SPDX-License-Identifier: GPL-3.0-or-later
// The AI coach on the lesson screen (docs/ai-coach.md), with the server's answers mocked.
import { expect, test, type Page, type Route } from '@playwright/test'

const AFTER_KE7 = '8/4k3/8/8/8/8/8/8 w - - 0 1'

/** A reply naming a move from the position the request is about. */
function reply(kind: string) {
  const text: Record<string, string> = {
    why_move: 'The king heads for the pawns: after ',
    why_not_guess: 'This lets White’s king in: ',
    hint: 'Think about where your king is needed most.',
    position: 'White keeps the opposition with ',
  }
  return {
    paragraphs: [
      [
        { kind: 'text', text: text[kind] ?? 'Answer.' },
        ...(kind === 'hint'
          ? []
          : [
              {
                kind: 'line',
                from: kind === 'why_not_guess' ? 'guess' : 'after',
                moves: [{ san: 'Kg5', uci: 'h6g5', fenAfter: AFTER_KE7 }],
                source: 'engine',
              },
              { kind: 'text', text: ' the pawns are stopped.' },
            ]),
      ],
    ],
    remaining: 37,
    dropped: 0,
  }
}

async function mockCoach(page: Page, asked: string[] = []) {
  await page.route('**/api/v1/coach', async (route: Route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } })
    const body = route.request().postDataJSON() as { kind: string; bookMove?: unknown }
    asked.push(body.kind)
    await route.fulfill({ json: reply(body.kind) })
  })
}

/** Play a move on the board by clicking its two squares (files and ranks from 0 and 1). */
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

/** Auto-play replies is on by default; keep the board on the move the coach is asked about. */
async function autoRepliesOff(page: Page) {
  await expect(page.getByTestId('board')).toBeVisible()
  const summary = page.getByText('Study options')
  const folded = await summary.isVisible()
  if (folded) await summary.click()
  await page.getByRole('button', { name: 'Auto-play replies' }).filter({ visible: true }).click()
  if (folded) await summary.click()
}

test('the coach explains the move on the board', async ({ page }) => {
  const asked: string[] = []
  await mockCoach(page, asked)
  await page.goto('/lesson/sample')
  await autoRepliesOff(page)
  await page.getByRole('button', { name: 'Show the move' }).click() // 1...Ke7
  await page.getByTestId('coach-button').click()
  const panel = page.getByTestId('coach-panel')
  await panel.getByRole('button', { name: 'Why Ke7?' }).click()
  await expect(panel.getByTestId('coach-reply')).toContainText('The king heads for the pawns')
  await expect(panel.getByTestId('coach-line')).toContainText('Kg5')
  await expect(panel.getByTestId('coach-remaining')).toHaveText('37 explanations left today')
  expect(asked).toEqual(['why_move'])

  // The coach is not a chat: there is nowhere to type to it.
  await expect(panel.getByRole('textbox')).toHaveCount(0)

  await panel.getByRole('button', { name: 'Close the coach' }).click()
  await expect(panel).toBeHidden()
})

test('a missed guess is explained without giving the book move away', async ({ page }) => {
  const bodies: { kind: string; bookMove?: unknown; positions: { id: string }[] }[] = []
  await page.route('**/api/v1/coach', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } })
    const body = route.request().postDataJSON()
    bodies.push(body)
    await route.fulfill({ json: reply(body.kind) })
  })
  await page.goto('/lesson/sample')
  await expect(page.getByText('Your guess:')).toBeVisible()
  await boardMove(page, [3, 7], [2, 7]) // 1...Kc7, not in the book
  const bar = page.getByTestId('guess-bar')
  await expect(bar).toContainText("Kc7 isn't mentioned in the book.")
  await expect(bar.getByTestId('coach-tip')).toContainText('This lets White’s king in')
  expect(bodies[0].kind).toBe('why_not_guess')
  expect(bodies[0].bookMove).toBeUndefined()
  expect(bodies[0].positions.map((p) => p.id)).toEqual(['before', 'guess'])

  // The tip can be folded away.
  await bar.getByRole('button', { name: 'Hide' }).click()
  await expect(bar.getByTestId('coach-reply')).toBeHidden()

  // After the first hint, a coach hint.
  await bar.getByRole('button', { name: 'Hint' }).click()
  await bar.getByRole('button', { name: /Coach hint/ }).click()
  await expect(bar.getByTestId('coach-tip').last()).toContainText('Think about where your king')
  expect(bodies[1].kind).toBe('hint')
})

test('the Coach button stays, with no switch to turn the coach off', async ({ page }) => {
  // Turned off with the old "AI coach" switch: the button comes back all the same.
  await page.addInitScript(() => localStorage.setItem('pcb-coach:enabled', 'false'))
  await mockCoach(page)
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(page.getByTestId('coach-button')).toBeVisible()
  // Phones fold the study options away.
  const summary = page.getByText('Study options')
  if (await summary.isVisible()) await summary.click()
  await expect(page.getByRole('checkbox', { name: 'Explain missed guesses' })).toHaveCount(1)
  await expect(page.getByRole('checkbox', { name: 'AI coach' })).toHaveCount(0)
})

test('without the coach on the server there is no Coach button', async ({ page }) => {
  await page.route('**/api/v1/coach', (route) => route.fulfill({ status: 404, json: {} }))
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(page.getByTestId('coach-button')).toHaveCount(0)
})
