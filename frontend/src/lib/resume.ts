// SPDX-License-Identifier: GPL-3.0-or-later
// Where each lesson was left (move and mode), so opening it again continues from there, and
// which lesson was open last, for "Continue where you left off" in the library.
import { db } from './db'

export interface Resume {
  nodeId: string
  mode: string
  at: string
}

const key = (lessonId: string) => `resume:${lessonId}`
const LAST = 'resume:last'

export async function saveResume(lessonId: string, nodeId: string, mode: string): Promise<void> {
  const at = new Date().toISOString()
  await db.settings.bulkPut([
    { key: key(lessonId), value: { nodeId, mode, at } satisfies Resume },
    { key: LAST, value: lessonId },
  ])
}

export async function getResume(lessonId: string): Promise<Resume | null> {
  return ((await db.settings.get(key(lessonId)))?.value as Resume | undefined) ?? null
}

/** The lesson opened last, if it is still in the library. */
export async function lastLessonId(): Promise<string | null> {
  return ((await db.settings.get(LAST))?.value as string | undefined) ?? null
}

export async function forgetResume(lessonId: string): Promise<void> {
  await db.settings.delete(key(lessonId))
}
