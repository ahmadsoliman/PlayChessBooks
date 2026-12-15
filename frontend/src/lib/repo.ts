// SPDX-License-Identifier: GPL-3.0-or-later
// Where the library lives. Signed-in users keep everything in their Supabase account
// (lib/cloudRepo.ts). The browser database (IndexedDB) is used by unit tests, by the e2e tests'
// stand-in sign-in, and to move a library saved before accounts existed (lib/localMove.ts).
import type { Book } from './books'
import type { Group, Lesson } from '../types/lesson'

/** How far a transfer got: a share from 0 to 1. */
export type Progress = (share: number) => void

/** A book's PDF stored on this device, never uploaded. */
export interface DeviceFiles {
  get(id: string): Promise<Blob | undefined>
  put(id: string, file: Blob): Promise<void>
}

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
  /** onProgress gets the share downloaded so far (0 to 1), where that can be known. */
  getBookFile(id: string, onProgress?: Progress): Promise<Blob | undefined>
  /** Keep the PDF (or, with null, stop keeping it); sets the book's keepFile. onProgress gets
   * the share uploaded so far (0 to 1), where that can be known. */
  setBookFile(id: string, file: Blob | null, onProgress?: Progress): Promise<void>
  /** PDFs kept on this device only, so a book opens without downloading it or choosing it
   * again. Only the cloud library has them (with its offline copy, lib/offlineRepo.ts). */
  deviceFiles?: DeviceFiles

  getSetting<T>(key: string): Promise<T | undefined>
  putSettings(entries: { key: string; value: unknown }[]): Promise<void>
  deleteSetting(key: string): Promise<void>
}

// The app sets the repo when someone signs in (unit tests set the browser database, see
// src/test-setup.ts). The browser database lives in lib/localRepo.ts so the landing page doesn't
// load Dexie.
let current: Repo | null = null

/** The signed-in user's library. Throws when nobody is signed in. */
export function repo(): Repo {
  if (!current) throw new Error('Please sign in to open your library.')
  return current
}

export function setRepo(r: Repo | null) {
  current = r
}
