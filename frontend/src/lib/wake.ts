// SPDX-License-Identifier: GPL-3.0-or-later
// The server sleeps after a few quiet minutes and takes 10 to 20 seconds to start (api/README.md).
// Screens from which a page is read next call this, so that the start has a head start.
import { accessToken } from './auth'
import { lessonsAllowed } from './paywall'

const BASE = `${((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '')}/api/v1`
const PAUSE_MS = 60_000
let last = -Infinity

/** Start the server if it sleeps, else keep it up a little longer. Waits for nothing and never
 * fails: reading a page starts the server anyway. */
export async function wakeServer(): Promise<void> {
  if (Date.now() - last < PAUSE_MS || !lessonsAllowed()) return
  last = Date.now()
  try {
    if (!(await accessToken())) return
    // No Authorization header: the answer is public, and the browser needs no second request first.
    await fetch(`${BASE}/health?wake=1`, { cache: 'no-store' })
  } catch {
    // Offline, or no session: the page's own request says what is wrong.
  }
}
