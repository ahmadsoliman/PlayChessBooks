// SPDX-License-Identifier: GPL-3.0-or-later
// Sorting and collapsing in the library (PRD §25.2). The choices are kept in the settings.
import type { Group, Lesson } from '../types/lesson'
import { repo } from './repo'

export type SortKey = 'newest' | 'oldest' | 'az' | 'za'

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'az', label: 'Name A–Z' },
  { key: 'za', label: 'Name Z–A' },
]

const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** Sort anything with a name and a creation time; ties go to the newer one. */
function sortBy<T>(items: T[], key: SortKey, name: (t: T) => string, created: (t: T) => string) {
  const newer = (a: T, b: T) => created(b).localeCompare(created(a))
  const cmp: Record<SortKey, (a: T, b: T) => number> = {
    newest: newer,
    oldest: (a, b) => -newer(a, b),
    az: (a, b) => byName(name(a), name(b)) || newer(a, b),
    za: (a, b) => byName(name(b), name(a)) || newer(a, b),
  }
  return [...items].sort(cmp[key])
}

export const sortGroups = (groups: Group[], key: SortKey) =>
  sortBy(
    groups,
    key,
    (g) => g.name,
    // Groups made before createdAt was kept fall back to their order.
    (g) => g.createdAt || String(g.order).padStart(8, '0'),
  )

export const sortLessons = (lessons: Lesson[], key: SortKey) =>
  sortBy(
    lessons,
    key,
    (l) => l.title,
    (l) => l.createdAt,
  )

const SORT_KEY = 'library:sort'
const COLLAPSED_KEY = 'library:collapsed'
/** Stands for "Not in a group" in the collapsed list. */
export const UNGROUPED = 'ungrouped'

export async function loadLibraryView(): Promise<{ sort: SortKey; collapsed: string[] }> {
  const [sort, collapsed] = await Promise.all([
    repo().getSetting<string>(SORT_KEY),
    repo().getSetting<unknown>(COLLAPSED_KEY),
  ])
  return {
    sort: SORTS.some((s) => s.key === sort) ? (sort as SortKey) : 'newest',
    collapsed: Array.isArray(collapsed) ? collapsed.filter((c) => typeof c === 'string') : [],
  }
}

export const saveSort = (sort: SortKey) => repo().putSettings([{ key: SORT_KEY, value: sort }])
export const saveCollapsed = (ids: string[]) =>
  repo().putSettings([{ key: COLLAPSED_KEY, value: ids }])
