// SPDX-License-Identifier: GPL-3.0-or-later
// Renaming the open lesson from its header (components/LessonTitle.tsx).
import { renameLesson } from '../lib/library'
import { useFixes } from './fixes'
import { useLesson } from './lessonStore'

/** The new name shows at once; false when it could not be saved, and the old one is back. */
export async function renameOpenLesson(title: string): Promise<boolean> {
  const lesson = useLesson.getState().lesson
  const name = title.trim()
  if (!lesson || !name || name === lesson.title) return true
  show(lesson.id, name)
  try {
    await renameLesson(lesson.id, name)
    return true
  } catch {
    show(lesson.id, lesson.title)
    return false
  }
}

function show(id: string, title: string) {
  const { lesson } = useLesson.getState()
  if (lesson?.id === id) useLesson.setState({ lesson: { ...lesson, title } })
  // Undoing a fixed move saves the lesson as it was before: with its new name.
  const { done } = useFixes.getState()
  if (done?.before.id === id)
    useFixes.setState({ done: { ...done, before: { ...done.before, title } } })
}
