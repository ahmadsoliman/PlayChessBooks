// SPDX-License-Identifier: GPL-3.0-or-later
// Google sign-in, the account page, pricing and the free-week offer (stand-in account and plan:
// VITE_FAKE_AUTH and VITE_BILLING_ENABLED, see playwright.config.ts).
import { expect, test } from '@playwright/test'

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('Continue with Google signs in and opens the screen that asked', async ({ page }) => {
    await page.goto('/library')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
    await expect(page).toHaveURL(/\/library$/)
  })

  test('sign-up offers Google too, and /signup?next= goes there after', async ({ page }) => {
    await page.goto('/signup?next=/account')
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible()
    await expect(page.getByText('Reader Google', { exact: true })).toBeVisible()
  })

  test('the landing page offers the free week, which starts with sign-up', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('landing-price')).toContainText('7 days free, then US$4.99')
    await expect(page.getByRole('link', { name: 'Start your free week' })).toHaveCount(3)
    await page.getByRole('link', { name: 'Start your free week' }).first().click()
    await expect(page).toHaveURL(/\/signup\?next=%2Flibrary$/)
  })

  test('the pricing page is public and starts with sign-up', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Pricing' }).first().click()
    await expect(page.getByRole('heading', { name: /One plan/ })).toBeVisible()
    await expect(page.getByTestId('plan-price')).toContainText('US$39.99')
    await page.getByRole('radio', { name: 'Monthly' }).click()
    await expect(page.getByTestId('plan-price')).toContainText('US$4.99')
    await page.getByRole('button', { name: 'Start your free week' }).click()
    await expect(page).toHaveURL(/\/signup\?next=/)
  })
})

test('an account without access sees the free week, and keeps its account page', async ({
  page,
}) => {
  await page.goto('/')
  await page.evaluate(() =>
    localStorage.setItem('pcb-e2e-access', JSON.stringify({ has_access: false, status: 'none' })),
  )
  for (const path of ['/library', '/import', '/play']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Start your free week' })).toBeVisible()
  }
  await page.goto('/account')
  await expect(page.getByTestId('plan-status')).toHaveText('No plan yet.')

  await page.goto('/library')
  await page.getByRole('button', { name: 'Start your free week' }).click()
  // Back from checkout: the library, with a welcome that says when the free week ends.
  const welcome = page.getByRole('dialog', { name: 'Your free week has started' })
  await expect(welcome).toBeVisible()
  await expect(welcome).toContainText('then US$39.99 a year')
  await expect(page).toHaveURL(/\/library$/)
  await welcome.getByRole('button', { name: 'Close' }).click()
  await expect(welcome).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()

  // With a plan, the pricing page sends the account to its plan.
  await page.goto('/pricing')
  await expect(page).toHaveURL(/\/account$/)
  await page.goto('/account')
  await expect(page.getByTestId('plan-status')).toContainText('Free week: ends on')

  // Cancelling asks first, then says nothing will be charged.
  await page.getByRole('button', { name: 'Cancel subscription' }).click()
  await expect(page.getByText('Cancel your free week? You won’t be charged')).toBeVisible()
  await page.getByRole('button', { name: 'Yes, cancel' }).click()
  await expect(page.getByTestId('plan-status')).toContainText('You won’t be charged.')
  await expect(page.getByRole('button', { name: 'Cancel subscription' })).toBeHidden()
})

test('the landing page offers the free week to an account without a plan, not to one with it', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Start your free week' })).toHaveCount(0)
  await page.evaluate(() =>
    localStorage.setItem('pcb-e2e-access', JSON.stringify({ has_access: false, status: 'none' })),
  )
  await page.goto('/')
  await page.getByRole('link', { name: 'Start your free week' }).first().click()
  await expect(page).toHaveURL(/\/pricing$/)
  await expect(page.getByRole('heading', { name: /One plan/ })).toBeVisible()
})

test('a cancelled account can still download its lessons', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() =>
    localStorage.setItem(
      'pcb-e2e-access',
      JSON.stringify({ has_access: false, status: 'canceled' }),
    ),
  )
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download a backup of my lessons' }).click()
  expect((await download).suggestedFilename()).toMatch(/^playchessbooks-.*\.json$/)
})

test('the account page saves a name and connects Google', async ({ page }) => {
  await page.goto('/library')
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible()
  await page.getByLabel('Display name').fill('Ada')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await expect(page.getByText('Ada', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Connect Google' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByRole('button', { name: 'Connect Google' })).toBeVisible()
})
