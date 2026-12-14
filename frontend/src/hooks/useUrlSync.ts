// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { saveResume } from '../lib/resume'
import { isMemoryLesson } from '../lib/unsaved'
import { useLesson } from '../store/lessonStore'

/** Keep ?node=<id> in the URL so a refresh returns to the same position (M1-03), and keep
 * it in the library too. */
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

  // Remember where a saved lesson was left, so opening it again continues there.
  const lessonId = useLesson((s) => s.lesson?.id)
  useEffect(() => {
    if (!currentId || !lessonId || isMemoryLesson(lessonId)) return
    const t = setTimeout(() => void saveResume(lessonId, currentId, mode).catch(() => {}), 400)
    return () => clearTimeout(t)
  }, [lessonId, currentId, mode])
}
