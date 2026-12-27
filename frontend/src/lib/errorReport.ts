// SPDX-License-Identifier: GPL-3.0-or-later
// Sends errors in the browser to the API (POST /client-errors), which logs them for the
// alerts in deploy/monitoring.sh. Only the error's message, its stack and the page's path go:
// no query string, no lesson content, no account. Off in development and in the e2e build.

import { onReloadRecovered, reloadForChunkError } from './chunkReload'

/** reload: not an error, but a page that reloaded itself after its code failed to load and
 * then worked (lib/chunkReload.ts). The API logs it apart from errors, as CLIENT_RELOAD. */
type Kind = 'error' | 'unhandledrejection' | 'react' | 'reload'

const API = `${((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '')}/api/v1`
const ON =
  import.meta.env.PROD &&
  import.meta.env.VITE_FAKE_AUTH !== '1' &&
  import.meta.env.VITE_ERROR_REPORTS !== '0'
/** At most this many reports per page load, and each distinct error once. */
const MAX_REPORTS = 5

const sent = new Set<string>()

/** Crypto wallet extensions (MetaMask and the like) set window.ethereum or web3 in every page,
 * and their scripts fail on their own; the app never touches either. */
const WALLET = /\b(ethereum|web3)\b/i

/** True when every place the stack names is the page itself at line 1 rather than one of the
 * app's script files: code that an extension injected into the page, as in Safari's
 * "global code@https://playchessbooks.site/about:1:16". The app runs no inline scripts. */
function injected(stack: string): boolean {
  const places = stack.match(/https?:\/\/[^\s()@]+/g)
  if (!places) return false
  return places.every((p) => /:1:\d+$/.test(p) && !/\.(m?js|tsx?)(\?[^:]*)?:\d+:\d+$/.test(p))
}

/** Errors from browser extensions, crawlers and other scripts, which the app can't fix. */
function foreign(stack: string, message: string): boolean {
  if (/chrome-extension:|moz-extension:|safari-(web-)?extension:/.test(stack)) return true
  if (WALLET.test(message) || WALLET.test(stack)) return true
  if (injected(stack)) return true
  // Google's Web Rendering Service (Googlebot) refuses service worker registration, and its
  // stand-in for navigator.serviceWorker.register shows up in the stack as wrsParams.
  if (stack.includes('wrsParams')) return true
  // An extension that wraps navigator.serviceWorker.register in code of its own and turns the
  // registration down with a bare "Rejected".
  if (message === 'Rejected' && /ServiceWorkerContainer\.\S+ \(<anonymous>/.test(stack)) return true
  return NOISE.some((re) => re.test(message))
}

/** Browser messages that say nothing about the app: the service worker can't be fetched in a
 * private window or under strict privacy settings (the site works without it), Microsoft's link
 * scanners checking a link, and ResizeObserver's harmless warnings. */
const NOISE = [
  /^Script error\.?$/,
  /^ResizeObserver loop (limit exceeded|completed with undelivered notifications)/,
  /^Failed to register a ServiceWorker\b.*An unknown error occurred when fetching the script/,
  /^Object Not Found Matching Id:\d+/,
]

export function reportError(error: unknown, kind: Kind = 'error', send = ON): void {
  if (!send || sent.size >= MAX_REPORTS) return
  const e = error instanceof Error ? error : null
  const message = (e?.message ?? String(error)).slice(0, 1000)
  const stack = (e?.stack ?? '').slice(0, 4000)
  if (foreign(stack, message)) return
  const key = `${kind}:${message}`
  if (sent.has(key)) return
  sent.add(key)
  const body = JSON.stringify({
    kind,
    message,
    stack,
    path: window.location.pathname.slice(0, 300),
    release: __RELEASE__,
  })
  void fetch(`${API}/client-errors`, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
  }).catch(() => {})
}

/** Report uncaught errors and rejected promises from now on. */
export function startErrorReports(): void {
  if (!ON) return
  window.addEventListener('error', (ev) => {
    const error = ev.error ?? ev.message
    if (!reloadForChunkError(error)) reportError(error, 'error')
  })
  window.addEventListener('unhandledrejection', (ev) => {
    if (!reloadForChunkError(ev.reason)) reportError(ev.reason, 'unhandledrejection')
  })
  onReloadRecovered((message) => reportError(message, 'reload'))
}

/** For tests. */
export function resetErrorReports(): void {
  sent.clear()
}
