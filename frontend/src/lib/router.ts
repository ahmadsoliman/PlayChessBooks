// SPDX-License-Identifier: GPL-3.0-or-later
// A tiny path router: / (landing), /library, /import, /import/review, /about, /board,
// /book, /book/:id, /lesson/:id, /sample, /analysis, /play, /login, /signup, /reset-password,
// /auth/confirm, /account, /pricing, /privacy, /terms.
import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'library' }
  | { name: 'import' }
  | { name: 'review' }
  | { name: 'book'; id: string | null }
  | { name: 'about' }
  | { name: 'board' }
  | { name: 'lesson'; id: string }
  | { name: 'sample' }
  | { name: 'analysis' }
  | { name: 'play' }
  | { name: 'login'; signUp: boolean }
  | { name: 'resetPassword' }
  | { name: 'confirm' }
  | { name: 'account' }
  | { name: 'pricing' }
  | { name: 'privacy' }
  | { name: 'terms' }
  | { name: 'sharedGroup' }

export function parseRoute(path: string): Route {
  const m = path.match(/^\/lesson\/([^/]+)\/?$/)
  if (m) {
    const id = decodeURIComponent(m[1])
    // Older links to /lesson/sample open the public sample too.
    return id === 'sample' ? { name: 'sample' } : { name: 'lesson', id }
  }
  if (/^\/sample\/?$/.test(path)) return { name: 'sample' }
  const b = path.match(/^\/book(?:\/([^/]+))?\/?$/)
  if (b) return { name: 'book', id: b[1] ? decodeURIComponent(b[1]) : null }
  if (path.startsWith('/import/review')) return { name: 'review' }
  if (path.startsWith('/import')) return { name: 'import' }
  if (path.startsWith('/about')) return { name: 'about' }
  if (path.startsWith('/board')) return { name: 'board' }
  if (path.startsWith('/library')) return { name: 'library' }
  if (/^\/analysis\/?$/.test(path)) return { name: 'analysis' }
  if (/^\/play\/?$/.test(path)) return { name: 'play' }
  if (path.startsWith('/login')) return { name: 'login', signUp: false }
  if (path.startsWith('/signup')) return { name: 'login', signUp: true }
  if (/^\/reset-password\/?$/.test(path)) return { name: 'resetPassword' }
  if (/^\/auth\/confirm\/?$/.test(path)) return { name: 'confirm' }
  if (/^\/account\/?$/.test(path)) return { name: 'account' }
  if (/^\/pricing\/?$/.test(path)) return { name: 'pricing' }
  if (/^\/privacy\/?$/.test(path)) return { name: 'privacy' }
  if (/^\/terms\/?$/.test(path)) return { name: 'terms' }
  if (/^\/shared-group\/?$/.test(path)) return { name: 'sharedGroup' }
  return { name: 'home' }
}

const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  window.addEventListener('popstate', fn)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('popstate', fn)
  }
}

export function navigate(path: string, replace = false) {
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  listeners.forEach((fn) => fn())
}

export function useRoute(): Route {
  const path = useSyncExternalStore(subscribe, () => window.location.pathname)
  return parseRoute(path)
}

/** Screens anyone can open; every other one needs a signed-in account. The sample lesson is
 * built into the app and uses no backend, so it is public too. */
export const isPublic = (route: Route) =>
  route.name === 'home' ||
  route.name === 'about' ||
  route.name === 'pricing' ||
  route.name === 'privacy' ||
  route.name === 'terms' ||
  route.name === 'login' ||
  route.name === 'resetPassword' ||
  route.name === 'confirm' ||
  route.name === 'sample'
