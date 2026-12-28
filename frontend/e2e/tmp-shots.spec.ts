// SPDX-License-Identifier: GPL-3.0-or-later
// TEMPORARY: prints pictures for the pull request into the log. Removed before merging.
import { expect, test, type Page } from '@playwright/test'
const PDF = new URL('./fixtures/tmp-two-columns.pdf', import.meta.url).pathname
const BEFORE = [
  {
    regions: [
      {
        id: 't1-78',
        boxes: [[0.0495, 0.0737, 0.9495, 0.915]],
        boardBox: null,
        kind: 'lesson',
        score: 1.0,
        continues: false,
        title: null,
      },
    ],
    columns: [
      [0.05714285714285714, 0.5028571428571429],
      [0.5114285714285715, 0.9419047619047619],
    ],
    lead: null,
    leadParts: [],
    leadContinues: false,
    gameLead: null,
    rest: [],
  },
  {
    regions: [
      {
        id: 't1-344',
        boxes: [[0.0495, 0.34, 0.5038, 0.885]],
        boardBox: null,
        kind: 'lesson',
        score: 1.0,
        continues: false,
        title: null,
      },
    ],
    columns: [
      [0.05714285714285714, 0.4961904761904762],
      [0.5038095238095238, 0.9419047619047619],
    ],
    lead: [0.0495, 0.0675, 0.5038, 0.3025],
    leadParts: [[0.0495, 0.0675, 0.5038, 0.3025]],
    leadContinues: false,
    gameLead: {
      parts: [
        [0.0495, 0.0675, 0.4981, 0.3025],
        [0.5019, 0.0675, 0.9495, 0.3206],
        [0.0495, 0.3406, 0.5038, 0.3613],
      ],
      continues: false,
    },
    rest: [],
  },
]
const AFTER = [
  {
    regions: [
      {
        id: 'r1',
        boxes: [[0.5038, 0.3694, 0.9495, 0.915]],
        boardBox: [0.5514, 0.3731, 0.9095, 0.6088],
        kind: 'lesson',
        score: 1.0,
        continues: true,
        title: null,
      },
      {
        id: 't1-78',
        boxes: [
          [0.0495, 0.2025, 0.5048, 0.8938],
          [0.5095, 0.2025, 0.9495, 0.915],
        ],
        boardBox: null,
        kind: 'lesson',
        score: 1.0,
        continues: true,
        title: [0.3133, 0.0737, 0.6867, 0.1756],
      },
    ],
    columns: [
      [0.05714285714285714, 0.5028571428571429],
      [0.5114285714285715, 0.9419047619047619],
    ],
    lead: null,
    leadParts: [],
    leadContinues: false,
    gameLead: null,
    rest: [],
  },
  {
    regions: [
      {
        id: 't1-344',
        boxes: [
          [0.0495, 0.4688, 0.4981, 0.885],
          [0.5019, 0.4688, 0.9495, 0.8825],
        ],
        boardBox: null,
        kind: 'lesson',
        score: 1.0,
        continues: false,
        title: [0.2895, 0.34, 0.7114, 0.445],
      },
    ],
    columns: [
      [0.05714285714285714, 0.4961904761904762],
      [0.5038095238095238, 0.9419047619047619],
    ],
    lead: [0.0495, 0.0675, 0.4981, 0.3025],
    leadParts: [
      [0.0495, 0.0675, 0.4981, 0.3025],
      [0.5019, 0.0675, 0.9495, 0.3206],
    ],
    leadContinues: false,
    gameLead: {
      parts: [
        [0.0495, 0.0675, 0.4981, 0.3025],
        [0.5019, 0.0675, 0.9495, 0.3206],
      ],
      continues: false,
    },
    rest: [],
  },
]
async function openBook(page: Page, found: unknown[]) {
  await page.route('**/api/v1/regions', (route) => {
    const body = route.request().postData() ?? ''
    return route.fulfill({ json: found[body.includes('Game 7') ? 0 : 1] })
  })
  await page.goto('/book')
  await page.getByLabel('PDF book').setInputFiles(PDF)
  await expect(page.getByTestId('region').first()).toBeVisible()
  await expect(page.getByTestId('finding-status')).toHaveCount(0)
}
async function shot(page: Page, name: string) {
  await page.waitForTimeout(600)
  const s = (await page.screenshot({ type: 'jpeg', quality: 62 })).toString('base64')
  for (let i = 0; i * 4000 < s.length; i++)
    console.log(`SHOT ${name} ${i} ${s.slice(i * 4000, (i + 1) * 4000)}`)
}
test('pictures', async ({ page }, info) => {
  const d = info.project.name
  test.skip(d === 'iphone')
  if (d === 'desktop') await page.setViewportSize({ width: 1100, height: 1250 })
  const at = async (n: number, x: number, y: number) => {
    const el = page.getByTestId(`page-${n}`)
    await el.evaluate((e, k) => {
      const r = e.getBoundingClientRect()
      window.scrollBy({ top: r.top + k * r.height - innerHeight / 2, behavior: 'instant' })
    }, y)
    await page.waitForTimeout(300)
    const b = (await el.boundingBox())!
    await page.mouse.click(b.x + x * b.width, b.y + y * b.height)
  }
  if (d === 'desktop') {
    await openBook(page, BEFORE)
    await shot(page, `${d}-before`)
    await page.evaluate(() =>
      indexedDB.databases().then((l) => l.forEach((x) => indexedDB.deleteDatabase(x.name!))),
    )
  }
  await openBook(page, AFTER)
  await shot(page, `${d}-after`)
  await at(1, 0.3, 0.5)
  await shot(page, `${d}-reason`)
  await page.keyboard.press('Escape')
  await at(2, 0.3, 0.6)
  await shot(page, `${d}-page2`)
})
