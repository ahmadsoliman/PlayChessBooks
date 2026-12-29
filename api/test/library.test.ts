// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetKeys } from '../src/auth'
import { handle, type BackendStub } from '../src/handle'
import { keepScans, scanKey, type LibraryBook } from '../src/library'
import { ANA, SITE, envWith, fakeR2, fakeSupabase, hex, pdf, token, workersStreams } from './fakes'

const noBackend: BackendStub = {
  fetch: () => Promise.reject(new Error('not used')), awake: async () => false,
  wake: async () => {}, logs: async () => [],
}
const BOOK = '/files/v1/library/chess-fundamentals'
let r2: ReturnType<typeof fakeR2>

beforeEach(() => {
  resetKeys()
  r2 = fakeR2()
  fakeSupabase()
  workersStreams()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function call(path: string, who: string | null, method = 'GET') {
  const headers: Record<string, string> = { Origin: SITE }
  if (who) headers.Authorization = `Bearer ${who}`
  return handle(new Request(`https://api.test${path}`, { method, headers }), envWith(r2.bucket), noBackend, () => {})
}

const scan = pdf('the scan')
const aBook = (sha256 = hex(createHash('sha256').update(scan).digest())): LibraryBook => ({
  pdf: { url: 'https://source.test/a.pdf', sha256, bytes: scan.length, pages: 1 }, book: { slug: 'a' }, lessons: {},
})

describe('the free books', () => {
  it('answers nothing to anyone who is not signed in', async () => {
    const bad = [
      null, 'nonsense', await token(ANA, {}, true), await token(ANA, { exp: Math.floor(Date.now() / 1000) - 60 }),
      await token(ANA, { is_anonymous: true }), await token(ANA, { role: 'anon' }),
    ]
    // The first lesson too: it is open on the website, but not from here.
    const paths = ['', '/lessons/example-1', '/lessons/example-5', '/lessons/game-14', '/pdf', '/lessons/none', '/other']
    for (const who of bad)
      for (const path of paths) {
        const res = await call(`${BOOK}${path}`, who)
        expect(res.status).toBe(401)
        expect(Object.keys((await res.json()) as object)).toEqual(['error'])
      }
    expect((await call('/files/v1/library/', null)).status).toBe(401)
  })

  it('gives a signed-in reader the contents, the borders and each lesson', async () => {
    const ana = await token(ANA)
    const res = await call(BOOK, ana)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE)
    const book = (await res.json()) as { pages: number; borders: Record<string, unknown>; lessons?: unknown; pdf?: unknown }
    expect(book.pages).toBe(266)
    expect(book.lessons ?? book.pdf).toBeUndefined()
    const slugs = Object.keys(book.borders)
    expect(slugs).toHaveLength(84)
    for (const slug of slugs) {
      const lesson = await call(`${BOOK}/lessons/${slug}`, ana)
      expect(lesson.headers.get('Cache-Control')).toBe('private, no-store')
      expect(await lesson.json()).toMatchObject({ id: `free-chess-fundamentals/${slug}` })
    }
  })

  it('has nothing else', async () => {
    const ana = await token(ANA)
    for (const path of ['/lessons', '/lessons/', '/lessons/none', '/lessons/constructor', '/lessons/example-5/x', '/pdf/x', '/x'])
      expect((await call(`${BOOK}${path}`, ana)).status).toBe(404)
    expect((await call('/files/v1/library/none', ana)).status).toBe(404)
    expect((await call(`${BOOK}/pdf`, ana, 'DELETE')).status).toBe(405)
  })

  it('gives the scan once it is kept, and never through a reader’s own files', async () => {
    const ana = await token(ANA)
    expect((await call(`${BOOK}/pdf`, ana)).status).toBe(503)
    const key = 'library/chess-fundamentals-8523df9a1d6b.pdf'
    r2.files.set(key, { data: scan, meta: {} })
    const res = await call(`${BOOK}/pdf`, ana)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(res.headers.get('Content-Length')).toBe(String(scan.length))
    expect(await res.text()).toBe('%PDF the scan')
    expect(await (await call('/files/v1/books', ana)).json()).toEqual([])
    expect((await call('/files/v1/books/..%2Flibrary%2Fchess-fundamentals-8523df9a1d6b', ana)).status).toBe(404)
  })
})

describe('keeping the scans', () => {
  it('fetches a missing one, once', async () => {
    const get = vi.fn(async () => new Response(scan))
    vi.stubGlobal('fetch', get)
    vi.spyOn(console, 'log').mockReturnValue()
    await keepScans(envWith(r2.bucket), [aBook()])
    await keepScans(envWith(r2.bucket), [aBook()])
    expect(get).toHaveBeenCalledTimes(1)
    expect([...r2.files.keys()]).toEqual([scanKey(aBook())])
  })

  it('keeps nothing that is not the file the borders were measured on', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue()
    vi.stubGlobal('fetch', async () => new Response(scan))
    await keepScans(envWith(r2.bucket), [aBook('0'.repeat(64))])
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }))
    await keepScans(envWith(r2.bucket), [aBook()])
    expect(r2.files.size).toBe(0)
    expect(error).toHaveBeenCalledTimes(2)
  })
})
