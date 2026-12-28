// SPDX-License-Identifier: GPL-3.0-or-later
// When the code for a screen fails to load (a dropped connection, or a release that replaced
// the file), the page reloads once instead of staying blank. A note in sessionStorage keeps it
// to one reload: if the code fails again soon after, the error is shown and reported as usual.
// Before it reloads, wrong saved copies of the files are thrown away (lib/repairFiles.ts).
// Only after startChunkReload (main.tsx, in production builds).

import { repairFiles } from './repairFiles'

const KEY = 'pcb:chunk-reload'
/** A failure this soon after the last reload doesn't reload again. */
const WINDOW_MS = 2 * 60 * 1000

let reloading = false
let started = false
/** Set while the page is navigating away. Leaving a page cancels the script files it is still
 * loading (Safari reports "Importing a module script failed."), and reloading then would cancel
 * the visitor's navigation. */
let leaving = false
let leavingTimer: ReturnType<typeof setTimeout> | undefined
/** How long to wait before reloading, so a navigation that cancelled the load is seen first. */
const RELOAD_DELAY_MS = 100

/** The messages browsers and Vite give when a script file of the app can't be fetched. Some
 * browsers still hold the home page under a script's name (missing files were answered with it
 * before src/worker/site.ts), which Safari reports as "'text/html' is not a valid JavaScript
 * MIME type". */
const CHUNK_LOAD =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS for|is not a valid JavaScript MIME type/i

/** Written just before the reload, read by the reloaded page (onReloadRecovered). */
const RELOADED = 'pcb:chunk-reloaded'
/** The reloaded page counts as recovered once it has gone this long without the same failure. */
const RECOVERY_MS = 10_000
let failedAgain = false

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? '')
}

export function isChunkLoadError(error: unknown): boolean {
  return CHUNK_LOAD.test(messageOf(error))
}

/** On the page that a chunk reload opened: calls done once, with the failure that caused the
 * reload, when the page goes RECOVERY_MS (or until the visitor leaves it) without another
 * chunk load failure. A failure that the reload didn't cure is reported as an error instead. */
export function onReloadRecovered(done: (message: string) => void): void {
  let message: string | null
  try {
    message = sessionStorage.getItem(RELOADED)
    sessionStorage.removeItem(RELOADED)
  } catch {
    return
  }
  if (message === null) return
  failedAgain = false
  let sent = false
  const send = () => {
    if (sent || failedAgain) return
    sent = true
    done(message)
  }
  setTimeout(send, RECOVERY_MS)
  window.addEventListener('pagehide', send, { once: true })
}

function reloadedRecently(): boolean {
  const last = Number(sessionStorage.getItem(KEY) ?? 0)
  return Date.now() - last < WINDOW_MS
}

/** True when reloadForChunkError would reload for this error (or a reload has started). */
export function willReloadFor(error: unknown): boolean {
  if (!started || !isChunkLoadError(error)) return false
  if (reloading || leaving) return true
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
  failedAgain = true
  if (!started) return false
  // The page is going away: the failed load is the navigation's doing, not worth a report.
  if (reloading || leaving) return true
  try {
    if (reloadedRecently()) return false
  } catch {
    // No sessionStorage (some private windows): without the note a reload could repeat.
    return false
  }
  reloading = true
  const repaired = repairFiles(messageOf(error))
  const reload = () => {
    if (leaving) return
    try {
      sessionStorage.setItem(KEY, String(Date.now()))
      sessionStorage.setItem(RELOADED, messageOf(error).slice(0, 300))
    } catch {
      reloading = false
      return
    }
    window.location.reload()
  }
  setTimeout(() => {
    if (repaired) void repaired.then(reload)
    else reload()
  }, RELOAD_DELAY_MS)
  return true
}

/** Vite fires vite:preloadError when a dynamic import or one of its files fails. The error is
 * left to go on to the error boundary, which sees that the page is already reloading. */
export function startChunkReload(): void {
  if (started) return
  started = true
  window.addEventListener('vite:preloadError', (ev) => {
    reloadForChunkError((ev as Event & { payload?: unknown }).payload)
  })
  const leave = () => {
    leaving = true
    // A navigation the visitor called off (a "leave this page?" prompt) leaves the page here.
    clearTimeout(leavingTimer)
    leavingTimer = setTimeout(() => (leaving = false), 10_000)
  }
  window.addEventListener('beforeunload', leave)
  window.addEventListener('pagehide', leave)
  // Back on the page from the back/forward cache: it can reload again if it needs to.
  window.addEventListener('pageshow', (ev) => {
    if (!ev.persisted) return
    clearTimeout(leavingTimer)
    leaving = false
    reloading = false
  })
}

/** For tests. */
export function resetChunkReload(): void {
  reloading = false
  failedAgain = false
  leaving = false
  clearTimeout(leavingTimer)
}
