// SPDX-License-Identifier: GPL-3.0-or-later
// A lesson's photos in reading order (docs/split-lessons.md): the one with the diagram
// first, then where its text goes on. The import page and the review page both let the
// reader add, remove and reorder them.

/** The most parts of a lesson: a border's boxes in a PDF, or photos. The server takes the first
 * and up to 19 more (backend MAX_CONTINUATIONS). */
export const MAX_PARTS = 20

/** `list` with the item at `i` moved by `delta` places (kept inside the list). */
export function moveItem<T>(list: readonly T[], i: number, delta: number): T[] {
  const j = Math.min(list.length - 1, Math.max(0, i + delta))
  if (i < 0 || i >= list.length || i === j) return [...list]
  const out = [...list]
  const [item] = out.splice(i, 1)
  out.splice(j, 0, item)
  return out
}

/** `list` without the item at `i`. */
export const removeItem = <T>(list: readonly T[], i: number): T[] => list.filter((_, k) => k !== i)

/** Which part is selected after the one at `i` moved by `delta` (it stays selected). */
export function selectedAfterMove(selected: number, i: number, delta: number, length: number) {
  const j = Math.min(length - 1, Math.max(0, i + delta))
  if (selected === i) return j
  if (i < selected && j >= selected) return selected - 1
  if (i > selected && j <= selected) return selected + 1
  return selected
}

/** Which part is selected after the one at `i` was removed. */
export function selectedAfterRemove(selected: number, i: number, length: number) {
  if (length <= 1) return 0
  if (i < selected) return selected - 1
  return Math.min(selected, length - 2)
}
