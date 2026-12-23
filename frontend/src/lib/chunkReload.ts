// SPDX-License-Identifier: GPL-3.0-or-later
// When the code for a screen fails to load (a dropped connection, or a release that replaced
// the file), the page reloads once instead of staying blank. A note in sessionStorage keeps it
// to one reload: if the code fails again soon after, the error is shown and reported as usual.

const KEY = 'pcb:chunk-reload'
/** A failure this soon after the last reload doesn't reload again. */
const WINDOW_MS = 2 * 60 * 1000

let reloading = false

/** The messages browsers and Vite give when a script file of the app can't be fetched. */
const CHUNK_LOAD =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS for/i

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return CHUNK_LOAD.test(message)
}

function reloadedRecently(): boolean {
  const last = Number(sessionStorage.getItem(KEY) ?? 0)
  return Date.now() - last < WINDOW_MS
}

/** True when reloadForChunkError would reload for this error (or a reload has started). */
export function willReloadFor(error: unknown): boolean {
  if (!isChunkLoadError(error)) return false
  if (reloading) return true
  try {
    return !reloadedRecently()
  } catch {
    return false
  }
}

/** Reload the page once for a chunk load error. True when the page is reloading, so the
 * caller shouldn't report the error or show it; false otherwise, including the second time. */
export function reloadForChunkError(error: unknown): boolean {
  if (!isChunkLoadError(error)) return false
  if (reloading) return true
  try {
    if (reloadedRecently()) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // No sessionStorage (some private windows): without the note a reload could repeat.
    return false
  }
  reloading = true
  window.location.reload()
  return true
}

/** Vite fires vite:preloadError when a dynamic import or one of its files fails. The error is
 * left to go on to the error boundary, which sees that the page is already reloading. */
export function startChunkReload(): void {
  window.addEventListener('vite:preloadError', (ev) => {
    reloadForChunkError((ev as Event & { payload?: unknown }).payload)
  })
}

/** For tests. */
export function resetChunkReload(): void {
  reloading = false
}
