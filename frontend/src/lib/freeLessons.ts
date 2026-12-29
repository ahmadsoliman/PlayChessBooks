// SPDX-License-Identifier: GPL-3.0-or-later
// The lessons of the free books (/free-books). A book's first ones are open to everyone: each is a
// file of its own (public/free-books, made by backend/scripts/build_free_books.py), fetched when it
// is opened, so the app's own code stays small. The rest come from the server, for signed-in
// readers only (lib/freeLibrary.ts).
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

/** The lesson; null when there is none at that address; `locked` when it needs an account and
 * nobody is signed in; `failed` when it couldn't be fetched. */
export async function loadFreeLesson(id: string): Promise<Lesson | null | 'locked' | 'failed'> {
  const { book, lesson } = freeLessonPlace(id)
  const { freeBookBySlug, freeBookLessons, isOpenLesson } = await import('../content/freeBooks')
  const found = freeBookBySlug(book)
  if (!found || !freeBookLessons(found).some((l) => l.slug === lesson)) return null
  if (!isOpenLesson(found, lesson)) {
    const { loadLockedLesson } = await import('./freeLibrary')
    return loadLockedLesson(book, lesson)
  }
  try {
    const res = await fetch(`/free-books/${book}/${lesson}.json`)
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return 'failed'
    return (await res.json()) as Lesson
  } catch {
    return 'failed'
  }
}
