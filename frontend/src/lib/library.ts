// SPDX-License-Identifier: GPL-3.0-or-later
import { forgetProgress } from './progress'
import { forgetResume } from './resume'
import { repo } from './repo'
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
  await repo().putLesson(lesson)
  if (repo().kind === 'local') void keepStorage()
  return lesson
}

/** Async, so that being signed out (repo() throws) is a rejection the caller's catch sees. */
export const getLesson = async (id: string) => repo().getLesson(id)

export const listLessons = () => repo().listLessons()

export const listGroups = () => repo().listGroups()

export async function createGroup(name: string): Promise<Group> {
  const groups = await listGroups()
  const group: Group = {
    id: newId(),
    name: name.trim(),
    createdAt: now(),
    order: (groups.at(-1)?.order ?? -1) + 1,
  }
  await repo().putGroups([group])
  return group
}

export const renameGroup = (id: string, name: string) => repo().renameGroup(id, name.trim())

/** Deleting a group keeps its lessons; they become ungrouped. */
export const deleteGroup = (id: string) => repo().deleteGroup(id)

const changeLesson = (id: string, fn: (l: Lesson) => void) => repo().changeLesson(id, fn)

export const moveLesson = (id: string, groupId: string | null) =>
  changeLesson(id, (l) => {
    l.groupId = groupId
  })

export const renameLesson = (id: string, title: string) =>
  changeLesson(id, (l) => {
    l.title = title.trim()
  })

export async function deleteLesson(id: string): Promise<void> {
  await repo().deleteLesson(id)
  await forgetResume(id)
  await forgetProgress(id).catch(() => undefined)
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
  await repo().putGroups(b.groups)
  await repo().putLessons(lessons)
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
