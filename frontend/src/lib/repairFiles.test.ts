// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { repairFiles } from './repairFiles'

const at = (path: string) => new URL(path, document.baseURI).href
const GOOD = 'text/javascript'
const PAGE = 'text/html; charset=utf-8'

function preload(path: string) {
  const link = document.createElement('link')
  link.rel = 'modulepreload'
  link.href = path
  document.head.append(link)
}

/** What each file's saved copy is; asking past the cache gets the right one. */
let saved: Record<string, string>
let fetched: ReturnType<typeof vi.fn>

beforeEach(() => {
  saved = {}
  fetched = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.cache === 'reload') saved[url] = GOOD
    return new Response('x', { headers: { 'Content-Type': saved[url] ?? GOOD } })
  })
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => {
  document.head.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('repairFiles', () => {
  it('has nothing to do on a page without files of the app', () => {
    preload('https://elsewhere.example/assets/a.js')
    preload('/theme-init.js')
    expect(repairFiles('Importing a module script failed.')).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('gets a file again only when its copy is the home page', async () => {
    preload('/assets/good.js')
    preload('/assets/bad.js')
    saved[at('/assets/bad.js')] = PAGE
    await repairFiles('')
    const again = fetched.mock.calls.filter(([, init]) => init?.cache === 'reload')
    expect(again.map(([url]) => url)).toEqual([at('/assets/bad.js')])
  })

  it('looks at the file that the error names', async () => {
    const file = at('/assets/LessonRoute-1.js')
    saved[file] = PAGE
    await repairFiles(`Failed to fetch dynamically imported module: ${file}`)
    expect(saved[file]).toBe(GOOD)
  })

  it("removes wrong copies from the offline helper's cache, and only those", async () => {
    const entries = new Map([
      [at('/assets/good.js'), GOOD],
      [at('/assets/bad.js'), PAGE],
      [at('/index.html?__WB_REVISION__=1'), PAGE],
    ])
    const cache = {
      keys: async () => [...entries.keys()].map((url) => ({ url })),
      match: async ({ url }: { url: string }) =>
        new Response('x', { headers: { 'Content-Type': entries.get(url)! } }),
      delete: async ({ url }: { url: string }) => entries.delete(url),
    }
    vi.stubGlobal('caches', { keys: async () => ['precache'], open: async () => cache })
    preload('/assets/good.js')
    saved[at('/assets/bad.js')] = PAGE
    await repairFiles('')
    expect([...entries.keys()]).toEqual([
      at('/assets/good.js'),
      at('/index.html?__WB_REVISION__=1'),
    ])
    expect(saved[at('/assets/bad.js')]).toBe(GOOD)
  })

  it('gives up on a connection that hangs, and never rejects', async () => {
    vi.useFakeTimers()
    preload('/assets/a.js')
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    const hanging = repairFiles('')
    await vi.advanceTimersByTimeAsync(4000)
    await expect(hanging).resolves.toBeUndefined()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    await expect(repairFiles('')).resolves.toBeUndefined()
  })
})
