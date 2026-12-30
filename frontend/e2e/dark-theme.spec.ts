// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference lib="dom" />
// Dark theme: every text on the main screens reads on what is really behind it (WCAG AA,
// 4.5:1, or 3:1 for large text), the highlighted and illegal moves and their hover included.
import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

test.skip(({ isMobile }) => isMobile, 'the colours are the same at every size')
test.use({ colorScheme: 'dark', contextOptions: { reducedMotion: 'reduce' } })

const misread = JSON.parse(
  readFileSync(new URL('./fixtures/review/misread.json', import.meta.url), 'utf8'),
)

/** Every visible text under `root` whose contrast is too low, as "text: 2.1 (fg on bg)". */
const lowContrast = (root: Locator) =>
  root.evaluate((top) => {
    type Rgba = [number, number, number, number]
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const cache = new Map<string, Rgba>()
    /** Any CSS colour (oklch, color-mix...) as the sRGB the screen shows. */
    const rgba = (css: string): Rgba => {
      let c = cache.get(css)
      if (!c) {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = css
        ctx.fillRect(0, 0, 1, 1)
        const d = ctx.getImageData(0, 0, 1, 1).data
        c = [d[0], d[1], d[2], d[3] / 255]
        cache.set(css, c)
      }
      return c
    }
    const over = (a: Rgba, b: Rgba, alpha = a[3]): Rgba => [
      a[0] * alpha + b[0] * (1 - alpha),
      a[1] * alpha + b[1] * (1 - alpha),
      a[2] * alpha + b[2] * (1 - alpha),
      1,
    ]
    const luminance = (c: Rgba) => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    /** The colours an element paints behind its text, top one first. */
    const paints = (el: Element): Rgba[] => {
      const s = getComputedStyle(el)
      const list = [rgba(s.backgroundColor)]
      // The highlighter in the landing page's text is a one-colour gradient, drawn when it's on.
      const mark = /^linear-gradient\((.+\)), \1\)$/.exec(s.backgroundImage)
      if (mark && !s.backgroundSize.startsWith('0%')) list.unshift(rgba(mark[1]))
      return list
    }
    const behind = (el: Element): Rgba => {
      const layers: Rgba[] = []
      for (let e: Element | null = el; e; e = e.parentElement) {
        for (const p of paints(e)) {
          layers.push(p)
          if (p[3] === 1) return layers.reduceRight((below, l) => over(l, below))
        }
        // The mode switch draws its pill as a sibling under the chosen tab.
        if (e.matches('[role="tab"][aria-selected="true"]'))
          layers.push(rgba(getComputedStyle(e.parentElement!.firstElementChild!).backgroundColor))
        // The evaluation bar's score lies over White's part, a sibling, when it reaches there.
        if (e.parentElement?.matches('[data-testid="eval-bar"]')) {
          const white: Element = e.parentElement.firstElementChild!
          const [w, score] = [white.getBoundingClientRect(), e.getBoundingClientRect()]
          if (e !== white && w.top <= score.top + 1 && w.bottom >= score.bottom - 1)
            layers.push(rgba(getComputedStyle(white).backgroundColor))
        }
      }
      return layers.reduceRight((below, l) => over(l, below), rgba('#000'))
    }

    const bad = new Set<string>()
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT)
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = t.textContent!.trim()
      const el = t.parentElement!
      if (!/[\p{L}\p{N}!?]/u.test(text)) continue
      // Boards have their own colours; switched-off controls are meant to be faint.
      if (el.closest('.cg-wrap, svg, option, .hidden-text, :disabled, [aria-disabled="true"]'))
        continue
      const box = document.createRange()
      box.selectNodeContents(t)
      const { width, height } = box.getBoundingClientRect()
      if (width < 2 || height < 2 || el.closest('.sr-only')) continue
      const s = getComputedStyle(el)
      if (s.visibility !== 'visible') continue
      let opacity = 1
      for (let e: Element | null = el; e; e = e.parentElement)
        opacity *= Number(getComputedStyle(e).opacity)
      if (opacity < 0.05) continue
      const bg = behind(el)
      const color = rgba(s.color)
      const fg = over(color, bg, color[3] * opacity)
      const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a)
      const ratio = (hi + 0.05) / (lo + 0.05)
      const size = parseFloat(s.fontSize)
      const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700)
      if (ratio < (large ? 3 : 4.5))
        bad.add(
          `“${text.slice(0, 40)}”: ${ratio.toFixed(2)} (${s.color} on ${bg.slice(0, 3).map(Math.round)})`,
        )
    }
    return [...bad]
  })

async function reads(page: Page, screen: string, within = page.locator('body')) {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  // Colours change over a moment, also when the mouse moves on.
  let bad = await lowContrast(within)
  for (let i = 0; i < 10 && bad.length; i++) {
    await page.waitForTimeout(200)
    bad = await lowContrast(within)
  }
  expect.soft(bad, `${screen}: text that is hard to read`).toEqual([])
}

/** The same under the mouse. */
async function readsHovered(page: Page, what: string, el: Locator) {
  await el.scrollIntoViewIfNeeded()
  await el.hover()
  await reads(page, `${what}, hovered`, el)
}

test('screens without a lesson', async ({ page }) => {
  for (const path of [
    '/',
    '/library',
    '/account',
    '/import',
    '/board',
    '/book',
    '/games',
    '/games/opera-game',
    '/openings',
    '/chess-books',
    '/quiz',
    // A result reached through the quiz, with why it fits and what it won't do.
    '/quiz/bobby-fischer-teaches-chess?a=000000',
    '/openings/queens-gambit-declined',
    '/pricing',
    '/about',
  ]) {
    await page.goto(path)
    await expect(page.locator('main').first()).toBeVisible()
    await reads(page, path)
  }
})

test('the moves of the landing page’s book text', async ({ page }) => {
  await page.goto('/')
  // With reduced motion the last frame shows: every move is marked, the last one is current.
  const moves = page.getByTestId('hero-demo').locator('.marked[data-on="true"]')
  await expect(moves).toHaveCount(10)
  await reads(page, 'marked moves', page.getByLabel('Book text'))
})

test('a lesson: its text, the current move, Explore and Play', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByTestId('guess-bar')).toBeVisible()
  await reads(page, 'guessing')
  await page.keyboard.press('?')
  await reads(page, 'the ? sheet', page.getByRole('dialog', { name: 'Keyboard shortcuts' }))
  await page.getByRole('button', { name: 'Take the tour' }).click()
  await expect(page.getByTestId('tour-card')).toBeVisible()
  await reads(page, 'the tour', page.getByTestId('tour-card'))
  await page.keyboard.press('Escape')
  await page.getByLabel('Reveal all text').filter({ visible: true }).check()
  const text = page.getByTestId('study-text')
  // A main move with a "?" on it, then one in a side line.
  for (const name of ['2. Kg5?', '3. g4']) {
    const move = text.getByRole('button', { name, exact: true }).first()
    await move.click()
    await expect(move).toHaveAttribute('aria-current', 'step')
    await reads(page, `at ${name}`)
    await readsHovered(page, `the current move ${name}`, move)
  }
  await readsHovered(page, 'a move', text.getByRole('button', { name: '2. Kg6!', exact: true }))

  await page.getByRole('tab', { name: 'Explore' }).click()
  await expect(page.getByTestId('engine-lines')).toBeVisible()
  // With the engine's score on the bar, not only before it.
  await expect(page.getByTestId('eval-bar').filter({ visible: true }).first()).toHaveText(/\d/)
  await reads(page, 'Explore')
  await page.getByRole('tab', { name: 'Play vs computer' }).click()
  await expect(page.getByTestId('play-setup')).toBeVisible()
  await reads(page, 'Play')
})

test('the move review: read, illegal and unread moves', async ({ page }) => {
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      json: { fen: misread.startFen, lowConfidence: [], flipped: false, sideKnown: true },
    }),
  )
  await page.route('**/api/v1/extract', (route) =>
    route.fulfill({ status: 202, json: { jobId: 'job1' } }),
  )
  await page.route('**/api/v1/jobs/job1', (route) =>
    route.fulfill({ json: { status: 'done', lesson: misread } }),
  )
  await page.goto('/import')
  await page.getByLabel('Page image').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a png'),
  })
  await page.getByRole('button', { name: 'Read the page' }).click()
  await page.getByRole('button', { name: 'Looks right, read the text' }).click()
  await expect(page.getByRole('heading', { name: 'Check the moves' })).toBeVisible()
  await page.getByTestId('review-input').fill('Kh8')
  await page.getByRole('button', { name: 'Fix', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await reads(page, 'move review')

  const text = page.locator('.read-text')
  await readsHovered(page, 'a move as read', text.locator('button.rv-move').first())
  await readsHovered(page, 'an illegal move', text.locator('button.rv-problem').first())
  const suggestion = page.getByTestId('review-suggestion').first()
  if (await suggestion.isVisible()) await readsHovered(page, 'a suggested move', suggestion)
  // The "!" beside an illegal move is drawn by CSS, so it is checked by hand.
  const flag = await text
    .locator('button.rv-problem')
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el, '::after')
      const probe = document.createElement('span')
      probe.textContent = '!'
      probe.style.cssText = `color: ${s.color}; background: ${s.backgroundColor}`
      probe.className = 'flag-probe'
      document.body.append(probe)
      return s.content
    })
  expect(flag).toBe('"!"')
  await reads(page, 'the illegal move’s flag', page.locator('.flag-probe'))

  // The lesson opened anyway warns in yellow about the same moves.
  await page.getByTestId('review-start').click()
  await expect(page.getByTestId('reading-notes')).toBeVisible()
  await reads(page, 'reading notes')
})

test('red buttons', async ({ page }) => {
  await page.goto('/lesson/sample?mode=explore')
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Save to library' }).click()
  await expect(page).toHaveURL(/\/lesson\/(?!sample)[\w-]+/)
  await page.goto('/library')
  await reads(page, 'library with a lesson')
  await page
    .getByRole('button', { name: /^Delete/ })
    .first()
    .click()
  await expect(page.getByText('Delete this lesson?')).toBeVisible()
  await reads(page, 'deleting a lesson')
})

test('the check itself: it reports light text on the highlighter, not dark text', async ({
  page,
}) => {
  await page.goto('/')
  await page.evaluate(() => {
    const box = document.createElement('div')
    box.id = 'samples'
    box.style.cssText = 'position: relative; z-index: 99; background: var(--surface)'
    const mark = 'linear-gradient(var(--marker), var(--marker))'
    const add = (text: string, css: string) => {
      const p = document.createElement('p')
      p.textContent = text
      p.style.cssText = css
      box.append(p)
    }
    add('light on full', 'color: var(--ink); background: var(--marker)')
    add('light on gradient', `color: var(--ink); background-image: ${mark}`)
    add(
      'light on 60%',
      'color: var(--ink); background: color-mix(in srgb, var(--marker) 60%, transparent)',
    )
    add('dark on full', 'color: var(--on-marker); background: var(--marker)')
    add('dark on gradient', `color: var(--on-marker); background-image: ${mark}`)
    document.body.prepend(box)
  })
  const bad = await lowContrast(page.locator('#samples'))
  expect(bad.map((b) => b.split('”')[0].slice(1))).toEqual([
    'light on full',
    'light on gradient',
    'light on 60%',
  ])
})
