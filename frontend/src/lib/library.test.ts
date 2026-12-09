// SPDX-License-Identifier: GPL-3.0-or-later
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import type { Lesson } from '../types/lesson'
import { useDatabase } from './db'
import {
  createGroup,
  deleteGroup,
  exportAll,
  getLesson,
  importAll,
  listGroups,
  listLessons,
  moveLesson,
  renameLesson,
  saveLesson,
} from './library'

const lesson = (id: string, createdAt: string): Lesson => ({
  ...(fixture as Lesson),
  id,
  createdAt,
})

let n = 0
beforeEach(() => {
  useDatabase(`test-${n++}`)
})

describe('library', () => {
  it('saves, lists newest first, renames and groups lessons', async () => {
    await saveLesson(lesson('a', '2026-01-01T00:00:00Z'))
    await saveLesson(lesson('b', '2026-02-01T00:00:00Z'))
    expect((await listLessons()).map((l) => l.id)).toEqual(['b', 'a'])
    const g = await createGroup(' Endgames ')
    expect(g.name).toBe('Endgames')
    await moveLesson('a', g.id)
    await renameLesson('a', 'Bishop vs pawns')
    const a = await getLesson('a')
    expect(a?.groupId).toBe(g.id)
    expect(a?.title).toBe('Bishop vs pawns')
  })

  it('deleting a group keeps its lessons', async () => {
    const g = await createGroup('Openings')
    await saveLesson({ ...lesson('a', '2026-01-01T00:00:00Z'), groupId: g.id })
    await deleteGroup(g.id)
    expect(await listGroups()).toEqual([])
    expect((await getLesson('a'))?.groupId).toBeNull()
  })

  it('exports and imports a backup', async () => {
    await createGroup('One')
    await saveLesson(lesson('a', '2026-01-01T00:00:00Z'))
    const backup = JSON.parse(JSON.stringify(await exportAll()))
    useDatabase(`test-${n++}`)
    expect(await importAll(backup)).toEqual({ lessons: 1, groups: 1 })
    expect((await listLessons()).length).toBe(1)
    await expect(importAll({ hello: 1 })).rejects.toThrow('not a PlayChessBooks backup')
  })
})
