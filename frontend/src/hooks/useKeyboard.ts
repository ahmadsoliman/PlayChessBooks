// SPDX-License-Identifier: GPL-3.0-or-later
import { useLayoutEffect } from 'react'
import { useEngine } from '../store/engineStore'
import { useShortcutsSheet } from '../store/shortcutsSheet'
import { useLesson } from '../store/lessonStore'

/** ← → ↑ ↓ Home End F E H ? (PRD §9). Ignored while typing in a form field. */
export function useKeyboard() {
  // A layout effect: the keys work as soon as the board is on screen, not a frame later.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName))) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const sheet = useShortcutsSheet.getState()
      if (sheet.open) return
      if (e.key === '?') {
        e.preventDefault()
        return sheet.setOpen(true)
      }
      const s = useLesson.getState()
      const always: Record<string, () => void> = {
        f: s.flip,
        F: s.flip,
        e: useEngine.getState().toggle,
        E: useEngine.getState().toggle,
      }
      const book: Record<string, () => void> = {
        ArrowRight: s.next,
        ArrowLeft: s.prev,
        ArrowUp: s.backToSplit,
        ArrowDown: s.enterVariation,
        Home: s.home,
        End: s.end,
        h: s.showHint,
        H: s.showHint,
      }
      const action = always[e.key] ?? (s.mode === 'play' ? undefined : book[e.key])
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
