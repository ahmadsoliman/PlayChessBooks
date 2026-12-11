// SPDX-License-Identifier: GPL-3.0-or-later
import { db } from './db'
import { forgetResume } from './resume'
import { keepStorage } from './storage'
import type { Group, Lesson } from '../types/lesson'

export const BACKUP_FORMAT = 'playchessbooks-backup'

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: 1
  exportedAt: string
  groups: Group[]
  lessons: Lesson[]
}

const now = () => new Date().toISOString()
const newId = () => crypto.randomUUID()

export async function saveLesson(lesson: Lesson): Promise<Lesson> {
  await db.lessons.put(lesson)
  void keepStorage()
  return lesson
}

export const getLesson = (id: string) => db.lessons.get(id)

export async function listLessons(): Promise<Lesson[]> {
  return (await db.lessons.orderBy('createdAt').reverse().toArray()) as Lesson[]
}

export const listGroups = () => db.groups.orderBy('order').toArray()

export async function createGroup(name: string): Promise<Group> {
  const last = await db.groups.orderBy('order').last()
  const group: Group = {
    id: newId(),
    name: name.trim(),
    createdAt: now(),
    order: (last?.order ?? -1) + 1,
  }
  await db.groups.add(group)
  return group
}

export const renameGroup = (id: string, name: string) => db.groups.update(id, { name: name.trim() })

/** Deleting a group keeps its lessons; they become ungrouped. */
export async function deleteGroup(id: string): Promise<void> {
  await db.transaction('rw', db.groups, db.lessons, async () => {
    await db.lessons
      .where('groupId')
      .equals(id)
      .modify((l) => {
        l.groupId = null
      })
    await db.groups.delete(id)
  })
}

// modify() with a function: Dexie's typed update() can't handle the recursive Lesson type.
const changeLesson = (id: string, fn: (l: Lesson) => void) =>
  db.lessons.where('id').equals(id).modify(fn)

export const moveLesson = (id: string, groupId: string | null) =>
  changeLesson(id, (l) => {
    l.groupId = groupId
  })

export const renameLesson = (id: string, title: string) =>
  changeLesson(id, (l) => {
    l.title = title.trim()
  })

export async function deleteLesson(id: string): Promise<void> {
  await db.lessons.delete(id)
  await forgetResume(id)
}

export async function exportAll(): Promise<Backup> {
  return {
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt: now(),
    groups: await listGroups(),
    lessons: await listLessons(),
  }
}

/** Adds the backup's groups and lessons; items with the same id are replaced. */
export async function importAll(data: unknown): Promise<{ lessons: number; groups: number }> {
  const b = data as Partial<Backup>
  if (!b || b.format !== BACKUP_FORMAT || !Array.isArray(b.lessons) || !Array.isArray(b.groups)) {
    throw new Error('This file is not a PlayChessBooks backup.')
  }
  const lessons = b.lessons.filter((l) => l && l.schemaVersion === 1 && l.root && l.startFen)
  await db.transaction('rw', db.groups, db.lessons, async () => {
    await db.groups.bulkPut(b.groups!)
    await db.lessons.bulkPut(lessons)
  })
  return { lessons: lessons.length, groups: b.groups.length }
}

/** A lesson with only a start position, for "Open the board in Explore". */
export function boardOnlyLesson(startFen: string, title = 'Board from photo'): Lesson {
  return {
    schemaVersion: 1,
    id: newId(),
    groupId: null,
    title,
    createdAt: now(),
    source: { diagramLabel: null, bookStyle: 'figurine-wb', book: null },
    headers: {},
    startFen,
    intro: [],
    readingNotes: [],
    root: {
      id: 'n0',
      ply: 0,
      san: '',
      uci: '',
      fenAfter: startFen,
      nags: [],
      preComment: [],
      comment: [],
      annotations: [],
      children: [],
      isMainLine: true,
    },
  }
}

/** Whether a lesson matches the search: its title, players, event, group or book. */
export function lessonMatches(lesson: Lesson, groups: Group[], query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const h = lesson.headers
  const hay = [
    lesson.title,
    h.White,
    h.Black,
    h.Event,
    h.Date,
    groups.find((g) => g.id === lesson.groupId)?.name,
    lesson.source.book?.title,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return words.every((w) => hay.includes(w))
}
