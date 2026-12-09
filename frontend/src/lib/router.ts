// SPDX-License-Identifier: GPL-3.0-or-later
// A tiny path router: /, /import, /about, /lesson/:id.
import { useSyncExternalStore } from 'react'

export type Route =
  { name: 'library' } | { name: 'import' } | { name: 'about' } | { name: 'lesson'; id: string }

export function parseRoute(path: string): Route {
  const m = path.match(/^\/lesson\/([^/]+)\/?$/)
  if (m) return { name: 'lesson', id: decodeURIComponent(m[1]) }
  if (path.startsWith('/import')) return { name: 'import' }
  if (path.startsWith('/about')) return { name: 'about' }
  return { name: 'library' }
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
