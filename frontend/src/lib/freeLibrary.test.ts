// SPDX-License-Identifier: GPL-3.0-or-later
import { Chess } from 'chess.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FREE_BOOKS, freeBookLessons } from '../content/freeBooks'
import type { Lesson, MoveNode } from '../types/lesson'
import * as auth from './auth'
import { nextRegion, regionsByPage, sharedLessons, type Book } from './books'
import { freeLessonId, loadFreeLesson } from './freeLessons'
import { asBook, loadLibraryBook, openLibraryBook, type LibraryBook } from './freeLibrary'
import { lessonPath } from './lessonPath'
import { setRepo, type Repo } from './repo'

/** What the server keeps (api/library), as signed-in readers get it. */
const LIBRARY = Object.values(
  import.meta.glob<string>('../../../api/library/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).map((text) => JSON.parse(text) as { book: LibraryBook; lessons: Record<string, string> })
const { book: BOOK } = LIBRARY.find((b) => b.book.slug === 'chess-fundamentals')!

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

const as = (status: 'signedIn' | 'signedOut') =>
  vi
    .spyOn(auth, 'getAuth')
    .mockReturnValue(
      status === 'signedIn'
        ? { status, account: { id: 'u', email: null, name: null, providers: [] } }
        : { status },
    )

describe('what the server keeps of a free book', () => {
  it('is every lesson of the contents page, and every move can be played', () => {
    expect(LIBRARY.map((b) => b.book.slug).sort()).toEqual(FREE_BOOKS.map((b) => b.slug).sort())
    for (const { book, lessons } of LIBRARY) {
      const listed = freeBookLessons(FREE_BOOKS.find((b) => b.slug === book.slug)!)
      expect(Object.keys(lessons)).toEqual(listed.map((l) => l.slug))
      for (const l of listed) {
        const lesson = JSON.parse(lessons[l.slug]) as Lesson
        expect(lesson.id).toBe(freeLessonId(book.slug, l.slug))
        expect(lesson.title).toBe(`${l.label}: ${l.title}`)
        expect(play(lesson.root) > 0).toBe(l.moves > 0)
        if (!l.moves) expect(lesson.intro.length).toBeGreaterThan(0)
      }
    }
  })
})

describe('the book in a reader’s library', () => {
  const book = asBook(BOOK, 'g1')

  it('has a border on every lesson, linked to it, and no page left to look at', () => {
    const lessons = freeBookLessons(BOOK)
    expect(sharedLessons(book).map((l) => l.id)).toEqual(
      lessons.map((l) => freeLessonId(BOOK.slug, l.slug)),
    )
    expect(Object.keys(book.pages)).toHaveLength(BOOK.pages)
    const byPage = regionsByPage(book)
    const drawn = [...byPage.values()].flat()
    expect(new Set(drawn.map((r) => r.id)).size).toBe(lessons.length)
    // From the first example to the last game, only the pages of prose have none.
    const without = Array.from({ length: 262 - 19 + 1 }, (_, i) => 19 + i).filter(
      (p) => !byPage.has(p),
    )
    expect(without).toEqual([93, 126, 159, 160, 161, 173, 174])
  })

  it('goes from each lesson to the next, in the book’s order', () => {
    const slugs = freeBookLessons(BOOK).map((l) => l.slug)
    const all = sharedLessons(book)
    all.slice(0, -1).forEach(({ region }, i) => {
      const next = nextRegion(book, region.id, () => true)
      expect(next && 'region' in next && next.region.id, slugs[i]).toBe(all[i + 1].region.id)
    })
  })

  it('opens a lesson with the way back to its page', () => {
    const id = freeLessonId('chess-fundamentals', 'example-5')
    expect(lessonPath(id, { mode: 'study', back: '/book/b1?page=25' })).toBe(
      '/free-books/chess-fundamentals/example-5?mode=study&back=%2Fbook%2Fb1%3Fpage%3D25',
    )
  })
})

describe('for signed-in readers only', () => {
  const locked = freeLessonId('chess-fundamentals', 'example-5')
  const fetched = vi.fn()
  beforeEach(() => {
    fetched.mockImplementation(() =>
      Promise.resolve(
        Response.json(fetched.mock.lastCall![0].endsWith('/example-5') ? { id: locked } : BOOK),
      ),
    )
    vi.stubGlobal('fetch', fetched)
    vi.spyOn(auth, 'accessToken').mockResolvedValue('the-token')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    fetched.mockReset()
    setRepo(null)
  })

  it('asks the server for nothing while signed out', async () => {
    as('signedOut')
    expect(await loadFreeLesson(locked)).toBe('locked')
    await expect(loadLibraryBook('chess-fundamentals')).rejects.toThrow('Sign in')
    await expect(openLibraryBook('chess-fundamentals')).rejects.toThrow('Sign in')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('fetches a lesson with the reader’s token', async () => {
    as('signedIn')
    expect(await loadFreeLesson(locked)).toEqual({ id: locked })
    expect(fetched).toHaveBeenCalledWith(
      expect.stringMatching(/\/files\/v1\/library\/chess-fundamentals\/lessons\/example-5$/),
      { headers: { Authorization: 'Bearer the-token' } },
    )
    // A build without the server's address gets the site's own page.
    fetched.mockResolvedValue(
      new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
    )
    expect(await loadFreeLesson(locked)).toBe('failed')
    fetched.mockResolvedValue(Response.json({ error: {} }, { status: 401 }))
    expect(await loadFreeLesson(locked)).toBe('failed')
  })

  it('puts the book in the library once', async () => {
    as('signedIn')
    const books: Book[] = []
    const groups: { id: string; name: string }[] = []
    setRepo({
      listBooks: async () => books,
      putBook: async (b: Book) => void books.push(b),
      listGroups: async () => groups,
      putGroups: async (g: { id: string; name: string }[]) => void groups.push(...g),
    } as unknown as Repo)
    const first = await openLibraryBook('chess-fundamentals')
    expect(first).toMatchObject({ shared: 'chess-fundamentals', pageCount: 266, lastPage: 19 })
    expect((await openLibraryBook('chess-fundamentals')).id).toBe(first.id)
    // Removed and opened again: a new book in the group it had.
    books.length = 0
    expect((await openLibraryBook('chess-fundamentals')).groupId).toBe(first.groupId)
    expect(groups).toHaveLength(1)
  })
})
