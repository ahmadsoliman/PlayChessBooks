// SPDX-License-Identifier: GPL-3.0-or-later
// The library in this browser's IndexedDB: unit tests, the e2e tests' stand-in sign-in, the
// offline copy of the cloud library, and moving a library saved before accounts existed.
import { db, LibraryDb } from './db'
import type { Lesson } from '../types/lesson'
import type { Repo } from './repo'

/** A library in an IndexedDB database (Dexie). `get` is called on each use, since tests swap
 * the database (useDatabase). */
export function dexieRepo(get: () => LibraryDb): Repo {
  return {
    kind: 'local',
    putLesson: async (l) => {
      await get().lessons.put(l)
    },
    putLessons: async (ls) => {
      await get().lessons.bulkPut(ls)
    },
    getLesson: (id) => get().lessons.get(id),
    listLessons: async () =>
      (await get().lessons.orderBy('createdAt').reverse().toArray()) as Lesson[],
    // modify() with a function: Dexie's typed update() can't handle the recursive Lesson type.
    changeLesson: async (id, fn) => {
      await get().lessons.where('id').equals(id).modify(fn)
    },
    deleteLesson: async (id) => {
      await get().lessons.delete(id)
    },

    listGroups: () => get().groups.orderBy('order').toArray(),
    putGroups: async (gs) => {
      await get().groups.bulkPut(gs)
    },
    renameGroup: async (id, name) => {
      await get().groups.update(id, { name })
    },
    deleteGroup: async (id) => {
      await get().transaction('rw', get().groups, get().lessons, async () => {
        await get()
          .lessons.where('groupId')
          .equals(id)
          .modify((l) => {
            l.groupId = null
          })
        await get().groups.delete(id)
      })
    },

    getBook: (id) => get().books.get(id),
    listBooks: () => get().books.toArray(),
    bookByFingerprint: (fp) => get().books.where('fingerprint').equals(fp).first(),
    putBook: async (b) => {
      await get().books.put(b)
    },
    changeBook: async (id, fn) => {
      await get().books.where('id').equals(id).modify(fn)
    },
    deleteBook: async (id) => {
      await get().transaction('rw', get().books, get().bookFiles, async () => {
        await get().bookFiles.delete(id)
        await get().books.delete(id)
      })
    },
    getBookFile: async (id) => {
      const file = (await get().bookFiles.get(id))?.file
      if (!file || file instanceof Blob) return file
      return new Blob([file], { type: 'application/pdf' })
    },
    setBookFile: async (id, file) => {
      // Read the bytes before the transaction: awaiting anything else inside it ends it.
      const bytes = file ? await file.arrayBuffer() : null
      await get().transaction('rw', get().books, get().bookFiles, async () => {
        if (bytes) await get().bookFiles.put({ id, file: bytes })
        else await get().bookFiles.delete(id)
        await get()
          .books.where('id')
          .equals(id)
          .modify((b) => {
            b.keepFile = Boolean(file)
          })
      })
    },

    getSetting: async <T>(key: string) => (await get().settings.get(key))?.value as T | undefined,
    putSettings: async (entries) => {
      await get().settings.bulkPut(entries)
    },
    deleteSetting: async (key) => {
      await get().settings.delete(key)
    },
  }
}

/** The library in this browser's main database. */
export const localRepo: Repo = dexieRepo(() => db)
