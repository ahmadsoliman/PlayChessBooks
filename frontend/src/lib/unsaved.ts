// SPDX-License-Identifier: GPL-3.0-or-later
// Lessons that are open but not in the library: the sample and "Open the board in Explore".
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'

export const SAMPLE_ID = 'sample'
export const UNSAVED_ID = 'unsaved'

let unsaved: Lesson | null = null

export function setUnsaved(lesson: Lesson) {
  unsaved = lesson
}

export function memoryLesson(id: string): Lesson | null {
  if (id === SAMPLE_ID) return { ...(fixture as Lesson), id: SAMPLE_ID }
  if (id === UNSAVED_ID) return unsaved && { ...unsaved, id: UNSAVED_ID }
  return null
}
