// SPDX-License-Identifier: GPL-3.0-or-later
// The static copy of a public page, which the build writes into its HTML (scripts/prerender.mjs).
// It is on show until the app has drawn the same page. When the app's code fails instead, it
// stays, or comes back, so readers and search engines keep the page's text
// (components/ErrorBoundary).

/** The copy after the app took its place, in case the app fails later on the same page. */
let removed: HTMLElement | null = null

function here(): string {
  return window.location.pathname.replace(/\/+$/, '') || '/'
}

function onShow(): HTMLElement | null {
  return document.getElementById('prerendered')
}

/** The app's own screen is ready: takes the copy off the page. */
export function dropStaticCopy(): void {
  const copy = onShow()
  if (!copy) return
  removed = copy
  copy.remove()
}

/** Takes the copy off the page when it is of another address, so it never hides an app screen. */
export function dropOtherStaticCopy(): void {
  if (onShow() && onShow()?.dataset.path !== here()) dropStaticCopy()
}

/** The app failed: shows the copy of this very page, if there is one. False when there is none,
 * as on the app's own screens (/library) or after moving to another page. */
export function showStaticCopy(): boolean {
  dropOtherStaticCopy()
  if (onShow()) return true
  const root = document.getElementById('root')
  if (!root || removed?.dataset.path !== here()) return false
  root.before(removed)
  return true
}

/** While the copy stands in for a failed app, Back and Forward only change the address: opens
 * the page that belongs to it. Links to a place on the same page are left alone. */
export function reloadOnOtherAddress(): () => void {
  const shown = here()
  const check = () => {
    if (here() !== shown) window.location.reload()
  }
  window.addEventListener('popstate', check)
  return () => window.removeEventListener('popstate', check)
}

/** For tests. */
export function resetStaticCopy(): void {
  removed = null
}
