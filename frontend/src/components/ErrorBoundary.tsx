// SPDX-License-Identifier: GPL-3.0-or-later
// A screen that fails while drawing shows a way out instead of a blank page, and is reported.
// When it failed because its code didn't load, the page reloads once instead (lib/chunkReload).
import { Component, type ReactNode } from 'react'
import { reloadForChunkError, willReloadFor } from '../lib/chunkReload'
import { reportError } from '../lib/errorReport'

type State = { failed: boolean; reloading: boolean }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, reloading: false }

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, reloading: willReloadFor(error) }
  }

  componentDidCatch(error: unknown) {
    if (reloadForChunkError(error)) return
    if (this.state.reloading) this.setState({ reloading: false })
    reportError(error, 'react')
  }

  render() {
    if (!this.state.failed) return this.props.children
    // Blank for the moment before the page reloads, rather than a message that flashes by.
    if (this.state.reloading) return null
    return (
      <div className="flex min-h-dvh items-center justify-center bg-page px-6 text-ink">
        <div className="max-w-md text-center" role="alert">
          <h1 className="font-book text-2xl font-semibold">Something went wrong on this page.</h1>
          <p className="mt-3 text-ink-soft">
            Your library is safe. Reload the page, or go back to the library.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <button
              type="button"
              className="rounded-full bg-primary px-5 py-2.5 font-semibold text-on-primary hover:bg-primary-hover"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
            <a
              href="/library"
              className="rounded-full border border-line bg-surface px-5 py-2.5 font-semibold text-ink hover:border-ink-soft"
            >
              Library
            </a>
          </div>
        </div>
      </div>
    )
  }
}
