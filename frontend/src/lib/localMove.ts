// SPDX-License-Identifier: GPL-3.0-or-later
// Libraries saved in this browser before accounts existed: offer to move them into the
// signed-in account, then clear them from the browser.
import Dexie from 'dexie'
import { db } from './db'
import { MAX_BOOK_FILE } from './cloudRepo'
import { localRepo } from './localRepo'
import type { Repo } from './repo'

const DB_NAME = 'playchessbooks'

export interface LocalLibrary {
  lessons: number
  books: number
}

/** What this browser still holds, or null when there is nothing to move. */
export async function localLibrary(): Promise<LocalLibrary | null> {
  if (!(await Dexie.exists(DB_NAME).catch(() => false))) return null
  const [lessons, books, groups] = await Promise.all([
    db.lessons.count(),
    db.books.count(),
    db.groups.count(),
  ])
  return lessons + books + groups > 0 ? { lessons, books } : null
}

export interface MoveResult {
  lessons: number
  books: number
  /** Kept PDFs too large for the account; their books moved without them. */
  pdfsLeftOut: number
}

/** Copies everything to `target`, then empties the browser's library. */
export async function moveLocalLibrary(target: Repo): Promise<MoveResult> {
  if (target.kind !== 'cloud') throw new Error('Sign in to move your lessons.')
  const [groups, lessons, books, settings] = await Promise.all([
    localRepo.listGroups(),
    localRepo.listLessons(),
    localRepo.listBooks(),
    db.settings.toArray(),
  ])
  await target.putGroups(groups)
  await target.putLessons(lessons)
  let pdfsLeftOut = 0
  for (const book of books) {
    const file = book.keepFile ? await localRepo.getBookFile(book.id) : undefined
    const keep = Boolean(file && file.size <= MAX_BOOK_FILE)
    if (file && !keep) pdfsLeftOut++
    await target.putBook({ ...book, keepFile: false })
    if (keep) await target.setBookFile(book.id, file!)
  }
  if (settings.length) await target.putSettings(settings)
  await db.transaction('rw', [db.lessons, db.groups, db.settings, db.books, db.bookFiles], () =>
    Promise.all([
      db.lessons.clear(),
      db.groups.clear(),
      db.settings.clear(),
      db.books.clear(),
      db.bookFiles.clear(),
    ]),
  )
  return { lessons: lessons.length, books: books.length, pdfsLeftOut }
}
