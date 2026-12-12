// SPDX-License-Identifier: GPL-3.0-or-later
// Where the library lives. Signed-in users keep everything in their Supabase account
// (lib/cloudRepo.ts). The browser database (IndexedDB) is used by unit tests, by the e2e tests'
// stand-in sign-in, and to move a library saved before accounts existed (lib/localMove.ts).
import { db } from './db'
import type { Book } from './books'
import type { Group, Lesson } from '../types/lesson'

export interface Repo {
  kind: 'local' | 'cloud'
  putLesson(lesson: Lesson): Promise<void>
  putLessons(lessons: Lesson[]): Promise<void>
  getLesson(id: string): Promise<Lesson | undefined>
  /** Newest first. */
  listLessons(): Promise<Lesson[]>
  changeLesson(id: string, fn: (l: Lesson) => void): Promise<void>
  deleteLesson(id: string): Promise<void>

  /** In their order. */
  listGroups(): Promise<Group[]>
  putGroups(groups: Group[]): Promise<void>
  renameGroup(id: string, name: string): Promise<void>
  /** Its lessons stay, ungrouped. */
  deleteGroup(id: string): Promise<void>

  getBook(id: string): Promise<Book | undefined>
  listBooks(): Promise<Book[]>
  bookByFingerprint(fingerprint: string): Promise<Book | undefined>
  putBook(book: Book): Promise<void>
  changeBook(id: string, fn: (b: Book) => void): Promise<void>
  deleteBook(id: string): Promise<void>
  getBookFile(id: string): Promise<Blob | undefined>
  /** Keep the PDF (or, with null, stop keeping it); sets the book's keepFile. */
  setBookFile(id: string, file: Blob | null): Promise<void>

  getSetting<T>(key: string): Promise<T | undefined>
  putSettings(entries: { key: string; value: unknown }[]): Promise<void>
  deleteSetting(key: string): Promise<void>
}

/** The library in this browser's IndexedDB (Dexie). */
export const localRepo: Repo = {
  kind: 'local',
  putLesson: async (l) => {
    await db.lessons.put(l)
  },
  putLessons: async (ls) => {
    await db.lessons.bulkPut(ls)
  },
  getLesson: (id) => db.lessons.get(id),
  listLessons: async () => (await db.lessons.orderBy('createdAt').reverse().toArray()) as Lesson[],
  // modify() with a function: Dexie's typed update() can't handle the recursive Lesson type.
  changeLesson: async (id, fn) => {
    await db.lessons.where('id').equals(id).modify(fn)
  },
  deleteLesson: async (id) => {
    await db.lessons.delete(id)
  },

  listGroups: () => db.groups.orderBy('order').toArray(),
  putGroups: async (gs) => {
    await db.groups.bulkPut(gs)
  },
  renameGroup: async (id, name) => {
    await db.groups.update(id, { name })
  },
  deleteGroup: async (id) => {
    await db.transaction('rw', db.groups, db.lessons, async () => {
      await db.lessons
        .where('groupId')
        .equals(id)
        .modify((l) => {
          l.groupId = null
        })
      await db.groups.delete(id)
    })
  },

  getBook: (id) => db.books.get(id),
  listBooks: () => db.books.toArray(),
  bookByFingerprint: (fp) => db.books.where('fingerprint').equals(fp).first(),
  putBook: async (b) => {
    await db.books.put(b)
  },
  changeBook: async (id, fn) => {
    await db.books.where('id').equals(id).modify(fn)
  },
  deleteBook: async (id) => {
    await db.transaction('rw', db.books, db.bookFiles, async () => {
      await db.bookFiles.delete(id)
      await db.books.delete(id)
    })
  },
  getBookFile: async (id) => {
    const file = (await db.bookFiles.get(id))?.file
    if (!file || file instanceof Blob) return file
    return new Blob([file], { type: 'application/pdf' })
  },
  setBookFile: async (id, file) => {
    // Read the bytes before the transaction: awaiting anything else inside it ends it.
    const bytes = file ? await file.arrayBuffer() : null
    await db.transaction('rw', db.books, db.bookFiles, async () => {
      if (bytes) await db.bookFiles.put({ id, file: bytes })
      else await db.bookFiles.delete(id)
      await db.books
        .where('id')
        .equals(id)
        .modify((b) => {
          b.keepFile = Boolean(file)
        })
    })
  },

  getSetting: async <T>(key: string) => (await db.settings.get(key))?.value as T | undefined,
  putSettings: async (entries) => {
    await db.settings.bulkPut(entries)
  },
  deleteSetting: async (key) => {
    await db.settings.delete(key)
  },
}

// Unit tests use the browser database; the app sets the repo when someone signs in.
let current: Repo | null = import.meta.env.MODE === 'test' ? localRepo : null

/** The signed-in user's library. Throws when nobody is signed in. */
export function repo(): Repo {
  if (!current) throw new Error('Please sign in to open your library.')
  return current
}

export function setRepo(r: Repo | null) {
  current = r
}
