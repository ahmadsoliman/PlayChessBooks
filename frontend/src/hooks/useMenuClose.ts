// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, type RefObject } from 'react'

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

/** A menu that its screen opens and closes: a click outside `box` (the menu and its button), or
 * Escape, closes it. */
export function useCloseAway(
  box: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
) {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close.current()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [box, open])
}
