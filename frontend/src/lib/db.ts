// SPDX-License-Identifier: GPL-3.0-or-later
// Browser storage for the library (PRD §14): IndexedDB through Dexie. Nothing leaves
// the device; clearing the browser's site data deletes the lessons.
import Dexie, { type EntityTable } from 'dexie'
import type { Group, Lesson } from '../types/lesson'

export interface Setting {
  key: string
  value: unknown
}

export class LibraryDb extends Dexie {
  lessons!: EntityTable<Lesson, 'id'>
  groups!: EntityTable<Group, 'id'>
  settings!: EntityTable<Setting, 'key'>

  constructor(name = 'playchessbooks') {
    super(name)
    // Version 1 stores lessons with schemaVersion 1. When the lesson schema changes, add
    // version(n).stores(...).upgrade(tx => ...) that migrates the stored lessons.
    this.version(1).stores({
      lessons: 'id, groupId, createdAt, title',
      groups: 'id, order',
      settings: 'key',
    })
  }
}

export let db = new LibraryDb()

/** Tests use a fresh database each time. */
export function useDatabase(name: string): LibraryDb {
  db = new LibraryDb(name)
  return db
}
