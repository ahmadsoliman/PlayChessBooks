// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isChunkLoadError,
  onReloadRecovered,
  reloadForChunkError,
  resetChunkReload,
  startChunkReload,
  willReloadFor,
} from './chunkReload'

const chunk = () =>
  new TypeError(
    'Failed to fetch dynamically imported module: https://playchessbooks.site/assets/AuthScreen-03RY1_Fp.js',
  )

let reload: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  resetChunkReload()
  startChunkReload()
  reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('isChunkLoadError', () => {
  it("knows each browser's message and Vite's", () => {
    expect(isChunkLoadError(chunk())).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(
      isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/a.js')),
    ).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
    // Safari, when a file a newer release replaced comes back as the home page.
    expect(
      isChunkLoadError(
        new TypeError(
          "'text/html' is not a valid JavaScript MIME type for module script 'https://playchessbooks.site/assets/FeatureDemos-nMtf1nNn.js'.",
        ),
      ),
    ).toBe(true)
    expect(isChunkLoadError(new TypeError('x is not a function'))).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
  })
})

describe('reloadForChunkError', () => {
  it('reloads once, then lets a second failure through to be shown and reported', () => {
    expect(willReloadFor(chunk())).toBe(true)
    expect(reloadForChunkError(chunk())).toBe(true)
    // Other reports of the same failure while the page reloads stay quiet.
    expect(reloadForChunkError(chunk())).toBe(true)
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)

    // The page after the reload: the note in sessionStorage is still there.
    resetChunkReload()
    expect(willReloadFor(chunk())).toBe(false)
    expect(reloadForChunkError(chunk())).toBe(false)
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads again once the last reload is a few minutes old', () => {
    expect(reloadForChunkError(chunk())).toBe(true)
    vi.runAllTimers()
    resetChunkReload()
    vi.advanceTimersByTime(3 * 60 * 1000)
    expect(reloadForChunkError(chunk())).toBe(true)
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it("doesn't reload, or report, when leaving the page cancelled the load", () => {
    window.dispatchEvent(new Event('beforeunload'))
    expect(reloadForChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(reload).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('pcb:chunk-reload')).toBeNull()
  })

  it('drops a pending reload when the page starts to leave', () => {
    expect(reloadForChunkError(chunk())).toBe(true)
    window.dispatchEvent(new Event('pagehide'))
    vi.runAllTimers()
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads again after a navigation the visitor called off', () => {
    window.dispatchEvent(new Event('beforeunload'))
    vi.advanceTimersByTime(11_000)
    expect(reloadForChunkError(chunk())).toBe(true)
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('leaves other errors alone', () => {
    expect(reloadForChunkError(new TypeError('x is not a function'))).toBe(false)
    expect(willReloadFor(new TypeError('x is not a function'))).toBe(false)
    vi.runAllTimers()
    expect(reload).not.toHaveBeenCalled()
  })

  it("doesn't reload without sessionStorage, which keeps it to one reload", () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(reloadForChunkError(chunk())).toBe(false)
    vi.runAllTimers()
    expect(reload).not.toHaveBeenCalled()
  })

  it("reloads on Vite's preload error without swallowing it", () => {
    const ev = new Event('vite:preloadError', { cancelable: true }) as Event & { payload: unknown }
    ev.payload = chunk()
    window.dispatchEvent(ev)
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(ev.defaultPrevented).toBe(false)
  })
})

describe('onReloadRecovered', () => {
  it('tells, on the reloaded page, that the reload worked', () => {
    expect(reloadForChunkError(chunk())).toBe(true)
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
    // The reloaded page.
    resetChunkReload()
    const done = vi.fn()
    onReloadRecovered(done)
    vi.advanceTimersByTime(5_000)
    expect(done).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5_000)
    expect(done).toHaveBeenCalledTimes(1)
    expect(done.mock.calls[0][0]).toContain('AuthScreen-03RY1_Fp.js')
    // Once only, and not again on a later page.
    window.dispatchEvent(new Event('pagehide'))
    onReloadRecovered(done)
    vi.runAllTimers()
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('tells nothing when the code fails again after the reload', () => {
    reloadForChunkError(chunk())
    vi.runAllTimers()
    resetChunkReload()
    const done = vi.fn()
    onReloadRecovered(done)
    expect(reloadForChunkError(chunk())).toBe(false)
    vi.runAllTimers()
    expect(done).not.toHaveBeenCalled()
  })

  it('tells it early when the visitor leaves the reloaded page first', () => {
    reloadForChunkError(chunk())
    vi.runAllTimers()
    resetChunkReload()
    const done = vi.fn()
    onReloadRecovered(done)
    window.dispatchEvent(new Event('pagehide'))
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('does nothing on a page that no chunk reload opened', () => {
    const done = vi.fn()
    onReloadRecovered(done)
    vi.runAllTimers()
    expect(done).not.toHaveBeenCalled()
  })
})
