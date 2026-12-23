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

  it('ignores crypto wallet extensions and scripts injected into the page', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    // Safari, from a wallet extension on the About page.
    const wallet = new TypeError(
      "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
    )
    wallet.stack = 'global code@https://playchessbooks.site/about:1:16'
    reportError(wallet, 'error', true)
    // The same kind of injected script, with a message that names nothing.
    const page = new TypeError('x is not a function')
    page.stack = 'global code@https://playchessbooks.site/library:1:42'
    reportError(page, 'error', true)
    // Chrome's form.
    const chrome = new Error('web3 is not defined')
    chrome.stack = 'ReferenceError: web3 is not defined\n    at https://playchessbooks.site/:1:5'
    reportError(chrome, 'error', true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("still reports errors from the app's own scripts, line 1 included", () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const ours = new TypeError('null is not an object')
    ours.stack = [
      'render@https://playchessbooks.site/assets/index-abc123.js:1:5012',
      'global code@https://playchessbooks.site/about:1:16',
    ].join('\n')
    reportError(ours, 'error', true)
    const theme = new Error('boom')
    theme.stack = 'global code@https://playchessbooks.site/theme-init.js:1:20'
    reportError(theme, 'error', true)
    reportError(new Error('no stack at all'), 'error', true)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('sends nothing when reports are off', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    reportError(new Error('boom'), 'error', false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('reportError noise', () => {
  it('ignores service worker refusals, link scanners and ResizeObserver warnings', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    // An extension that wraps serviceWorker.register.
    const rejected = new Error('Rejected')
    rejected.stack = [
      'Error: Rejected',
      '    at ServiceWorkerContainer.<anonymous> (<anonymous>:573:453)',
      '    at ServiceWorkerContainer.register (<anonymous>:364:195)',
      '    at https://playchessbooks.site/registerSW.js:1:98',
    ].join('\n')
    reportError(rejected, 'unhandledrejection', true)
    const sw = new TypeError(
      "Failed to register a ServiceWorker for scope ('https://playchessbooks.site/') with script ('https://playchessbooks.site/sw.js'): An unknown error occurred when fetching the script.",
    )
    reportError(sw, 'unhandledrejection', true)
    reportError(
      'Object Not Found Matching Id:1, MethodName:update, ParamCount:4',
      'unhandledrejection',
      true,
    )
    reportError('ResizeObserver loop completed with undelivered notifications.', 'error', true)
    reportError('ResizeObserver loop limit exceeded', 'error', true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still reports a plain "Rejected" from the app and other service worker failures', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const ours = new Error('Rejected')
    ours.stack = 'Error: Rejected\n    at https://playchessbooks.site/assets/index-abc.js:1:500'
    reportError(ours, 'unhandledrejection', true)
    reportError(
      new TypeError(
        "Failed to register a ServiceWorker for scope ('https://playchessbooks.site/') with script ('https://playchessbooks.site/sw.js'): The script has an unsupported MIME type ('text/html').",
      ),
      'unhandledrejection',
      true,
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
