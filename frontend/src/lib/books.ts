// SPDX-License-Identifier: GPL-3.0-or-later
// PDF books in the library (PRD §24.6). A book is a group of lessons plus what was found on
// its pages; the PDF itself is saved only if the user keeps it.
import type { FoundRegion, PageBox } from './api'
import { repo } from './repo'
import { createGroup } from './library'
import type { OpenBook, RegionPart } from './pdf'

/** What finding lessons on one page gave, cached so a book is never scanned twice. */
export interface PageScan {
  regions: FoundRegion[]
  lead: PageBox | null
}

/** A lesson on the book's pages, ready to draw and to read. */
export interface BookRegion {
  id: string // unique in the book: "p12-r2", or "p12-d1" for a border the user drew
  page: number // the page with the diagram
  parts: RegionPart[] // a second part is the text's continuation on the next page
  boardBox: PageBox | null // null for a border drawn by hand
  kind: 'lesson' | 'position'
  score: number
  origin: 'found' | 'drawn' | 'adjusted'
}

export interface Book {
  id: string
  fingerprint: string
  title: string
  pageCount: number
  groupId: string
  createdAt: string
  lastPage: number
  fileSize: number
  keepFile: boolean
  pages: Record<number, PageScan>
  /** Borders the user moved (or removed: null), by region id. */
  edits: Record<string, BookRegion | null>
  /** Borders the user drew, by page. */
  drawn: Record<number, BookRegion[]>
  /** Lessons made from regions, by region id. */
  lessons: Record<string, string>
  /** Pages the reader bookmarked, in page order. Books opened before bookmarks have none. */
  bookmarks?: number[]
}

export interface BookFile {
  id: string
  /** The PDF's bytes. Older records hold a Blob; WebKit can't always store one (e.g. in
   * private windows), so new ones hold an ArrayBuffer. */
  file: Blob | ArrayBuffer
}

/** Below this score a border is drawn dashed: check it before using it. */
export const LOW_SCORE = 0.5

/** The lessons whose diagram is on `page`, with continuations, edits and drawn borders. */
export function regionsOnPage(book: Book, page: number): BookRegion[] {
  const scan = book.pages[page]
  const found: BookRegion[] = (scan?.regions ?? []).map((r) => {
    const parts: RegionPart[] = r.boxes.map((box) => ({ page, box }))
    const lead = book.pages[page + 1]?.lead
    if (r.continues && lead) parts.push({ page: page + 1, box: lead })
    return {
      id: `p${page}-${r.id}`,
      page,
      parts,
      boardBox: r.boardBox,
      kind: r.kind,
      score: r.score,
      origin: 'found' as const,
    }
  })
  const edited = found
    .map((r) => (r.id in book.edits ? book.edits[r.id] : r))
    .filter((r): r is BookRegion => r !== null)
  return [...edited, ...(book.drawn[page] ?? [])]
}

/** Every region with a part on `page`: its own lessons plus ones that continue onto it. */
export function regionsTouching(book: Book, page: number): BookRegion[] {
  const before = page > 1 ? regionsOnPage(book, page - 1) : []
  return [
    ...before.filter((r) => r.parts.some((p) => p.page === page)),
    ...regionsOnPage(book, page),
  ]
}

/** Pages whose lessons are known, and how many each has. */
export function lessonCount(book: Book, page: number): number | null {
  return book.pages[page] ? regionsOnPage(book, page).length : null
}

export const findBook = (id: string) => repo().getBook(id)
export const listBooks = () => repo().listBooks()
export const bookByFingerprint = (fp: string) => repo().bookByFingerprint(fp)
export const bookFile = (id: string) => repo().getBookFile(id)

/** A new book (and its group) for a PDF that was just opened. */
export async function createBook(open: OpenBook, size: number): Promise<Book> {
  const group = await createGroup(open.title)
  const book: Book = {
    id: crypto.randomUUID(),
    fingerprint: open.fingerprint,
    title: open.title,
    pageCount: open.pageCount,
    groupId: group.id,
    createdAt: new Date().toISOString(),
    lastPage: 1,
    fileSize: size,
    keepFile: false,
    pages: {},
    edits: {},
    drawn: {},
    lessons: {},
    bookmarks: [],
  }
  await repo().putBook(book)
  return book
}

const change = (id: string, fn: (b: Book) => void) => repo().changeBook(id, fn)

export const saveScan = (id: string, page: number, scan: PageScan) =>
  change(id, (b) => {
    b.pages[page] = scan
  })

export const saveLastPage = (id: string, page: number) =>
  change(id, (b) => {
    b.lastPage = page
  })

export const saveEdit = (id: string, region: BookRegion, removed = false) =>
  change(id, (b) => {
    if (region.origin === 'drawn') {
      const list = (b.drawn[region.page] ?? []).filter((r) => r.id !== region.id)
      b.drawn[region.page] = removed ? list : [...list, region]
    } else {
      b.edits[region.id] = removed ? null : { ...region, origin: 'adjusted' }
    }
  })

export const recordLesson = (id: string, regionId: string, lessonId: string) =>
  change(id, (b) => {
    b.lessons[regionId] = lessonId
  })

/** The book's bookmarks with `page` added (or taken away), in page order. */
export function withBookmark(marks: number[] | undefined, page: number, on: boolean): number[] {
  const rest = (marks ?? []).filter((p) => p !== page)
  return on ? [...rest, page].sort((a, b) => a - b) : rest
}

export const setBookmark = (id: string, page: number, on: boolean) =>
  change(id, (b) => {
    b.bookmarks = withBookmark(b.bookmarks, page, on)
  })

/** Keep the PDF with the book (or stop keeping it). */
export const keepFile = (id: string, file: Blob | null) => repo().setBookFile(id, file)

/** Remove the book (and its kept PDF). Its lessons and group stay in the library. */
export const deleteBook = (id: string) => repo().deleteBook(id)

/** Open PDFs, kept in memory while the app runs, so going to a lesson and back is quick. */
export const openBooks = new Map<string, OpenBook & { file: Blob }>()
