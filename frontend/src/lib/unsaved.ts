// SPDX-License-Identifier: GPL-3.0-or-later
// Lessons that are open but not in the library: the sample and "Open the board in Explore".
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'
import { GAME_LESSON_PREFIX, gameLessonById } from '../content/gameLesson'
import { isFreeLesson } from './freeLessons'

export const SAMPLE_ID = 'sample'
export const UNSAVED_ID = 'unsaved'

let unsaved: Lesson | null = null

export function setUnsaved(lesson: Lesson) {
  unsaved = lesson
}

/** Lessons kept in memory, never saved as they are: the sample, the famous games, the free
 * books' lessons (lib/freeLessons.ts), an unsaved board and a share link. */
export const isMemoryLesson = (id: string) =>
  isPublicLesson(id) || id === UNSAVED_ID || id === 'shared'

/** A public lesson anyone can open signed out: the sample, the famous games and the free books'
 * lessons. */
export const isPublicLesson = (id: string) =>
  id === SAMPLE_ID || id.startsWith(GAME_LESSON_PREFIX) || isFreeLesson(id)

export function memoryLesson(id: string): Lesson | null {
  if (id.startsWith(GAME_LESSON_PREFIX)) return gameLessonById(id)
  if (id === SAMPLE_ID) return { ...(fixture as Lesson), id: SAMPLE_ID }
  if (id === UNSAVED_ID) return unsaved && { ...unsaved, id: UNSAVED_ID }
  return null
}
