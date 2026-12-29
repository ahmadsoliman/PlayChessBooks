// SPDX-License-Identifier: GPL-3.0-or-later
import { Chess } from 'chess.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHELF } from '../components/landing/contentLinks'
import {
  freeLessonId,
  freeLessonPath,
  freeLessonPlace,
  isFreeLesson,
  loadFreeLesson,
} from '../lib/freeLessons'
import { locksFor } from '../lib/paywall'
import { isPublic, parseRoute } from '../lib/router'
import { isMemoryLesson, isPublicLesson } from '../lib/unsaved'
import type { Lesson, MoveNode } from '../types/lesson'
import { FREE_BOOKS, freeBookLessons, nextFreeLesson } from './freeBooks'

/** The lesson files as they are served, by their address. */
const FILES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../public/free-books/*/*.json', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([path, text]) => [path.replace('../../public', ''), text]),
)
const read = (book: string, lesson: string) =>
  JSON.parse(FILES[`/free-books/${book}/${lesson}.json`]) as Lesson

/** Plays every move of the lesson, side lines too; the number of moves. */
function play(node: MoveNode): number {
  let moves = 0
  for (const child of node.children) {
    const board = new Chess(node.fenAfter)
    expect(board.move(child.san).lan, child.id).toBe(child.uci)
    expect(board.fen().split(' ')[0]).toBe(child.fenAfter.split(' ')[0])
    moves += 1 + play(child)
  }
  return moves
}

describe('free books', () => {
  it.each(FREE_BOOKS.map((b) => [b.slug, b] as const))(
    '%s: every listed lesson has its file, and every move can be played',
    (slug, book) => {
      const lessons = freeBookLessons(book)
      expect(new Set(lessons.map((l) => l.slug)).size).toBe(lessons.length)
      const files = Object.keys(FILES).filter((f) => f.startsWith(`/free-books/${slug}/`))
      expect(files.sort()).toEqual(lessons.map((l) => `/free-books/${slug}/${l.slug}.json`).sort())
      for (const l of lessons) {
        const lesson = read(slug, l.slug)
        expect(lesson.id).toBe(freeLessonId(slug, l.slug))
        expect(lesson.title).toBe(`${l.label}: ${l.title}`)
        expect(play(lesson.root) > 0).toBe(l.moves > 0)
        // A position without moves is there for its text.
        if (!l.moves) expect(lesson.intro.length).toBeGreaterThan(0)
      }
    },
  )

  it('credits the author, the edition and its source', () => {
    for (const b of FREE_BOOKS) {
      expect(b.credit).toContain(b.author)
      expect(b.credit).toContain(String(b.year))
      expect(b.source_url).toMatch(/^https:\/\//)
    }
  })

  it('goes on to the next lesson until the book ends', () => {
    const lessons = freeBookLessons(FREE_BOOKS[0])
    const id = (i: number) => freeLessonId(FREE_BOOKS[0].slug, lessons.at(i)!.slug)
    expect(nextFreeLesson(id(0))).toMatchObject({ slug: lessons[1].slug, id: id(1) })
    expect(nextFreeLesson(id(-1))).toBeNull()
    expect(nextFreeLesson('free-no-such-book/example-1')).toBeNull()
  })

  it('the shelf on the landing page and in the library says what is there', () => {
    expect(SHELF).toEqual(
      FREE_BOOKS.map((b) => [b.slug, b.title, b.author, freeBookLessons(b).length]),
    )
  })
})

describe('a free lesson', () => {
  const id = freeLessonId('chess-fundamentals', 'example-1')
  afterEach(() => vi.unstubAllGlobals())

  it('has an address of its own that opens signed out', () => {
    const route = parseRoute(freeLessonPath('chess-fundamentals', 'example-1'))
    expect(route).toEqual({ name: 'freeLesson', slug: 'chess-fundamentals', lesson: 'example-1' })
    expect(isPublic(route)).toBe(true)
    expect(parseRoute('/free-books')).toEqual({ name: 'freeBooks' })
    expect(parseRoute('/free-books/chess-fundamentals')).toEqual({
      name: 'freeBook',
      slug: 'chess-fundamentals',
    })
    expect(freeLessonPlace(id)).toEqual({ book: 'chess-fundamentals', lesson: 'example-1' })
  })

  it('is never in the library, and Study is open without the plan', () => {
    expect(isFreeLesson(id) && isMemoryLesson(id) && isPublicLesson(id)).toBe(true)
    const locks = locksFor({ has_access: false, free_lesson_ids: [] as string[] } as Parameters<
      typeof locksFor
    >[0])
    expect(locks.study(id)).toBe(false)
    expect(locks.study('a-saved-lesson')).toBe(true)
  })

  it('is fetched when it is opened, and missing when there is no such file', async () => {
    vi.stubGlobal('fetch', (path: string) => {
      // An address with no file answers with the app's own page.
      return Promise.resolve(
        path in FILES
          ? new Response(FILES[path], {
              headers: { 'content-type': 'application/json' },
            })
          : new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
      )
    })
    expect((await loadFreeLesson(id))?.id).toBe(id)
    expect(await loadFreeLesson(freeLessonId('chess-fundamentals', 'nope'))).toBeNull()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
    expect(await loadFreeLesson(id)).toBeNull()
  })
})
