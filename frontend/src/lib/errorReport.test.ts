// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reportError, resetErrorReports } from './errorReport'

beforeEach(() => resetErrorReports())
afterEach(() => vi.unstubAllGlobals())

describe('reportError', () => {
  it('sends the message, stack and path without the query string, once per error', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    window.history.replaceState(null, '', '/lesson/abc?share=secret')
    reportError(new Error('boom'), 'error', true)
    reportError(new Error('boom'), 'error', true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/v1\/client-errors$/)
    const body = JSON.parse(init.body as string)
    expect(body).toMatchObject({ kind: 'error', message: 'boom', path: '/lesson/abc' })
    expect(init.body).not.toContain('secret')
  })

  it('ignores errors from browser extensions and stops after a few reports', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const ext = new Error('theirs')
    ext.stack = 'Error: theirs\n at chrome-extension://abc/x.js:1'
    reportError(ext, 'error', true)
    expect(fetchMock).not.toHaveBeenCalled()
    for (let i = 0; i < 10; i++) reportError(new Error(`e${i}`), 'error', true)
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it("ignores Googlebot's refusal to register the service worker", () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const crawler = new Error('Rejected')
    crawler.stack = [
      'Error: Rejected',
      '    at wrsParams.serviceWorkers.navigator.serviceWorker.register (<anonymous>:13:645)',
      '    at https://playchessbooks.site/registerSW.js:1:98',
    ].join('\n')
    reportError(crawler, 'unhandledrejection', true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends nothing when reports are off', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    reportError(new Error('boom'), 'error', false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
