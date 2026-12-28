// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig, devices } from '@playwright/test'

// Use a locally installed Chrome when Playwright's own download isn't available.
const chrome = process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {}

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://localhost:4173',
    // The PWA service worker would hide API requests from page.route() mocks.
    serviceWorkers: 'block',
    // Signed in with the stand-in account (VITE_FAKE_AUTH): the library stays in the browser. The
    // guided tours were seen before, except in e2e/tour.spec.ts. e2e/auth.spec.ts starts signed out. The paid plan is on; the stand-in account has access
    // unless a test takes it away (e2e/account.spec.ts).
    storageState: 'e2e/fixtures/signed-in.json',
  },
  webServer: {
    command:
      'VITE_FAKE_AUTH=1 VITE_BILLING_ENABLED=1 npm run build && E2E=1 npx vite preview --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions: chrome } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions: chrome } },
    // Most photo imports come from iPhones: Safari's engine, phone size, touch.
    // Needs `npx playwright install webkit`; skip it with --project desktop --project mobile.
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
  ],
})
