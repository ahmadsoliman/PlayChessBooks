// SPDX-License-Identifier: GPL-3.0-or-later
// Books whose rights have run out, so anyone may read them here: their contents pages. The
// files are made from backend/books by backend/scripts/build_free_books.py; don't edit them.
// Which books may be here, and why: docs/content-pages.md.
import { freeLessonId, freeLessonPlace } from '../lib/freeLessons'
import chessFundamentals from './freeBooks/chess-fundamentals.json'

export interface FreeLesson {
  slug: string
  label: string
  title: string
  /** Moves of the main line; 0 for a position with text and no moves. */
  moves: number
}

export interface FreeSection {
  title: string
  /** The author's text, for a section that has no lesson to hold it. */
  text?: string[]
  /** Boards that can't be opened as lessons, with their text. */
  boards?: { label: string; fen: string; text: string[] }[]
  lessons: FreeLesson[]
}

export interface FreeBook {
  /** The same slug as the book's guide in books.ts, when it has one. */
  slug: string
  title: string
  author: string
  year: number
  summary: string
  credit: string
  source_name: string
  source_url: string
  left_out: string[]
  chapters: { label: string; title: string; text?: string[]; sections: FreeSection[] }[]
}

export const FREE_BOOKS: FreeBook[] = [chessFundamentals]

export const freeBookBySlug = (slug: string) => FREE_BOOKS.find((b) => b.slug === slug) ?? null

export const freeBookLessons = (book: FreeBook): FreeLesson[] =>
  book.chapters.flatMap((c) => c.sections.flatMap((s) => s.lessons))

/** The lesson after this one in its book; null at the book's end. */
export function nextFreeLesson(id: string): (FreeLesson & { book: string; id: string }) | null {
  const { book: slug, lesson } = freeLessonPlace(id)
  const book = freeBookBySlug(slug)
  if (!book) return null
  const all = freeBookLessons(book)
  const at = all.findIndex((l) => l.slug === lesson)
  const next = at < 0 ? undefined : all[at + 1]
  return next ? { ...next, book: slug, id: freeLessonId(slug, next.slug) } : null
}
