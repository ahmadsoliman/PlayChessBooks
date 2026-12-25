// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, type RefObject } from 'react'

/** A dropdown made with <details>: a click outside it, or Escape, closes it. */
export function useMenuClose(menu: RefObject<HTMLDetailsElement | null>) {
  useEffect(() => {
    const close = (e: Event) => {
      const d = menu.current
      if (!d?.open) return
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !d.contains(e.target as Node))
        d.open = false
    }
    // Capturing: a board that keeps its pointer events to itself still counts as outside.
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', close)
    }
  }, [menu])
}
