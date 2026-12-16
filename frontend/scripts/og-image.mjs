// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the site's default link-preview picture, public/og-image.png (1200×630), from the
// wordmark logo (brand/make_assets.py). Run after changing the logo or the line, then commit:
//   npm run og-image
// Needs Playwright's Chromium (PW_CHROME_PATH to use another Chrome).
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const data = (path, type) => `data:${type};base64,${readFileSync(path).toString('base64')}`
const logo = data('public/brand/logo-wordmark.webp', 'image/webp')
const serif = data(
  'node_modules/@fontsource-variable/literata/files/literata-latin-wght-normal.woff2',
  'font/woff2',
)
const sans = data(
  'node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2',
  'font/woff2',
)

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Literata; src: url(${serif}); font-weight: 200 900; }
@font-face { font-family: Schibsted; src: url(${sans}); font-weight: 400 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: #eceff5; color: #17213b; display: flex;
  align-items: center; gap: 48px; padding: 0 72px 0 48px; }
img { width: 520px; flex: none; }
h1 { font: 600 76px/1.02 Literata, serif; letter-spacing: -0.03em; }
mark { background: linear-gradient(transparent 62%, #ffd23f 62%, #ffd23f 92%, transparent 92%); color: inherit; }
p { margin-top: 28px; font: 400 29px/1.4 Schibsted, sans-serif; color: #4f5b77; }
</style></head><body>
<img src="${logo}" alt="">
<div><h1>Play through your <mark>chess books.</mark></h1>
<p>Photograph a page or open a PDF. Step through the lines, guess the book’s moves, play it out.</p></div>
</body></html>`

const browser = await chromium.launch(
  process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
)
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(html)
await page.evaluate(() => document.fonts.ready)
await page.screenshot({ path: 'public/og-image.png' })
await browser.close()
console.log('wrote public/og-image.png')
