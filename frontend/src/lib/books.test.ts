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
  MAX_PAGES,
  nextRegion,
  puzzlesInReadingOrder,
  regionsByPage,
  regionsOnPage,
  regionsTouching,
  saveEdit,
  saveScan,
  separateBoxes,
  setBookmark,
  withBookmark,
  withoutLastPart,
  withPart,
  type Book,
  type BookRegion,
  type PageScan,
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

describe('borders that run into each other', () => {
  it('pulls apart column borders that overlap in the gutter, and leaves nested ones', () => {
    const [l, r, outer, inner] = separateBoxes([
      [0.07, 0.11, 0.51, 0.95],
      [0.5, 0.17, 0.93, 0.94],
      [0, 0, 0.3, 0.3],
      [0.05, 0.05, 0.25, 0.25],
    ])
    expect(r[0] - l[2]).toBeCloseTo(0.004)
    expect(l[1]).toBe(0.11)
    expect(r[3]).toBe(0.94)
    expect(outer).toEqual([0, 0, 0.3, 0.3])
    expect(inner).toEqual([0.05, 0.05, 0.25, 0.25])
  })

  it('draws a saved scan’s lesson and lead apart', () => {
    const b = book({
      pages: {
        2: {
          regions: [found('r1', { boxes: [[0.5, 0.2, 0.93, 0.95]] })],
          lead: [0.07, 0.1, 0.51, 0.95],
          leadParts: [[0.07, 0.1, 0.51, 0.95]],
        },
      },
    })
    const [region] = regionsOnPage(b, 2)
    // The lead is what an earlier page's lesson goes on with.
    const prev = book({
      pages: { 1: { regions: [found('r1', { continues: true })], lead: null }, ...b.pages },
    })
    const lead = regionsOnPage(prev, 1)[0].parts[1].box
    expect(region.parts[0].box[0] - lead[2]).toBeCloseTo(0.004)
  })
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

  it('follow a lesson over columns and pages, up to a limit', () => {
    const col1: [number, number, number, number] = [0.05, 0.05, 0.5, 0.95]
    const col2: [number, number, number, number] = [0.5, 0.05, 0.95, 0.4]
    const b = book({
      pages: {
        3: { regions: [found('r1', { continues: true })], lead: null },
        4: { regions: [], lead: col1, leadParts: [col1, col2], leadContinues: true },
        5: { regions: [], lead: col1, leadParts: [col1], leadContinues: true },
        6: { regions: [], lead: col1, leadParts: [col1] },
      },
    })
    const [r] = regionsOnPage(b, 3)
    expect(r.parts.map((p) => p.page)).toEqual([3, 4, 4, 5])
    expect(MAX_PAGES).toBe(3) // so page 6 is not reached
    expect(regionsTouching(b, 4).map((x) => x.id)).toEqual(['p3-r1'])
    expect(regionsTouching(b, 5).map((x) => x.id)).toEqual(['p3-r1'])
    expect(regionsTouching(b, 6)).toEqual([])
    expect([...regionsByPage(b).keys()]).toEqual([3, 4, 5])
  })

  it('a part the reader added can be on any later page, and taken away again', () => {
    const b0 = book({ pages: { 3: { regions: [found('r1')], lead: null } } })
    const [r] = regionsOnPage(b0, 3)
    const longer = withPart(r, { page: 9, box: [0.1, 0.1, 0.5, 0.3] })
    const b = book({ ...b0, edits: { [r.id]: { ...longer, origin: 'adjusted' } } })
    expect(regionsTouching(b, 9).map((x) => x.id)).toEqual(['p3-r1'])
    expect(withoutLastPart(longer).parts).toEqual(r.parts)
    expect(withoutLastPart(r).parts).toEqual(r.parts) // never the diagram's own part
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

describe('next lesson in a book', () => {
  const region = (id: string, box: [number, number, number, number], kind = 'lesson') => ({
    id,
    boxes: [box],
    boardBox: box,
    kind: kind as 'lesson',
    score: 1,
    continues: false,
  })
  const book = {
    id: 'b',
    pageCount: 30,
    pages: {
      3: {
        regions: [region('r2', [0.55, 0.1, 0.95, 0.5]), region('r1', [0.05, 0.6, 0.45, 0.9])],
        lead: null,
      },
      4: { regions: [region('r1', [0.1, 0.1, 0.9, 0.3], 'position')], lead: null },
      5: { regions: [region('r1', [0.1, 0.1, 0.9, 0.3])], lead: null },
    },
    edits: {},
    drawn: {},
    lessons: {},
  } as unknown as Book
  const all = () => true

  it('takes the left column before the right, then later pages, skipping positions', () => {
    expect(nextRegion(book, 'p3-r1', all)).toMatchObject({ region: { id: 'p3-r2' } })
    expect(nextRegion(book, 'p3-r2', all)).toMatchObject({ region: { id: 'p5-r1' } })
  })

  it('waits for a page not yet looked at, and gives up after a few pages', () => {
    expect(nextRegion(book, 'p3-r2', (p) => p !== 4)).toEqual({ wait: 4 })
    expect(nextRegion(book, 'p5-r1', (p) => p <= 11)).toBeNull()
  })
})

describe('puzzlesInReadingOrder', () => {
  const scan = (boxes: [number, number][]) =>
    ({
      regions: boxes.map(([x, y], i) => ({
        id: `r${i + 1}`,
        boxes: [[x - 0.02, y - 0.02, x + 0.32, y + 0.3]],
        boardBox: [x, y, x + 0.28, y + 0.2],
        kind: 'position',
        score: 1,
        continues: false,
      })),
      lead: null,
      rules: 5,
    }) as unknown as PageScan
  const bookOf = (s: PageScan) =>
    ({ pageCount: 3, pages: { 1: s }, edits: {}, drawn: {}, lessons: {} }) as unknown as Book
  it('goes row by row on a page of puzzles two by two', () => {
    const book = bookOf(
      scan([
        [0.1, 0.1],
        [0.55, 0.1],
        [0.1, 0.5],
        [0.55, 0.5],
      ]),
    )
    expect(puzzlesInReadingOrder(book, 1).map((r) => r.id)).toEqual([
      'p1-r1',
      'p1-r2',
      'p1-r3',
      'p1-r4',
    ])
  })
  it('goes down each column when no diagrams stand side by side', () => {
    const book = bookOf(
      scan([
        [0.1, 0.1],
        [0.55, 0.3],
        [0.1, 0.55],
        [0.55, 0.7],
      ]),
    )
    expect(puzzlesInReadingOrder(book, 1).map((r) => r.id)).toEqual([
      'p1-r1',
      'p1-r3',
      'p1-r2',
      'p1-r4',
    ])
  })
})
