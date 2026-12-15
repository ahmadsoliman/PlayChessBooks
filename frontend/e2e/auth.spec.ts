// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test('the landing page is open to everyone, the app asks to sign in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Play through your chess books.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Library' })).toHaveCount(0)

  for (const path of ['/library', '/import', '/board', '/book', '/lesson/abc']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
  }
})

test('signing in opens the screen that was asked for, signing out locks it again', async ({
  page,
}) => {
  await page.goto('/library?from=test')
  await page.getByLabel('Email').fill('reader@example.com')
  await page.getByLabel('Password').fill('a-long-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
  await expect(page).toHaveURL(/\/library\?from=test$/)

  await page.goto('/library')
  await page.getByRole('link', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

test('the sample lesson opens without an account', async ({ page }) => {
  for (const path of ['/sample', '/lesson/sample']) {
    await page.goto(`${path}?mode=study`)
    await expect(page.getByRole('heading', { name: 'Nakamura – Hillarp Persson' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0)
  }
  // Signed out, the lesson leads back home, and saving it asks for an account.
  await page.getByLabel('Lesson menu').click()
  await page.getByRole('button', { name: 'Sign up to save it' }).click()
  await expect(page).toHaveURL(/\/signup$/)
  await page.goto('/sample')
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('sign up asks for a long enough password', async ({ page }) => {
  await page.goto('/signup')
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await page.getByLabel('Email').fill('new@example.com')
  await page.getByLabel('Password').fill('short')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await page.getByLabel('Password').fill('long-enough-password')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
})

test('an API answer that needs sign-in says so', async ({ page }) => {
  // The stand-in account has no token; real tokens are checked in backend/tests/test_auth.py.
  await page.addInitScript(() => localStorage.setItem('pcb-e2e-account', 'reader@example.com'))
  await page.route('**/api/v1/board', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      json: { error: { code: 'AUTH_REQUIRED', message: 'Please sign in to use this.' } },
    }),
  )
  await page.goto('/board')
  await page
    .getByLabel('Board image')
    .setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: Buffer.from('png') })
  await page.getByRole('button', { name: 'Read the board' }).click()
  await expect(page.getByText(/sign in/i).first()).toBeVisible()
})

test('the privacy policy and terms are open to everyone and linked from sign-up', async ({
  page,
}) => {
  await page.goto('/privacy')
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible()
  await expect(page.getByText(/LlamaParse by LlamaIndex/)).toBeVisible()
  await page.goto('/signup')
  await page.getByRole('link', { name: 'terms' }).click()
  await expect(page.getByRole('heading', { name: 'Terms of use' })).toBeVisible()
  // Paddle's review checks the reseller line and a refund policy anyone can open.
  await expect(page.getByText(/Paddle.com is the\s+Merchant of Record/).first()).toBeVisible()
  await page.getByRole('link', { name: 'refund policy' }).click()
  await expect(page.getByRole('heading', { name: 'Refund policy' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Money back within 14 days' })).toBeVisible()
})

test('an account can be deleted from the account page', async ({ page }) => {
  await page.goto('/account')
  await page.getByLabel('Email').fill('leaving@example.com')
  await page.getByLabel('Password').fill('a-long-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible()
  const remove = page.getByRole('button', { name: 'Delete my account' })
  await expect(remove).toBeDisabled()
  await page.getByLabel('Type “delete” to confirm').fill('delete')
  await remove.click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

test('the password-reset link opens a form for the new password, then the library', async ({
  page,
}) => {
  await page.goto('/reset-password?token_hash=pkce_abc&type=recovery')
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  // The one-time token leaves the address at once.
  await expect(page).toHaveURL(/\/reset-password$/)
  await page.getByLabel('New password', { exact: true }).fill('a-new-long-password')
  await page.getByLabel('New password again').fill('a-different-one')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('alert')).toHaveText('The two passwords don’t match.')
  await page.getByLabel('New password again').fill('a-new-long-password')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
})

test('a reset link that didn’t work says so and offers a new one', async ({ page }) => {
  await page.goto('/reset-password#error=access_denied&error_code=otp_expired')
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('This link didn’t work.')
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible()
  await expect(page).toHaveURL(/\/reset-password$/)
  // Without a link, the page asks for one.
  await page.goto('/reset-password')
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('sign-in links: asking for one, and the links in the account emails', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('button', { name: 'Email me a sign-in link instead' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in with an email link' })).toBeVisible()
  await expect(page.getByLabel('Password')).toHaveCount(0)
  await page.getByLabel('Email').fill('reader@example.com')
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
  await expect(page.getByRole('status')).toContainText('we sent it a link that signs you in')
  // The emails link to /login?with=link.
  await page.goto('/login?with=link')
  await expect(page.getByRole('heading', { name: 'Sign in with an email link' })).toBeVisible()

  // A sign-in or sign-up confirmation link opens the library, without the token in the address.
  await page.goto('/auth/confirm?token_hash=pkce_abc&type=email')
  await expect(page).toHaveURL(/\/library$/)
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
  // An email change link opens the account page.
  await page.goto('/auth/confirm?token_hash=pkce_abc&type=email_change')
  await expect(page).toHaveURL(/\/account$/)
})

test('an invitation link asks the new user to choose a password', async ({ page }) => {
  await page.goto('/auth/confirm?token_hash=pkce_abc&type=invite')
  await expect(page.getByRole('heading', { name: 'Welcome! Choose your password' })).toBeVisible()
  await expect(page).toHaveURL(/\/reset-password$/)
  await page.getByLabel('New password', { exact: true }).fill('a-new-long-password')
  await page.getByLabel('New password again').fill('a-new-long-password')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page).toHaveURL(/\/library$/)
})

test('an email link that didn’t work offers a new sign-in link', async ({ page }) => {
  await page.goto('/auth/confirm#error=access_denied&error_code=otp_expired')
  await expect(page.getByRole('heading', { name: 'Sign in with an email link' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('This link didn’t work.')
  await expect(page).toHaveURL(/\/auth\/confirm$/)
})
