// SPDX-License-Identifier: GPL-3.0-or-later
// A screen that fails while drawing shows a way out instead of a blank page, and is reported.
// When it failed because its code didn't load, the page reloads once instead (lib/chunkReload).
// A public page keeps its text: its static copy (lib/staticCopy) stays up, with a way to reload.
import { Component, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { reloadForChunkError, willReloadFor } from '../lib/chunkReload'
import { reportError } from '../lib/errorReport'
import { reloadOnOtherAddress, showStaticCopy } from '../lib/staticCopy'

type State = { failed: boolean; reloading: boolean; staticCopy: boolean }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, reloading: false, staticCopy: false }
  private stopWatching?: () => void

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, reloading: willReloadFor(error) }
  }

  componentDidCatch(error: unknown) {
    // Set here, before the browser paints, so the error screen doesn't flash by.
    const staticCopy = showStaticCopy()
    if (staticCopy) {
      this.stopWatching ??= reloadOnOtherAddress()
      this.setState({ staticCopy })
    }
    if (reloadForChunkError(error)) return
    if (this.state.reloading) this.setState({ reloading: false })
    reportError(error, 'react')
  }

  componentWillUnmount() {
    this.stopWatching?.()
  }

  render() {
    if (!this.state.failed) return this.props.children
    // Blank for the moment before the page reloads, rather than a message that flashes by.
    if (this.state.reloading) return null
    // The app's root is hidden while the copy is up (index.css), so the notice goes in the body.
    if (this.state.staticCopy) return createPortal(<PartlyLoaded />, document.body)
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

/** Under the static copy of a page whose code failed: its text and links work, its buttons and
 * boards don't. Search engines are asked to leave it out of their snippets. */
function PartlyLoaded() {
  return (
    <div
      role="status"
      data-nosnippet=""
      className="sticky bottom-0 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-line bg-surface px-5 py-3 text-ink"
    >
      <p>Part of this page didn’t load, so some buttons may not work.</p>
      <button
        type="button"
        className="rounded-full bg-primary px-5 py-2 font-semibold text-on-primary hover:bg-primary-hover"
        onClick={() => window.location.reload()}
      >
        Reload
      </button>
    </div>
  )
}
