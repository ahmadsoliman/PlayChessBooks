// SPDX-License-Identifier: GPL-3.0-or-later
// The lessons of the free books (/free-books), open to everyone. Each one is a file of its own
// (public/free-books, made by backend/scripts/build_free_books.py), fetched when it is opened,
// so the app's own code stays small and the service worker doesn't download whole books.
import type { Lesson } from '../types/lesson'

const PREFIX = 'free-'

export const freeLessonId = (book: string, lesson: string) => `${PREFIX}${book}/${lesson}`
export const freeLessonPath = (book: string, lesson: string) => `/free-books/${book}/${lesson}`
export const isFreeLesson = (id: string) => id.startsWith(PREFIX)

/** The book and the lesson in it that a free lesson's id names. */
export function freeLessonPlace(id: string): { book: string; lesson: string } {
  const [book, lesson = ''] = id.slice(PREFIX.length).split('/')
  return { book, lesson }
}

/** The lesson, or null when there is none at that address (or it can't be fetched). */
export async function loadFreeLesson(id: string): Promise<Lesson | null> {
  const { book, lesson } = freeLessonPlace(id)
  try {
    const res = await fetch(`/free-books/${book}/${lesson}.json`)
    // An address with no file answers with the app's page, which isn't JSON.
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
    return (await res.json()) as Lesson
  } catch {
    return null
  }
}
