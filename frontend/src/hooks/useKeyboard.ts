// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { useLesson } from '../store/lessonStore'

/** ← → ↑ ↓ Home End F (PRD §9). Ignored while typing in a form field. */
export function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName))) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const s = useLesson.getState()
      const actions: Record<string, () => void> = {
        ArrowRight: s.next,
        ArrowLeft: s.prev,
        ArrowUp: s.backToSplit,
        ArrowDown: s.enterVariation,
        Home: s.home,
        End: s.end,
        f: s.flip,
        F: s.flip,
      }
      const action = actions[e.key]
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
