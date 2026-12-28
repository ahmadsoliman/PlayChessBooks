// SPDX-License-Identifier: GPL-3.0-or-later
// A release while the site is open: a normal refresh shows the new version, and the app still
// opens without a connection. Serves the built app itself, so it can "deploy" and go offline.
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'

test.use({ serviceWorkers: 'allow' })
test.skip(({ isMobile }) => isMobile, 'the same worker on every device; one browser is enough')

const DIST = 'dist'
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
}

let release = 'one'
/** Page requests get no answer, as on a connection that hangs. */
let hang = false
/** A script file of the lesson page isn't there yet: 'page' answers it with the home page to keep
 * for a year, as Cloudflare did before src/worker/site.ts, and '404' as it does now. */
let missing: 'page' | '404' | null = null
let missed = 0
const NOT_YET = /^\/assets\/MiniBoard-/
let server: Server | undefined
let site: string

test.beforeEach(async () => {
  release = 'one'
  hang = false
  missing = null
  missed = 0
  const started = createServer((req, res) => {
    const path = normalize(new URL(req.url ?? '/', 'http://localhost').pathname)
    if (hang && req.headers['sec-fetch-mode'] === 'navigate') return
    if (missing && NOT_YET.test(path)) {
      missed++
      if (missing === '404') {
        res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
        res.end('Not found')
      } else {
        res.writeHead(200, {
          'Content-Type': 'text/html',
          'Cache-Control': 'public, max-age=31536000, immutable',
        })
        res.end(readFileSync(join(DIST, 'index.html')))
      }
      return
    }
    let file = join(DIST, path)
    // Unknown paths get index.html, as on Cloudflare (wrangler.jsonc).
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html')
    let body: Buffer | string = readFileSync(file)
    // Each release has its own index.html, and so its own sw.js.
    if (file.endsWith('index.html'))
      body = body.toString().replace('<head>', `<head><meta name="release" content="${release}">`)
    if (file.endsWith('sw.js'))
      body = body.toString().replace(/(url:\s*"index\.html",\s*revision:\s*")/, `$1${release}-`)
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    res.end(body)
  })
  server = started
  await new Promise<void>((done) => started.listen(0, 'localhost', done))
  site = `http://localhost:${(started.address() as AddressInfo).port}`
})

test.afterEach(() => stopServer())

function stopServer(): void {
  // Skipped tests run afterEach too, without a server.
  server?.closeAllConnections()
  server?.close()
  server = undefined
}

const shown = (page: Page) => page.locator('meta[name="release"]').getAttribute('content')

/** Open the page and wait until the worker controls it. */
async function openWithWorker(page: Page, path: string): Promise<void> {
  await page.goto(site + path)
  await page.evaluate(() => navigator.serviceWorker.ready)
  // Without this, a worker that doesn't claim open pages controls them from the next load.
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
}

for (const path of ['/', '/about'])
  test(`a normal refresh of ${path} shows the version just released`, async ({ page, context }) => {
    // A second tab stays open: it must not hold the old version back.
    await (await context.newPage()).goto(site + path)
    await openWithWorker(page, path)
    expect(await shown(page)).toBe('one')
    release = 'two'
    await page.reload()
    expect(await shown(page)).toBe('two')
  })

test('the app still opens with no connection, in the newest version', async ({ page }) => {
  await openWithWorker(page, '/about')
  release = 'two'
  await page.reload()
  // The new worker has replaced the saved copy.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const keys = await caches.keys()
        const cache = await caches.open(keys.find((k) => k.includes('precache'))!)
        const saved = (await cache.keys()).filter((r) => r.url.includes('/index.html'))
        return saved.map((r) => new URL(r.url).searchParams.get('__WB_REVISION__')?.split('-')[0])
      }),
    )
    .toEqual(['two'])
  stopServer()
  await page.goto(`${site}/about`)
  expect(await shown(page)).toBe('two')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('a connection that hangs gets the saved copy', async ({ page }) => {
  await openWithWorker(page, '/about')
  hang = true
  await page.goto(`${site}/about`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

const failed = (page: Page) => page.getByRole('heading', { name: 'Something went wrong' })
const board = (page: Page) => page.locator('cg-board').first()

test('a page that failed during a release works once the release is out', async ({ page }) => {
  missing = '404'
  await page.goto(`${site}/sample`)
  await expect(failed(page)).toBeVisible()
  expect(missed).toBeGreaterThan(0)
  missing = null
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(board(page)).toBeVisible()
})

test('a browser that kept the home page as a script file replaces it', async ({
  page,
  context,
}) => {
  missing = 'page'
  await page.goto(`${site}/sample`)
  await expect(failed(page)).toBeVisible()
  expect(missed).toBeGreaterThan(0)
  await page.evaluate(() => navigator.serviceWorker.ready)
  // The release is out, and a plain reload still gets the wrong copy.
  missing = null
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(failed(page)).toBeVisible()

  // The next visit (a new tab: this one has just reloaded itself).
  const later = await context.newPage()
  await later.goto(`${site}/sample`)
  await expect(board(later)).toBeVisible()
  await later.reload()
  await expect(board(later)).toBeVisible()
})
