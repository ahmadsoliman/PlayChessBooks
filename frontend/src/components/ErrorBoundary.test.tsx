// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetChunkReload, startChunkReload } from '../lib/chunkReload'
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
