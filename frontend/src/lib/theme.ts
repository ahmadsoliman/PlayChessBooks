// SPDX-License-Identifier: GPL-3.0-or-later
// Light and dark themes. The app follows the system setting until the reader picks one;
// picking the theme the system already uses goes back to following the system.
import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'pcb-theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'
const THEME_COLOR: Record<Theme, string> = { light: '#eceff5', dark: '#0c111e' }

function systemTheme(): Theme {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
    ? 'dark'
    : 'light'
}

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

export function currentTheme(): Theme {
  return stored() ?? systemTheme()
}

const listeners = new Set<() => void>()

function apply(theme: Theme) {
  const root = document.documentElement
  root.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  listeners.forEach((fn) => fn())
}

/** Apply the saved or system theme, and follow system changes while nothing is saved. */
export function initTheme() {
  apply(currentTheme())
  if (typeof window.matchMedia !== 'function') return
  window.matchMedia(DARK_QUERY).addEventListener('change', () => {
    if (!stored()) apply(systemTheme())
  })
}

/**
 * Switch theme. With an origin point (the toggle's centre) and View Transitions, the new
 * theme spreads out from that point as a circle.
 */
export function setTheme(theme: Theme, origin?: { x: number; y: number }) {
  try {
    if (theme === systemTheme()) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, theme)
  } catch {
    // private mode: the choice lasts for this page only
  }
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  if (!origin || reduced || !doc.startViewTransition) return apply(theme)
  const root = document.documentElement
  const r = Math.hypot(
    Math.max(origin.x, window.innerWidth - origin.x),
    Math.max(origin.y, window.innerHeight - origin.y),
  )
  root.style.setProperty('--reveal-x', `${origin.x}px`)
  root.style.setProperty('--reveal-y', `${origin.y}px`)
  root.style.setProperty('--reveal-r', `${r}px`)
  doc.startViewTransition(() => apply(theme))
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'),
    () => 'light',
  )
}
