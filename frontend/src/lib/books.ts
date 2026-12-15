// SPDX-License-Identifier: GPL-3.0-or-later
// PDF books in the library (PRD §24.6). A book is a group of lessons plus what was found on
// its pages; the PDF itself is saved only if the user keeps it.
import type { FoundRegion, PageBox } from './api'
import { repo, type Progress } from './repo'
import { createGroup } from './library'
import type { OpenBook, RegionPart } from './pdf'

/** What finding lessons on one page gave, cached so a book is never scanned twice. */
export interface PageScan {
  regions: FoundRegion[]
  lead: PageBox | null
  /** Pages scanned before lessons could run over several columns have only `lead`. */
  leadParts?: PageBox[]
  leadContinues?: boolean
}

/** A lesson on the book's pages, ready to draw and to read. */
export interface BookRegion {
  id: string // unique in the book: "p12-r2", or "p12-d1" for a border the user drew
  page: number // the page with the diagram
  parts: RegionPart[] // the first holds the diagram; the rest are where its text goes on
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

/** How far a lesson found on a page may run on (docs/split-lessons.md). */
export const MAX_PAGES = 3
export const MAX_PARTS = 6

/** Room left between two borders, and the most two borders may overlap and still be pulled
 * apart (a share of the page). */
const BORDER_GAP = 0.004
const MOST_OVERLAP = 0.03

/** The boxes with small overlaps taken out: two boxes that overlap (or come closer than the
 * gap) by at most MOST_OVERLAP on one side are cut back to BORDER_GAP apart, half-way between
 * them. Bigger overlaps (a box inside another) stay. Same rule as the server's separate_boxes
 * (backend/app/pipeline/regions.py), for books scanned before it. */
export function separateBoxes(boxes: PageBox[]): PageBox[] {
  const out = boxes.map((b) => [...b] as PageBox)
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]
      const b = out[j]
      const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + BORDER_GAP
      const oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + BORDER_GAP
      if (ox <= 0 || oy <= 0) continue
      const axis = ox <= oy ? 0 : 1
      if ((axis === 0 ? ox : oy) > MOST_OVERLAP + BORDER_GAP) continue
      const [first, second] = a[axis] + a[axis + 2] <= b[axis] + b[axis + 2] ? [a, b] : [b, a]
      const mid = (first[axis + 2] + second[axis]) / 2
      first[axis + 2] = mid - BORDER_GAP / 2
      second[axis] = mid + BORDER_GAP / 2
    }
  }
  return out
}

/** A page's scan with its borders pulled apart (scans saved before the server did it). */
const tidied = new WeakMap<PageScan, PageScan>()
function tidy(scan: PageScan | undefined): PageScan | undefined {
  if (!scan) return scan
  let t = tidied.get(scan)
  if (!t) {
    const lead = scan.leadParts ?? (scan.lead ? [scan.lead] : [])
    const all = separateBoxes([...scan.regions.flatMap((r) => r.boxes), ...lead])
    let k = 0
    t = {
      ...scan,
      regions: scan.regions.map((r) => ({ ...r, boxes: r.boxes.map(() => all[k++]) })),
      leadParts: all.slice(k),
    }
    tidied.set(scan, t)
  }
  return t
}

/** The text at the top of `page` that ends a lesson from an earlier page. */
function leadOf(page: PageScan | undefined): { boxes: PageBox[]; continues: boolean } {
  const scan = tidy(page)
  if (!scan) return { boxes: [], continues: false }
  const boxes = scan.leadParts ?? (scan.lead ? [scan.lead] : [])
  return { boxes, continues: Boolean(scan.leadContinues) }
}

/** The lessons whose diagram is on `page`, with continuations, edits and drawn borders. */
export function regionsOnPage(book: Book, page: number): BookRegion[] {
  const scan = tidy(book.pages[page])
  const found: BookRegion[] = (scan?.regions ?? []).map((r) => {
    const parts: RegionPart[] = r.boxes.map((box) => ({ page, box }))
    // Follow the text over the next pages, while each one's lead fills the page.
    let goesOn = r.continues
    for (let next = page + 1; goesOn && next < page + MAX_PAGES; next++) {
      const lead = leadOf(book.pages[next])
      if (!lead.boxes.length) break
      parts.push(...lead.boxes.map((box) => ({ page: next, box })))
      goesOn = lead.continues
    }
    parts.splice(MAX_PARTS)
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
  return regionsByPage(book).get(page) ?? []
}

/** Every region of the book by the pages it has a part on: on each page, the lessons
 * that continue onto it come first, then its own. A part the user added can be on any
 * later page, so every page with something on it is looked at. */
export function regionsByPage(book: Book): Map<number, BookRegion[]> {
  const pages = new Set([
    ...Object.keys(book.pages),
    ...Object.keys(book.drawn),
    ...Object.values(book.edits).flatMap((r) => (r ? [String(r.page)] : [])),
  ])
  const byPage = new Map<number, BookRegion[]>()
  for (const page of [...pages].map(Number).sort((a, b) => a - b)) {
    for (const region of regionsOnPage(book, page)) {
      for (const p of new Set(region.parts.map((part) => part.page))) {
        const list = byPage.get(p) ?? []
        list.push(region)
        byPage.set(p, list)
      }
    }
  }
  return byPage
}

/** The region with one more part, where its text goes on (a box the user drew). */
export const withPart = (region: BookRegion, part: RegionPart): BookRegion => ({
  ...region,
  parts: [...region.parts, part],
})

/** The region without its last part (never the one with the diagram). */
export const withoutLastPart = (region: BookRegion): BookRegion => ({
  ...region,
  parts: region.parts.length > 1 ? region.parts.slice(0, -1) : region.parts,
})

/** Pages whose lessons are known, and how many each has. */
export function lessonCount(book: Book, page: number): number | null {
  return book.pages[page] ? regionsOnPage(book, page).length : null
}

export const findBook = (id: string) => repo().getBook(id)
export const listBooks = () => repo().listBooks()
export const bookByFingerprint = (fp: string) => repo().bookByFingerprint(fp)
export const bookFile = (id: string, onProgress?: Progress) => repo().getBookFile(id, onProgress)

/** The book's PDF if this device has a copy (kept in the account or not). */
export const deviceCopy = async (id: string): Promise<Blob | undefined> =>
  repo()
    .deviceFiles?.get(id)
    .catch(() => undefined)

/** Keep a copy of the PDF on this device, so the book opens here without choosing it again.
 * Best effort: a full disk must not stop the book from opening. */
export const saveDeviceCopy = async (id: string, file: Blob): Promise<void> =>
  repo()
    .deviceFiles?.put(id, file)
    .catch((e) => console.warn('Could not keep the PDF here', e))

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
export const keepFile = (id: string, file: Blob | null, onProgress?: Progress) =>
  repo().setBookFile(id, file, onProgress)

/** Remove the book (and its kept PDF). Its lessons and group stay in the library. */
export const deleteBook = (id: string) => repo().deleteBook(id)

/** Open PDFs, kept in memory while the app runs, so going to a lesson and back is quick. */
export const openBooks = new Map<string, OpenBook & { file: Blob }>()

/** Lessons on a page in reading order: the left column top to bottom, then the right. */
export function lessonsInReadingOrder(book: Book, page: number): BookRegion[] {
  const key = (r: BookRegion) => {
    const [x0, y0, x1] = r.parts[0].box
    return [(x0 + x1) / 2 < 0.5 ? 0 : 1, y0] as const
  }
  return regionsOnPage(book, page)
    .filter((r) => r.kind === 'lesson')
    .sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1])
}

/** How far on "Next lesson" looks for the next lesson in a book. */
export const NEXT_LESSON_PAGES = 6

/**
 * The lesson after `regionId` in the book, in reading order. `scanned(page)` says whether a
 * page has been looked at; an unscanned page on the way gives { wait: page }.
 */
export function nextRegion(
  book: Book,
  regionId: string,
  scanned: (page: number) => boolean,
): { region: BookRegion } | { wait: number } | null {
  const from = Number(/^p(\d+)-/.exec(regionId)?.[1] ?? 0)
  if (!from) return null
  const last = Math.min(book.pageCount, from + NEXT_LESSON_PAGES)
  for (let page = from; page <= last; page++) {
    if (!scanned(page)) return { wait: page }
    const list = lessonsInReadingOrder(book, page)
    const after = page === from ? list.slice(list.findIndex((r) => r.id === regionId) + 1) : list
    if (page === from && !list.some((r) => r.id === regionId)) continue
    if (after.length) return { region: after[0] }
  }
  return null
}
