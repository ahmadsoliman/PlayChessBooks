// SPDX-License-Identifier: GPL-3.0-or-later
// Google sign-in, the account page, pricing and the free-week offer (stand-in account and plan:
// VITE_FAKE_AUTH and VITE_BILLING_ENABLED, see playwright.config.ts).
import { expect, test, type Page } from '@playwright/test'
import { demosLoaded } from './landingPage.js'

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

  test('the landing page is free to start, and says the free week needs a card', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.getByTestId('landing-free')).toContainText('Free, no card')
    const price = page.getByTestId('landing-price')
    await expect(price).toContainText('7 days free, then US$4.99')
    await expect(price).toContainText('Card required. Cancel before day 7 and pay nothing.')
    await expect(page.getByTestId('free-week-card-note')).toHaveText(
      'Card required. Cancel before day 7 and pay nothing.',
    )
    await page.getByRole('link', { name: 'Start free' }).first().click()
    await expect(page).toHaveURL(/\/signup\?next=%2Flibrary$/)

    await page.goto('/')
    await demosLoaded(page)
    await page.getByRole('link', { name: 'Start your free week' }).click()
    await expect(page).toHaveURL(/\/signup\?next=%2Fpricing$/)
  })

  test('the pricing page is public, lists what is free and starts with sign-up', async ({
    page,
  }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Pricing' }).first().click()
    await expect(page.getByRole('heading', { name: /One plan/ })).toBeVisible()
    await expect(page.getByTestId('free-plan')).toContainText('play it out against the computer')
    await expect(page.getByTestId('plan-card-note')).toContainText('Card required')
    await expect(page.getByTestId('plan-price')).toContainText('US$39.99')
    await page.getByRole('radio', { name: 'Monthly' }).click()
    await expect(page.getByTestId('plan-price')).toContainText('US$4.99')
    await page.getByRole('button', { name: 'Start your free week' }).click()
    await expect(page).toHaveURL(/\/signup\?next=%2Fpricing$/)
  })
})

const noPlan = (page: Page, access: Record<string, unknown> = {}) =>
  page.evaluate(
    (a) =>
      localStorage.setItem(
        'pcb-e2e-access',
        JSON.stringify({ has_access: false, status: 'none', ...a }),
      ),
    access,
  )

test('a free account opens every tool, with its free lessons, and starts the free week', async ({
  page,
}) => {
  await page.goto('/')
  await noPlan(page)
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
  await expect(page.getByTestId('plan-banner')).toContainText('You have 3 free lessons to make')
  await page.goto('/play')
  await expect(page.getByTestId('board')).toBeVisible()
  await page.goto('/account')
  await expect(page.getByTestId('plan-status')).toHaveText(
    'Free account: 3 free lessons left to make.',
  )

  // The sample lesson studies freely; the coach shows a lock and opens the offer.
  await page.route('**/api/v1/coach', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { enabled: true } })
      : route.fulfill({ status: 403, json: { error: { code: 'NO_ACCESS', message: 'No plan.' } } }),
  )
  await page.goto('/lesson/sample')
  await expect(page.getByText('Your guess:')).toBeVisible()
  const coach = page.getByTestId('coach-button')
  await expect(coach.getByTestId('lock-badge')).toBeVisible()
  await coach.click()
  const paywall = page.getByTestId('paywall')
  await expect(paywall.getByRole('heading')).toHaveText('The AI coach comes with the free week')
  await expect(paywall.getByTestId('paywall-card-note')).toContainText(
    'Card required. Cancel before day 7 and pay nothing.',
  )
  await paywall.getByTestId('paywall-start').click()
  // Back from checkout: a welcome that says when the free week ends, and no more locks.
  const welcome = page.getByRole('dialog', { name: 'Your free week has started' })
  await expect(welcome).toBeVisible()
  await expect(welcome).toContainText('then US$39.99 a year')
  await welcome.getByRole('button', { name: 'Close' }).click()
  await expect(welcome).toBeHidden()

  // With a plan, the pricing page sends the account to its plan.
  await page.goto('/pricing')
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByTestId('plan-status')).toContainText('Free week: ends on')

  // Cancelling asks first, then says nothing will be charged.
  await page.getByRole('button', { name: 'Cancel subscription' }).click()
  await expect(page.getByText('Cancel your free week? You won’t be charged')).toBeVisible()
  await page.getByRole('button', { name: 'Yes, cancel' }).click()
  await expect(page.getByTestId('plan-status')).toContainText('You won’t be charged.')
  await expect(page.getByRole('button', { name: 'Cancel subscription' })).toBeHidden()

  // Changed their mind before it ends: the same free week goes on, after a word on the charge.
  await page.getByRole('button', { name: 'Keep my plan' }).click()
  await expect(page.getByRole('group', { name: 'Keep your plan' })).toContainText(
    'Paddle charges US$39.99 to your card, then every year until you cancel.',
  )
  await page.getByRole('button', { name: 'Yes, keep my plan' }).click()
  await expect(page.getByTestId('plan-status')).toContainText('Then US$39.99 a year.')
  await expect(page.getByRole('button', { name: 'Cancel subscription' })).toBeVisible()
})

test('with the free lessons used, the library offers the free week', async ({ page }) => {
  await page.goto('/')
  await noPlan(page, { free_lessons_left: 0, free_lesson_ids: ['a', 'b', 'c'] })
  await page.goto('/library')
  const banner = page.getByTestId('plan-banner')
  await expect(banner).toContainText('You’ve made your 3 free lessons.')
  await expect(banner).toContainText('Card required')
  await banner.getByRole('button', { name: 'Start your free week' }).click()
  await expect(page.getByTestId('paywall').getByRole('heading')).toHaveText(
    'You’ve made your 3 free lessons',
  )
  await page.getByTestId('paywall').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('paywall')).toBeHidden()
})

test('the landing page offers the free week to an account without a plan, not to one with it', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start your free week' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Start your free week' })).toHaveCount(0)
  await noPlan(page)
  await page.goto('/')
  await demosLoaded(page)
  // The library is there without the plan too, next to the offer.
  await expect(page.getByRole('link', { name: 'Open Library' })).toHaveCount(2)
  await page.getByRole('button', { name: 'Start your free week' }).click()
  await expect(page.getByTestId('paywall')).toBeVisible()
  await expect(page.getByTestId('paywall-card-note')).toContainText('Card required')
})

test('after the plan ends, the account keeps its library and every free tool', async ({ page }) => {
  await page.goto('/')
  await noPlan(page, { status: 'canceled' })
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
  const banner = page.getByTestId('plan-banner')
  await expect(banner).toContainText('Your plan has ended.')
  await banner.getByRole('button', { name: 'Start again' }).click()
  await expect(page.getByTestId('paywall-start')).toHaveText('Start again')
  await expect(page.getByTestId('paywall-card-note')).toHaveText(
    'US$39.99 a year. No free week this time: you pay today. Cancel any time.',
  )
  await page.getByTestId('paywall').getByRole('button', { name: 'Close' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  expect((await download).suggestedFilename()).toMatch(/^playchessbooks-.*\.json$/)
})

test('someone who has had the free week is never offered another, and pays on the day', async ({
  page,
}) => {
  await page.goto('/')
  await noPlan(page, { status: 'canceled', free_week_used: true, free_lessons_left: 0 })
  // Everywhere the plan is offered, no free week is promised.
  await page.goto('/')
  await expect(page.getByTestId('free-week-card-note')).toContainText('you pay today')
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible()
  await expect(page.getByText('7 days free')).toHaveCount(0)
  await page.goto('/library')
  await expect(page.getByTestId('plan-banner')).toContainText('you pay today')
  await page.goto('/account')
  await expect(page.locator('main')).toContainText('No free week this time')
  await page.goto('/pricing')
  await expect(page.getByTestId('plan-card-note')).toContainText('you pay today')
  await expect(page.getByTestId('plan-note')).not.toContainText('free days')
  await page.getByRole('button', { name: 'Start again' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome back' })).toContainText(
    'Your yearly plan is active',
  )
  await page.goto('/account')
  await expect(page.getByTestId('plan-status')).toContainText('Yearly plan, renews on')
})

test('a second free week that slipped through says what it will cost, and can be cancelled', async ({
  page,
}) => {
  await page.goto('/')
  await noPlan(page, {
    status: 'canceled',
    free_week_used: true,
    repeat_trial_ends_at: '2099-01-03T10:00:00Z',
    repeat_trial_interval: 'month',
  })
  await page.goto('/library')
  await expect(page.getByTestId('repeat-trial')).toContainText(
    'Paddle charges US$4.99 for the first month on 3 January 2099',
  )
  // No second checkout next to it, so nobody pays twice.
  await page.getByTestId('plan-banner').getByRole('button', { name: 'Start again' }).click()
  await page.getByTestId('paywall-start').click()
  await expect(page.getByTestId('paywall').getByRole('alert')).toContainText('pay twice')
  await page.goto('/account')
  await page.getByRole('button', { name: 'Cancel it and pay nothing' }).click()
  await expect(page.getByTestId('repeat-trial')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible()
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
