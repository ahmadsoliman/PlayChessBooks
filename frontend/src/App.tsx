// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { LessonScreen } from './components/LessonScreen'
import fixture from './fixtures/bishop-vs-pawns.lesson.json'
import { useLesson, type Mode } from './store/lessonStore'
import type { Lesson } from './types/lesson'

// Until the import flow and library exist (M7), the app opens the fixture lesson.
export default function App() {
  const loaded = useLesson((s) => !!s.lesson)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    useLesson.getState().load(fixture as Lesson, params.get('node') ?? undefined)
    const mode = params.get('mode') as Mode | null
    if (mode === 'study' || mode === 'explore') useLesson.getState().setMode(mode)
  }, [])
  return loaded ? <LessonScreen /> : null
}
