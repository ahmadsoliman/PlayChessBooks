// SPDX-License-Identifier: GPL-3.0-or-later
// What the server keeps of the free books for signed-in readers: the lessons that aren't open to
// everyone, the text of the contents page, and the book's own PDF with a border on every lesson
// (api/src/library.ts). Signing up is enough; none of it needs the plan or uses up a free lesson.
import type { FreeBook } from '../content/freeBooks'
import type { Lesson } from '../types/lesson'
import type { PageBox } from './api'
import { accessToken, getAuth, onAuthChange } from './auth'
import { listBooks, RULES, type Book, type BookRegion } from './books'
import { freeLessonId } from './freeLessons'
import { createGroup, listGroups } from './library'
import { repo, type Progress } from './repo'
import { transfer } from './storageTransfer'

const BASE = (import.meta.env.VITE_BOOK_FILES_URL as string | undefined)?.replace(/\/+$/, '') ?? ''
const address = (path: string) => `${BASE}/files/v1/library/${path}`

/** The whole book as signed-in readers have it. */
export interface LibraryBook extends FreeBook {
  /** Of the PDF. */
  pages: number
  bytes: number
  /** Where each lesson is in the PDF, in the book's order: page, left, top, right, bottom. */
  borders: Record<string, [page: number, ...box: PageBox][]>
}

export class NeedsAccount extends Error {
  constructor() {
    super('Sign in to read this book.')
  }
}
const NOT_NOW = 'This book can’t be loaded right now. Please try again in a few minutes.'

/** Waits for the saved session, then gives the header for it. */
async function signedIn(): Promise<Record<string, string>> {
  if (getAuth().status === 'loading')
    await new Promise<void>((resolve) => {
      const stop = onAuthChange(() => {
        if (getAuth().status === 'loading') return
        stop()
        resolve()
      })
    })
  if (getAuth().status === 'signedOut') throw new NeedsAccount()
  const token = await accessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function json<T>(path: string): Promise<T> {
  const headers = await signedIn()
  const res = await fetch(address(path), { headers }).catch(() => null)
  // Without the server (a build without its address) the site answers with its own page.
  if (!res?.ok || !res.headers.get('content-type')?.includes('json')) throw new Error(NOT_NOW)
  return (await res.json()) as T
}

export const loadLibraryBook = (slug: string) => json<LibraryBook>(slug)

export async function loadLockedLesson(
  book: string,
  lesson: string,
): Promise<Lesson | 'locked' | 'failed'> {
  try {
    return await json<Lesson>(`${book}/lessons/${lesson}`)
  } catch (e) {
    return e instanceof NeedsAccount ? 'locked' : 'failed'
  }
}

/** The book's PDF from the server. */
export async function libraryPdf(slug: string, onProgress?: Progress): Promise<Blob> {
  const headers = await signedIn()
  const res = await transfer('GET', address(`${slug}/pdf`), headers, { onProgress }).catch(
    () => null,
  )
  if (res?.status !== 200 || res.blob.type.includes('html')) throw new Error(NOT_NOW)
  return res.blob
}

/** The book for the reader's library: as if they had opened its PDF, with every page looked at, a
 * border on every lesson, and its lesson behind each border. */
export function asBook(from: LibraryBook, groupId: string): Book {
  const drawn: Record<number, BookRegion[]> = {}
  const lessons: Record<string, string> = {}
  for (const [slug, parts] of Object.entries(from.borders)) {
    const [page] = parts[0]
    const id = `p${page}-${slug}`
    ;(drawn[page] ??= []).push({
      id,
      page,
      parts: parts.map(([p, ...box]) => ({ page: p, box })),
      boardBox: null,
      kind: 'lesson',
      score: 1,
      origin: 'drawn',
    })
    lessons[id] = freeLessonId(from.slug, slug)
  }
  const looked = { regions: [], lead: null, rules: RULES }
  return {
    id: crypto.randomUUID(),
    // Not the PDF's own: a copy that the reader opens themselves stays a book of its own.
    fingerprint: `library:${from.slug}`,
    shared: from.slug,
    title: from.title,
    pageCount: from.pages,
    groupId,
    createdAt: new Date().toISOString(),
    lastPage: Math.min(...Object.keys(drawn).map(Number)),
    fileSize: from.bytes,
    keepFile: false,
    pages: Object.fromEntries(Array.from({ length: from.pages }, (_, i) => [i + 1, looked])),
    edits: {},
    drawn,
    lessons,
    bookmarks: [],
  }
}

/** The free book in the reader's library, put there the first time they open its PDF. */
export async function openLibraryBook(slug: string): Promise<Book> {
  await signedIn()
  const own = (await listBooks()).find((b) => b.shared === slug)
  if (own) return own
  const from = await loadLibraryBook(slug)
  // The group stays when a book is removed, so a book that comes back has its old one.
  const group = (await listGroups()).find((g) => g.name === from.title)
  const book = asBook(from, (group ?? (await createGroup(from.title))).id)
  await repo().putBook(book)
  return book
}
