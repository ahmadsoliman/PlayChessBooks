// SPDX-License-Identifier: GPL-3.0-or-later
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, useDatabase } from './db'
import { listGroups } from './library'
import type { FoundRegion } from './api'
import {
  bookByFingerprint,
  bookFile,
  createBook,
  deleteBook,
  findBook,
  keepFile,
  lessonCount,
  recordLesson,
  regionsOnPage,
  regionsTouching,
  saveEdit,
  saveScan,
  setBookmark,
  withBookmark,
  type Book,
  type BookRegion,
} from './books'
import type { OpenBook } from './pdf'
import { bookPath } from './importSource'

const found = (id: string, extra: Partial<FoundRegion> = {}): FoundRegion => ({
  id,
  boxes: [[0.1, 0.1, 0.9, 0.5]],
  boardBox: [0.4, 0.1, 0.7, 0.3],
  kind: 'lesson',
  score: 1,
  continues: false,
  ...extra,
})

const book = (over: Partial<Book> = {}): Book => ({
  id: 'b',
  fingerprint: 'f',
  title: 'Endgames',
  pageCount: 10,
  groupId: 'g',
  createdAt: '',
  lastPage: 1,
  fileSize: 1,
  keepFile: false,
  pages: {},
  edits: {},
  drawn: {},
  lessons: {},
  ...over,
})

describe('regions on a page', () => {
  it('are unknown until the page was looked at', () => {
    expect(regionsOnPage(book(), 3)).toEqual([])
    expect(lessonCount(book(), 3)).toBeNull()
    expect(lessonCount(book({ pages: { 3: { regions: [], lead: null } } }), 3)).toBe(0)
  })

  it('get ids unique in the book and continue onto the next page', () => {
    const b = book({
      pages: {
        3: { regions: [found('r1'), found('r2', { continues: true })], lead: null },
        4: { regions: [], lead: [0.1, 0.05, 0.9, 0.2] },
      },
    })
    const [r1, r2] = regionsOnPage(b, 3)
    expect(r1.id).toBe('p3-r1')
    expect(r1.parts).toEqual([{ page: 3, box: [0.1, 0.1, 0.9, 0.5] }])
    expect(r2.parts[1]).toEqual({ page: 4, box: [0.1, 0.05, 0.9, 0.2] })
    // The continuation shows on page 4 too, before page 4's own lessons.
    expect(regionsTouching(b, 4).map((r) => r.id)).toEqual(['p3-r2'])
  })

  it('a continuation waits for the next page to be looked at', () => {
    const b = book({ pages: { 3: { regions: [found('r1', { continues: true })], lead: null } } })
    expect(regionsOnPage(b, 3)[0].parts).toHaveLength(1)
  })

  it('use the borders the user moved, removed or drew', () => {
    const drawn: BookRegion = {
      id: 'p3-d1',
      page: 3,
      parts: [{ page: 3, box: [0, 0.6, 1, 0.9] }],
      boardBox: null,
      kind: 'lesson',
      score: 1,
      origin: 'drawn',
    }
    const moved: BookRegion = {
      ...regionsOnPage(book({ pages: { 3: { regions: [found('r1')], lead: null } } }), 3)[0],
      parts: [{ page: 3, box: [0, 0, 1, 0.55] }],
      origin: 'adjusted',
    }
    const b = book({
      pages: { 3: { regions: [found('r1'), found('r2')], lead: null } },
      edits: { 'p3-r1': moved, 'p3-r2': null },
      drawn: { 3: [drawn] },
    })
    expect(regionsOnPage(b, 3).map((r) => [r.id, r.origin])).toEqual([
      ['p3-r1', 'adjusted'],
      ['p3-d1', 'drawn'],
    ])
    expect(lessonCount(b, 3)).toBe(2)
  })
})

describe('books in the library', () => {
  beforeEach(() => {
    useDatabase(`books-${Math.random()}`)
  })
  const open = { fingerprint: 'fp1', title: 'Endgame Manual', pageCount: 300 } as OpenBook

  it('a new book gets its own group and remembers what was found', async () => {
    const b = await createBook(open, 1234)
    expect((await listGroups()).map((g) => g.name)).toEqual(['Endgame Manual'])
    expect((await bookByFingerprint('fp1'))?.id).toBe(b.id)
    await saveScan(b.id, 12, { regions: [found('r1')], lead: null })
    const region = regionsOnPage((await findBook(b.id))!, 12)[0]
    await saveEdit(b.id, region, true)
    await recordLesson(b.id, region.id, 'lesson-1')
    const saved = (await findBook(b.id))!
    expect(saved.pages[12].regions).toHaveLength(1)
    expect(regionsOnPage(saved, 12)).toEqual([])
    expect(saved.lessons).toEqual({ 'p12-r1': 'lesson-1' })
  })

  it('keeps bookmarks, also for a book saved before there were any', async () => {
    const b = await createBook(open, 1234)
    await setBookmark(b.id, 40, true)
    await setBookmark(b.id, 12, true)
    expect((await findBook(b.id))!.bookmarks).toEqual([12, 40])
    await setBookmark(b.id, 40, false)
    expect((await findBook(b.id))!.bookmarks).toEqual([12])
    await db.books.update(b.id, { bookmarks: undefined })
    await setBookmark(b.id, 5, true)
    expect((await findBook(b.id))!.bookmarks).toEqual([5])
  })

  it('keeps the PDF only when asked, and removing the book keeps its group', async () => {
    const b = await createBook(open, 1234)
    await keepFile(b.id, new Blob(['%PDF']))
    expect((await findBook(b.id))?.keepFile).toBe(true)
    expect(await bookFile(b.id)).toBeDefined()
    await keepFile(b.id, null)
    expect(await bookFile(b.id)).toBeUndefined()
    await deleteBook(b.id)
    expect(await findBook(b.id)).toBeUndefined()
    expect(await listGroups()).toHaveLength(1)
  })
})

describe('bookmarks', () => {
  it('keeps pages in order, once each, and takes them away', () => {
    expect(withBookmark(undefined, 7, true)).toEqual([7])
    expect(withBookmark([3, 9], 7, true)).toEqual([3, 7, 9])
    expect(withBookmark([3, 7, 9], 7, true)).toEqual([3, 7, 9])
    expect(withBookmark([3, 7, 9], 7, false)).toEqual([3, 9])
  })
})

describe('bookPath', () => {
  it('opens the book at a page, and at a lesson on it', () => {
    expect(bookPath('b 1')).toBe('/book/b%201')
    expect(bookPath('b1', 12)).toBe('/book/b1?page=12')
    expect(bookPath('b1', 12, 'p12-r2')).toBe('/book/b1?page=12&region=p12-r2')
  })
})
