// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test.use({ storageState: 'e2e/fixtures/signed-out.json' })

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

test.describe('confirm your email', () => {
  // The stand-in sign-up waits for an email link, like Supabase with "Confirm email" on.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('pcb-e2e-confirm-email', '1'))
  })

  const signUp = async (page: import('@playwright/test').Page, email: string) => {
    await page.goto('/signup')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill('long-enough-password')
    await page.getByRole('button', { name: 'Create account' }).click()
  }

  test('sign-up shows where the link went, waits before resending, and keeps the address', async ({
    page,
  }) => {
    await page.clock.install()
    await signUp(page, 'new.reader@gmail.com')
    await expect(page).toHaveURL(/\/check-email$/)
    await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible()
    await expect(page.getByTestId('pending-email')).toHaveText('new.reader@gmail.com')
    const gmail = page.getByRole('link', { name: 'Open Gmail' })
    await expect(gmail).toHaveAttribute('href', /mail\.google\.com.*in%3Aanywhere/)
    await expect(page.getByText(/Look in Spam or Junk/)).toBeVisible()

    const resend = page.getByRole('button', { name: /Send the link again in \d+ s/ })
    await expect(resend).toBeDisabled()
    // A reload keeps the address and the wait.
    await page.reload()
    await expect(page.getByTestId('pending-email')).toHaveText('new.reader@gmail.com')
    await expect(page.getByRole('button', { name: /Send the link again in \d+ s/ })).toBeDisabled()

    await page.clock.runFor(61_000)
    await page.getByRole('button', { name: 'Didn’t get it? Send it again' }).click()
    await expect(page.getByText('We sent a new link.')).toBeVisible()
    await expect(page.getByRole('button', { name: /Send the link again in \d+ s/ })).toBeDisabled()

    // A typo: back to sign-up with the address filled in.
    await page
      .getByRole('button', { name: 'Wrong address? Sign up with a different email' })
      .click()
    await expect(page).toHaveURL(/\/signup$/)
    await expect(page.getByLabel('Email')).toHaveValue('new.reader@gmail.com')
  })

  test('signing in before confirming leads to the same page', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill('reader@company.example')
    await page.getByLabel('Password').fill('a-long-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/check-email$/)
    await expect(
      page.getByText('Your account isn’t confirmed yet.', { exact: false }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /^Open / })).toHaveCount(0)
    // Nothing was sent from here yet, so it can be sent at once.
    await expect(page.getByRole('button', { name: 'Send the link again' })).toBeEnabled()
  })

  test('an address with a confirmed account is told to sign in', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('pcb-e2e-existing', JSON.stringify(['old@example.com'])),
    )
    await signUp(page, 'old@example.com')
    await expect(page.getByRole('heading', { name: 'You already have an account' })).toBeVisible()
    await page.getByRole('button', { name: 'Forgot your password?' }).click()
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
    await expect(page.getByLabel('Email')).toHaveValue('old@example.com')
  })

  test('opening the link in another tab confirms this one too', async ({ page, context }) => {
    await signUp(page, 'tabs@example.com')
    await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible()
    const other = await context.newPage()
    await other.goto('/about')
    await other.evaluate(() => localStorage.setItem('pcb-e2e-account', 'tabs@example.com'))
    await expect(page.getByRole('heading', { name: 'Your email is confirmed' })).toBeVisible()
    await page.getByRole('button', { name: 'Open your library' }).click()
    await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible()
  })

  test('opened without an address, it asks for one', async ({ page }) => {
    await page.goto('/check-email')
    await page.getByLabel('Email').fill('me@yahoo.com')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByTestId('pending-email')).toHaveText('me@yahoo.com')
    await expect(page.getByRole('link', { name: 'Open Yahoo Mail' })).toBeVisible()
  })
})
