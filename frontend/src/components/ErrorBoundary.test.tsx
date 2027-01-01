// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetChunkReload, startChunkReload } from '../lib/chunkReload'
import { dropStaticCopy, resetStaticCopy } from '../lib/staticCopy'
import { ErrorBoundary } from './ErrorBoundary'

const report = vi.hoisted(() => vi.fn())
vi.mock('../lib/errorReport', () => ({ reportError: report }))

function Throws({ error }: { error: Error }): never {
  throw error
}

const chunk = () =>
  new TypeError(
    'Failed to fetch dynamically imported module: https://playchessbooks.site/assets/LessonRoute-D-ET6N_G.js',
  )

let reload: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  resetChunkReload()
  startChunkReload()
  report.mockClear()
  reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('ErrorBoundary', () => {
  it("reloads once when a screen's code didn't load, showing and reporting nothing", () => {
    const { container } = render(
      <ErrorBoundary>
        <Throws error={chunk()} />
      </ErrorBoundary>,
    )
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(report).not.toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('shows the error and reports it when the code fails again after the reload', () => {
    sessionStorage.setItem('pcb:chunk-reload', String(Date.now()))
    render(
      <ErrorBoundary>
        <Throws error={chunk()} />
      </ErrorBoundary>,
    )
    expect(reload).not.toHaveBeenCalled()
    expect(report).toHaveBeenCalledWith(expect.any(TypeError), 'react')
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
  })

  it('reports other errors without reloading', () => {
    render(
      <ErrorBoundary>
        <Throws error={new TypeError('x is not a function')} />
      </ErrorBoundary>,
    )
    expect(reload).not.toHaveBeenCalled()
    expect(report).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})

describe('ErrorBoundary on a page with a static copy', () => {
  const COPY = '<h1>King’s Gambit</h1>'
  /** The page as the build writes it: the copy above the app's root. */
  function open(path: string) {
    document.body.innerHTML = `<div id="prerendered" data-path="${path}">${COPY}</div><div id="root"></div>`
    return render(
      <ErrorBoundary>
        <Throws error={chunk()} />
      </ErrorBoundary>,
      { container: document.getElementById('root')! },
    )
  }
  const copy = () => document.getElementById('prerendered')

  beforeEach(() => {
    sessionStorage.setItem('pcb:chunk-reload', String(Date.now()))
    vi.stubGlobal('location', { ...window.location, pathname: '/openings/kings-gambit', reload })
  })
  afterEach(() => {
    cleanup()
    resetStaticCopy()
    document.body.innerHTML = ''
  })

  it('keeps the text, offers to reload, and still reports the error', () => {
    open('/openings/kings-gambit')
    vi.runAllTimers()
    expect(copy()?.innerHTML).toBe(COPY)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(report).toHaveBeenCalledWith(expect.any(TypeError), 'react')
    expect(reload).not.toHaveBeenCalled()
    screen.getByRole('button', { name: 'Reload' }).click()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('keeps the text while the page reloads by itself the first time', () => {
    sessionStorage.clear()
    open('/openings/kings-gambit')
    expect(copy()).not.toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(report).not.toHaveBeenCalled()
  })

  it('brings the text back when the app fails after it took over the page', () => {
    document.body.innerHTML = `<div id="prerendered" data-path="/openings/kings-gambit">${COPY}</div><div id="root"></div>`
    dropStaticCopy()
    expect(copy()).toBeNull()
    render(
      <ErrorBoundary>
        <Throws error={new TypeError('x is not a function')} />
      </ErrorBoundary>,
      { container: document.getElementById('root')! },
    )
    expect(copy()?.innerHTML).toBe(COPY)
    expect(copy()?.nextElementSibling?.id).toBe('root')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('never shows the copy of another address', () => {
    open('/')
    expect(copy()).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
  })

  it('opens the right page when Back changes the address, but not for a place on this page', () => {
    open('/openings/kings-gambit')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(reload).not.toHaveBeenCalled()
    vi.stubGlobal('location', { ...window.location, pathname: '/library', reload })
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
