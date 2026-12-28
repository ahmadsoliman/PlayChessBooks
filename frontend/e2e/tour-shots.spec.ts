// SPDX-License-Identifier: GPL-3.0-or-later
// TEMPORARY: prints pictures of the tour's steps for the pull request. Removed before merging.
import { expect, test, type Page } from '@playwright/test'

const PDF = new URL('./fixtures/book.pdf', import.meta.url).pathname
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
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: 'http://localhost:4173',
        localStorage: [{ name: 'pcb-e2e-account', value: 'reader@example.com' }],
      },
    ],
  },
})
async function shot(page: Page, name: string) {
  await page.waitForTimeout(500)
  const s = (
    await page.screenshot({ type: 'jpeg', quality: 60, scale: 'css', animations: 'disabled' })
  ).toString('base64')
  for (let i = 0; i * 6000 < s.length; i++)
    console.log(`SHOT ${name} ${i} ${s.slice(i * 6000, (i + 1) * 6000)} END`)
}
for (const scheme of ['light', 'dark'] as const)
  test(`shots ${scheme}`, async ({ page }, info) => {
    test.setTimeout(120_000)
    const pre = `${info.project.name}-${scheme}`
    await page.emulateMedia({ colorScheme: scheme })
    await page.route('**/api/v1/regions', (route) =>
      route.fulfill({
        json: (route.request().postData() ?? '').includes('Chapter 2')
          ? LESSON
          : { regions: [], columns: [[0.1, 0.9]], lead: null },
      }),
    )
    await page.goto('/book')
    await page.getByLabel('PDF book').setInputFiles(PDF)
    const card = page.getByTestId('tour-card')
    await expect(card).toBeVisible()
    await expect(page.getByTestId('tour-lit')).toHaveCount(1)
    for (let i = 1; i <= 5; i++) {
      await shot(page, `${pre}-book-${i}`)
      await card.getByRole('button', { name: /Next|Done/ }).click()
    }
    if (scheme === 'light') {
      await page.getByRole('button', { name: 'Help (?)' }).click()
      await shot(page, `${pre}-book-help`)
    }
    await page.goto('/lesson/sample?mode=study')
    await expect(card).toBeVisible()
    for (let i = 1; i <= 6; i++) {
      await shot(page, `${pre}-study-${i}`)
      await card.getByRole('button', { name: /Next|Done/ }).click()
    }
    if (scheme === 'light') {
      await page.getByRole('button', { name: 'Shortcuts and sound (?)' }).click()
      await shot(page, `${pre}-study-help`)
    }
  })
