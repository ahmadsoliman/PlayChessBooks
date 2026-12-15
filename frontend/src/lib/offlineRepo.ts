// SPDX-License-Identifier: GPL-3.0-or-later
// The cloud library, readable offline. Every read goes to Supabase first and keeps a copy of
// what it got in this browser (an IndexedDB database per account). When the network is down,
// reads answer from that copy. Writes still need the network: offline they fail with
// OFFLINE_WRITE, and nothing is queued.
//
// Book PDFs are the exception to "cloud first": they are large and never change for a book (the
// same fingerprint means the same file), so a PDF on this device is used as it is, and a kept PDF
// is downloaded from the account only when this device has no copy. This keeps Storage
// downloads (Supabase egress) to one per book per device.
import type { Book } from './books'
import { LibraryDb } from './db'
import { dexieRepo } from './localRepo'
import type { DeviceFiles, Repo } from './repo'

export const OFFLINE_WRITE =
  'You’re offline. Your library can still be read here, but changes need a connection.'

/** The browser database that holds an account's offline copy. */
export const cacheName = (userId: string) => `pcb-offline-${userId}`

/** True for a failure to reach the server (not for an answer from it). */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const msg = e instanceof Error ? e.message : String(e)
  return (
    e instanceof TypeError ||
    /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(msg)
  )
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** Keeping the copy is best effort: a full disk or a closed database must not fail a read. */
function keep(p: Promise<unknown>): void {
  p.catch(() => {})
}

export function offlineRepo(cloud: Repo, cache: Repo, files?: DeviceFiles): Repo {
  /** This device's copy of a book's PDF, if it is whole (its size is the book's). */
  async function deviceCopy(id: string): Promise<Blob | undefined> {
    if (!files) return undefined
    try {
      const f = await files.get(id)
      if (!f) return undefined
      const b = await cache.getBook(id)
      return !b?.fileSize || f.size === b.fileSize ? f : undefined
    } catch {
      return undefined
    }
  }

  /** Read from the cloud and copy the answer; offline, answer from the copy. */
  async function read<T>(
    fromCloud: () => Promise<T>,
    fromCache: () => Promise<T>,
    copy: (v: T) => Promise<unknown>,
  ): Promise<T> {
    if (offline()) return fromCache()
    try {
      const v = await fromCloud()
      keep(copy(v))
      return v
    } catch (e) {
      if (isNetworkError(e)) return fromCache()
      throw e
    }
  }

  /** Write to the cloud, then to the copy. */
  async function write(
    toCloud: () => Promise<void>,
    toCache: () => Promise<unknown>,
  ): Promise<void> {
    if (offline()) throw new Error(OFFLINE_WRITE)
    try {
      await toCloud()
    } catch (e) {
      if (isNetworkError(e)) throw new Error(OFFLINE_WRITE)
      throw e
    }
    keep(toCache())
  }

  /** Replace the copy's lessons with the full list (lessons deleted elsewhere go too). */
  async function replaceLessons(list: Awaited<ReturnType<Repo['listLessons']>>) {
    const old = await cache.listLessons()
    const ids = new Set(list.map((l) => l.id))
    for (const l of old) if (!ids.has(l.id)) await cache.deleteLesson(l.id)
    await cache.putLessons(list)
  }

  async function replaceGroups(list: Awaited<ReturnType<Repo['listGroups']>>) {
    const ids = new Set(list.map((g) => g.id))
    for (const g of await cache.listGroups()) if (!ids.has(g.id)) await cache.deleteGroup(g.id)
    await cache.putGroups(list)
  }

  async function replaceBooks(list: Book[]) {
    const ids = new Set(list.map((b) => b.id))
    for (const b of await cache.listBooks()) if (!ids.has(b.id)) await cache.deleteBook(b.id)
    for (const b of list) await cache.putBook(b)
  }

  return {
    kind: 'cloud',
    putLesson: (l) =>
      write(
        () => cloud.putLesson(l),
        () => cache.putLesson(l),
      ),
    putLessons: (ls) =>
      write(
        () => cloud.putLessons(ls),
        () => cache.putLessons(ls),
      ),
    getLesson: (id) =>
      read(
        () => cloud.getLesson(id),
        () => cache.getLesson(id),
        (l) => (l ? cache.putLesson(l) : cache.deleteLesson(id)),
      ),
    listLessons: () =>
      read(
        () => cloud.listLessons(),
        () => cache.listLessons(),
        replaceLessons,
      ),
    changeLesson: (id, fn) =>
      write(
        () => cloud.changeLesson(id, fn),
        () => cache.changeLesson(id, fn),
      ),
    deleteLesson: (id) =>
      write(
        () => cloud.deleteLesson(id),
        () => cache.deleteLesson(id),
      ),

    listGroups: () =>
      read(
        () => cloud.listGroups(),
        () => cache.listGroups(),
        replaceGroups,
      ),
    putGroups: (gs) =>
      write(
        () => cloud.putGroups(gs),
        () => cache.putGroups(gs),
      ),
    renameGroup: (id, name) =>
      write(
        () => cloud.renameGroup(id, name),
        () => cache.renameGroup(id, name),
      ),
    deleteGroup: (id) =>
      write(
        () => cloud.deleteGroup(id),
        () => cache.deleteGroup(id),
      ),

    getBook: (id) =>
      read(
        () => cloud.getBook(id),
        () => cache.getBook(id),
        (b) => (b ? cache.putBook(b) : cache.deleteBook(id)),
      ),
    listBooks: () =>
      read(
        () => cloud.listBooks(),
        () => cache.listBooks(),
        replaceBooks,
      ),
    bookByFingerprint: (fp) =>
      read(
        () => cloud.bookByFingerprint(fp),
        () => cache.bookByFingerprint(fp),
        (b) => (b ? cache.putBook(b) : Promise.resolve()),
      ),
    putBook: (b) =>
      write(
        () => cloud.putBook(b),
        () => cache.putBook(b),
      ),
    changeBook: (id, fn) =>
      write(
        () => cloud.changeBook(id, fn),
        () => cache.changeBook(id, fn),
      ),
    deleteBook: (id) =>
      write(
        () => cloud.deleteBook(id),
        () => cache.deleteBook(id),
      ),
    // A kept PDF is downloaded once per device: after that it opens from this device's copy.
    getBookFile: async (id, onProgress) => {
      const here = await deviceCopy(id)
      if (here) return here
      return read(
        async () => {
          const f = await cloud.getBookFile(id, onProgress)
          // Storage answers a failed download with an error, not a throw: offline, use the copy.
          return f ?? (offline() ? cache.getBookFile(id) : undefined)
        },
        () => cache.getBookFile(id),
        async (f) => {
          if (!f) return
          if (files) await files.put(id, f)
          else if (await cache.getBook(id)) await cache.setBookFile(id, f)
        },
      )
    },
    setBookFile: (id, file, onProgress) =>
      write(
        () => cloud.setBookFile(id, file, onProgress),
        async () => {
          if (!files) {
            if (await cache.getBook(id)) await cache.setBookFile(id, file)
            return
          }
          // The device keeps its copy when the account stops keeping the PDF: it costs no
          // download, and the book still opens here without choosing the file again.
          if (file) await files.put(id, file)
          await cache.changeBook(id, (b) => {
            b.keepFile = Boolean(file)
          })
        },
      ),
    deviceFiles: files,

    getSetting: <T>(key: string) =>
      read<T | undefined>(
        () => cloud.getSetting<T>(key),
        () => cache.getSetting<T>(key),
        (v) =>
          v === undefined ? cache.deleteSetting(key) : cache.putSettings([{ key, value: v }]),
      ),
    putSettings: (es) =>
      write(
        () => cloud.putSettings(es),
        () => cache.putSettings(es),
      ),
    deleteSetting: (key) =>
      write(
        () => cloud.deleteSetting(key),
        () => cache.deleteSetting(key),
      ),
  }
}

const open = new Map<string, LibraryDb>()
const cacheDb = (userId: string) => {
  let db = open.get(userId)
  if (!db) open.set(userId, (db = new LibraryDb(cacheName(userId))))
  return db
}

/** The cloud library with its offline copy for this account. */
export function withOfflineCopy(cloud: Repo, userId: string): Repo {
  const db = cacheDb(userId)
  return offlineRepo(
    cloud,
    dexieRepo(() => db),
    deviceFiles(db),
  )
}

/** PDFs on this device, in the account's offline copy (removed with it on sign-out). Stored as
 * bytes: WebKit can't always store a Blob. */
export function deviceFiles(db: LibraryDb): DeviceFiles {
  return {
    async get(id) {
      const file = (await db.bookFiles.get(id))?.file
      if (!file || file instanceof Blob) return file
      return new Blob([file], { type: 'application/pdf' })
    },
    async put(id, file) {
      await db.bookFiles.put({ id, file: await file.arrayBuffer() })
    },
  }
}

/** Remove an account's offline copy (on sign-out and account deletion), so the next person
 * on a shared device can't read it. */
export async function deleteOfflineCopy(userId: string): Promise<void> {
  const db = cacheDb(userId)
  open.delete(userId)
  await db.delete().catch(() => {})
}
