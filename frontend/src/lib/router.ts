// SPDX-License-Identifier: GPL-3.0-or-later
// A tiny path router: / (landing), /library, /import, /import/review, /about, /board,
// /book, /book/:id, /lesson/:id.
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

export function parseRoute(path: string): Route {
  const m = path.match(/^\/lesson\/([^/]+)\/?$/)
  if (m) return { name: 'lesson', id: decodeURIComponent(m[1]) }
  const b = path.match(/^\/book(?:\/([^/]+))?\/?$/)
  if (b) return { name: 'book', id: b[1] ? decodeURIComponent(b[1]) : null }
  if (path.startsWith('/import/review')) return { name: 'review' }
  if (path.startsWith('/import')) return { name: 'import' }
  if (path.startsWith('/about')) return { name: 'about' }
  if (path.startsWith('/board')) return { name: 'board' }
  if (path.startsWith('/library')) return { name: 'library' }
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
