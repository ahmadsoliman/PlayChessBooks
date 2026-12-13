// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { boardOnlyLesson } from './library'
import { nextLesson, readingOrder } from './nextLesson'
import type { Lesson } from '../types/lesson'

const FEN = '8/8/8/8/8/8/8/K6k w - - 0 1'
function lesson(id: string, at: string, more: Partial<Lesson> = {}): Lesson {
  return { ...boardOnlyLesson(FEN, id), id, createdAt: at, ...more }
}
const inBook = (id: string, page: number, at = '2026-01-01') =>
  lesson(id, at, {
    groupId: 'g-book',
    source: {
      diagramLabel: null,
      bookStyle: 'figurine-wb',
      book: { bookId: 'b1', title: 'Book', page, regionId: `p${page}-r1` },
    },
  })

describe('next lesson', () => {
  it('follows the book by page, whatever order the lessons were made in', () => {
    const all = [
      inBook('p30', 30, '2026-01-01'),
      inBook('p12', 12, '2026-01-03'),
      inBook('p20', 20),
    ]
    expect(readingOrder(all).map((l) => l.id)).toEqual(['p12', 'p20', 'p30'])
    expect(nextLesson(all[1], all)?.id).toBe('p20')
    expect(nextLesson(all[0], all)).toBeNull()
  })

  it('follows a group in the order imported, and lessons in no group among themselves', () => {
    const a = lesson('a', '2026-01-01', { groupId: 'g' })
    const b = lesson('b', '2026-01-02', { groupId: 'g' })
    const loose1 = lesson('l1', '2026-01-01')
    const loose2 = lesson('l2', '2026-01-05')
    const all = [b, loose2, a, loose1, inBook('p1', 1)]
    expect(nextLesson(a, all)?.id).toBe('b')
    expect(nextLesson(b, all)).toBeNull()
    expect(nextLesson(loose1, all)?.id).toBe('l2')
  })
})
