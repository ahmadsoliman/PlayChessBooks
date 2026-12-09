// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('app loads the fixture lesson', async ({ page }) => {
  await page.goto('/lesson/sample')
  await expect(page.getByRole('heading', { name: 'Nakamura – Hillarp Persson' })).toBeVisible()
})
