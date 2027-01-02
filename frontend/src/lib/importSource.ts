// SPDX-License-Identifier: GPL-3.0-or-later
// What the import flow reads (PRD §24.4): a photo, or a lesson region cut out of a PDF page.
// The review page doesn't know or care which; only where it returns to differs.
import type { TextRun } from './api'
import type { BookRef } from '../types/lesson'
import type { PuzzleStart } from './puzzleStart'

export type ImportOrigin = { kind: 'photo' } | ({ kind: 'pdf' } & BookRef)

export interface ImportSource {
  image: Blob
  /** Object URL of `image` for the review; revoked when the source is replaced. */
  preview: string
  /** Where the lesson's text goes on: the region's other parts, or more photos (text only). */
  continuations?: Blob[]
  /** The PDF's own text for the region, read before any OCR. */
  textLayer?: TextRun[]
  groupId: string | null
  origin: ImportOrigin
  /** Who is to move, from the PDF's own text beside the diagram ("W" / "B"). */
  sideHint?: 'w' | 'b'
  /** A game that starts at its title, not at a diagram: no board is looked for. `move1`: its text
   * starts with move 1, so it is read from the starting position. */
  noBoard?: { move1: boolean }
  /** "Just load the position": skip the text and open the board in Explore. */
  positionOnly?: boolean
  /** "Solve this puzzle": once the board is checked, the puzzle screen opens. It opens at once
   * when the board was read without doubt and the page says who moves. */
  puzzle?: PuzzleStart
  /** Reached with "Next lesson" from a lesson opened in the library: the new lesson's back
   * button goes there too, instead of to the book. */
  backToLibrary?: boolean
}

let pending: ImportSource | null = null

/** Hand a source to the review page (`/import/review`). */
export function setPendingImport(source: ImportSource) {
  if (pending && pending.preview !== source.preview) URL.revokeObjectURL(pending.preview)
  pending = source
}

export const pendingImport = () => pending

/** Where "back" goes from the review, and from the lesson it makes out of a book's page. */
export function returnPath(origin: ImportOrigin): string {
  return origin.kind === 'pdf' ? bookPath(origin.bookId, origin.page, origin.regionId) : '/import'
}

/** A book, open at `page`; with `regionId`, that lesson's border is shown and marked. */
export function bookPath(bookId: string, page?: number, regionId?: string) {
  const q = new URLSearchParams()
  if (page) q.set('page', String(page))
  if (page && regionId) q.set('region', regionId)
  const query = q.toString()
  return `/book/${encodeURIComponent(bookId)}${query ? `?${query}` : ''}`
}

/** The lesson's link back to its book page, if it came from one. */
export function bookRef(origin: ImportOrigin): BookRef | null {
  if (origin.kind !== 'pdf') return null
  const { bookId, title, page, regionId } = origin
  return { bookId, title, page, regionId }
}
