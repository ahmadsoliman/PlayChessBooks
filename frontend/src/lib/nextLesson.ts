// SPDX-License-Identifier: GPL-3.0-or-later
// The lesson after this one: the next page of the same book, or the next lesson imported into
// the same group (or among the lessons in no group).
import type { Lesson } from '../types/lesson'

/** A book's or group's lessons in reading order: by book page, then in the order imported. */
export function readingOrder(lessons: Lesson[]): Lesson[] {
  const page = (l: Lesson) => l.source.book?.page ?? Number.MAX_SAFE_INTEGER
  return [...lessons].sort((a, b) => page(a) - page(b) || a.createdAt.localeCompare(b.createdAt))
}

export function nextLesson(lesson: Lesson, all: Lesson[]): Lesson | null {
  const bookId = lesson.source.book?.bookId
  const same = all.filter((l) =>
    bookId
      ? l.source.book?.bookId === bookId
      : lesson.groupId
        ? l.groupId === lesson.groupId
        : !l.groupId && !l.source.book,
  )
  const order = readingOrder(same.some((l) => l.id === lesson.id) ? same : [...same, lesson])
  const i = order.findIndex((l) => l.id === lesson.id)
  return order[i + 1] ?? null
}
