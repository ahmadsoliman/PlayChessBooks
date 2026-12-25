// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { Group, Lesson } from '../types/lesson'
import { loadLibraryView, saveHideDone, sortGroups, sortLessons } from './librarySort'

const g = (name: string, createdAt: string, order = 0): Group => ({
  id: name,
  name,
  createdAt,
  order,
})
const l = (title: string, createdAt: string) => ({ id: title, title, createdAt }) as Lesson

describe('library sorting', () => {
  const groups = [
    g('Endgames', '2026-01-02'),
    g('attack', '2026-01-03'),
    g('Book 10', '2026-01-01'),
  ]
  it('sorts groups by date and by name', () => {
    expect(sortGroups(groups, 'newest').map((x) => x.name)).toEqual([
      'attack',
      'Endgames',
      'Book 10',
    ])
    expect(sortGroups(groups, 'oldest').map((x) => x.name)).toEqual([
      'Book 10',
      'Endgames',
      'attack',
    ])
    expect(sortGroups(groups, 'az').map((x) => x.name)).toEqual(['attack', 'Book 10', 'Endgames'])
    expect(sortGroups(groups, 'za').map((x) => x.name)).toEqual(['Endgames', 'Book 10', 'attack'])
  })

  it('sorts names with numbers naturally, and ties by date', () => {
    const lessons = [
      l('Page 10', '2026-01-01'),
      l('Page 9', '2026-01-02'),
      l('page 9', '2026-01-03'),
    ]
    expect(sortLessons(lessons, 'az').map((x) => x.createdAt)).toEqual([
      '2026-01-03',
      '2026-01-02',
      '2026-01-01',
    ])
  })

  it('does not change the list it is given', () => {
    const copy = [...groups]
    sortGroups(groups, 'az')
    expect(groups).toEqual(copy)
  })
})

describe('hiding done lessons', () => {
  it('is off until turned on, and is remembered', async () => {
    expect((await loadLibraryView()).hideDone).toBe(false)
    await saveHideDone(true)
    expect((await loadLibraryView()).hideDone).toBe(true)
    await saveHideDone(false)
    expect((await loadLibraryView()).hideDone).toBe(false)
  })
})
