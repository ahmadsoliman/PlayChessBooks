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
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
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
