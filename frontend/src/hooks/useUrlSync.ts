// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { useLesson } from '../store/lessonStore'

/** Keep ?node=<id> in the URL so a refresh returns to the same position (M1-03). */
export function useUrlSync() {
  const currentId = useLesson((s) => s.currentId)
  const mode = useLesson((s) => s.mode)
  useEffect(() => {
    if (!currentId) return
    const url = new URL(window.location.href)
    url.searchParams.set('node', currentId)
    url.searchParams.set('mode', mode)
    window.history.replaceState(null, '', url)
  }, [currentId, mode])
}
