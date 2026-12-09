// SPDX-License-Identifier: GPL-3.0-or-later
// Motion helpers for the landing page demos (PRD §23.3).
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(fn: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', fn)
  return () => mq.removeEventListener('change', fn)
}

/** True when the user asked the system for less motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches,
    () => false,
  )
}

/** True while the element is at least partly on screen. */
export function useInView(ref: RefObject<Element | null>): boolean {
  // Without IntersectionObserver (old browsers, tests) treat everything as on screen.
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.25,
    })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return inView
}

/**
 * Index of the frame to show. Advances after each frame's duration while `active`, and loops.
 * With reduced motion it stays on `still` (usually the last frame).
 */
export function useFrames(durations: readonly number[], active: boolean, still: number): number {
  const reduced = useReducedMotion()
  const [i, setI] = useState(0)
  useEffect(() => {
    if (reduced || !active) return
    const id = setTimeout(() => setI((i + 1) % durations.length), durations[i])
    return () => clearTimeout(id)
  }, [i, active, reduced, durations])
  return reduced ? still : i
}
