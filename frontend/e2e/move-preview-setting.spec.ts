// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test'

// One setting turns the small board on hover on and off, from the "?" sheet and account settings.
const LABEL = 'Show a small board when hovering a move'

const openSheet = async (page: Page) => {
  await page.getByRole('button', { name: 'Shortcuts and sound (?)' }).click()
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet.getByLabel('Move sounds')).toBeVisible()
  return sheet
}

test('the hover board turns off and on from the ? sheet and account settings', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'a phone has no hover')
  await page.goto('/lesson/sample?mode=explore')
  const preview = page.getByTestId('move-preview')
  const ke7 = page.getByTestId('move-tree').getByRole('button', { name: '1... Ke7' })
  await ke7.hover()
  await expect(preview).toBeVisible()

  // Off, from the sheet: no reload needed.
  let sheet = await openSheet(page)
  await expect(sheet.getByLabel(LABEL)).toBeChecked()
  await sheet.getByLabel(LABEL).uncheck()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await ke7.hover()
  await page.waitForTimeout(300)
  await expect(preview).toBeHidden()

  // Account settings show the same choice, and turn it back on.
  await page.goto('/account')
  await expect(page.getByLabel(LABEL)).not.toBeChecked()
  await page.getByLabel(LABEL).check()

  await page.goto('/lesson/sample?mode=explore')
  await ke7.hover()
  await expect(preview).toBeVisible()
  sheet = await openSheet(page)
  await expect(sheet.getByLabel(LABEL)).toBeChecked()
})

test('a phone has no hover, so neither place shows the switch', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phones only')
  await page.goto('/lesson/sample')
  const sheet = await openSheet(page)
  await expect(sheet.getByLabel(LABEL)).toBeHidden()

  await page.goto('/account')
  await expect(page.getByLabel('Move sounds')).toBeVisible()
  await expect(page.getByLabel(LABEL)).toBeHidden()
})
