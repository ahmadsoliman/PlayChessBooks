// SPDX-License-Identifier: GPL-3.0-or-later
// Pure helpers for navigating a lesson's move tree. No React, fully unit-tested.
import type { Lesson, MoveNode } from '../types/lesson'
import { isUserNode } from './exploreTree'
import { introLines } from './intro'

export interface TreeIndex {
  root: MoveNode
  byId: Map<string, MoveNode>
  parent: Map<string, MoveNode | null>
  /** root, then the book's main line (children[0] chain from the root). */
  mainLine: MoveNode[]
  mainIndex: Map<string, number>
}

export function indexTree(lesson: Pick<Lesson, 'root'>): TreeIndex {
  const byId = new Map<string, MoveNode>()
  const parent = new Map<string, MoveNode | null>()
  const visit = (n: MoveNode, p: MoveNode | null) => {
    byId.set(n.id, n)
    parent.set(n.id, p)
    n.children.forEach((c) => visit(c, n))
  }
  visit(lesson.root, null)
  const mainLine: MoveNode[] = []
  // Your moves in Explore can continue the main line's last move; they never join it.
  for (let n: MoveNode | undefined = lesson.root; n && !isUserNode(n); n = n.children[0])
    mainLine.push(n)
  const mainIndex = new Map(mainLine.map((n, i) => [n.id, i]))
  return { root: lesson.root, byId, parent, mainLine, mainIndex }
}

export function node(t: TreeIndex, id: string): MoveNode {
  const n = t.byId.get(id)
  if (!n) throw new Error(`Unknown node ${id}`)
  return n
}

export function parentOf(t: TreeIndex, id: string): MoveNode | null {
  return t.parent.get(id) ?? null
}

/** Nodes from the root (excluded) to `id` (included). */
export function pathTo(t: TreeIndex, id: string): MoveNode[] {
  const path: MoveNode[] = []
  for (let n: MoveNode | null = node(t, id); n && n !== t.root; n = parentOf(t, n.id)) path.push(n)
  return path.reverse()
}

/** True when the node is an alternative (not children[0]) of its parent. */
export function isVariationStart(t: TreeIndex, id: string): boolean {
  const p = parentOf(t, id)
  return !!p && p.children[0]?.id !== id
}

/** Starts of every variation the node is inside, outermost first. */
export function variationStarts(t: TreeIndex, id: string): MoveNode[] {
  return pathTo(t, id).filter((n) => isVariationStart(t, n.id))
}

/** Variation nesting depth: 0 on the main line. */
export function depthOf(t: TreeIndex, id: string): number {
  return variationStarts(t, id).length
}

/**
 * "Back to split": the position where the innermost variation containing the node started
 * (the parent of that variation's first move). Null on the main line.
 */
export function lastSplit(t: TreeIndex, id: string): MoveNode | null {
  const starts = variationStarts(t, id)
  const inner = starts[starts.length - 1]
  return inner ? parentOf(t, inner.id) : null
}

/** The split point of the outermost variation: where it leaves the main line. */
export function mainLineSplit(t: TreeIndex, id: string): MoveNode | null {
  const outer = variationStarts(t, id)[0]
  return outer ? parentOf(t, outer.id) : null
}

/** The next sibling alternative of the innermost variation, if any. */
export function nextAlternative(t: TreeIndex, id: string): MoveNode | null {
  const starts = variationStarts(t, id)
  const inner = starts[starts.length - 1]
  if (!inner) return null
  const siblings = parentOf(t, inner.id)!.children
  return siblings[siblings.indexOf(inner) + 1] ?? null
}

/** Last node of the line that continues from `id` through children[0]. */
export function endOfLine(t: TreeIndex, id: string): MoveNode {
  let n = node(t, id)
  while (n.children[0]) n = n.children[0]
  return n
}

/**
 * The main-line move whose book block contains the node. For a main-line node that is the
 * node itself; for a variation it is the main-line move the variation is an alternative to.
 * Returns its index in `mainLine` (0 for the root).
 */
export function anchorIndex(t: TreeIndex, id: string): number {
  // Your moves count as the book move they were played from.
  let n = node(t, id)
  while (isUserNode(n)) n = parentOf(t, n.id)!
  id = n.id
  const own = t.mainIndex.get(id)
  if (own !== undefined) return own
  const outer = variationStarts(t, id)[0]
  const split = parentOf(t, outer.id)!
  // A side line of the introduction comes before the first move, so it doesn't reveal it.
  if (outer.beforeMain) return t.mainIndex.get(split.id)!
  return t.mainIndex.get(split.children[0].id)!
}

/** Every node in book order: the introduction's side lines, then a move, then the alternatives to it, then the next move. */
export function bookOrder(t: TreeIndex): MoveNode[] {
  const out: MoveNode[] = []
  const visitLine = (start: MoveNode) => {
    for (let n: MoveNode | undefined = start; n; n = n.children[0]) {
      out.push(n)
      const p: MoveNode = parentOf(t, n.id)!
      if (p.children[0] === n)
        p.children
          .slice(1)
          .filter((alt) => !alt.beforeMain)
          .forEach(visitLine)
    }
  }
  introLines(t.root).forEach(visitLine)
  if (t.root.children[0]) visitLine(t.root.children[0])
  return out
}

/** Nodes with a "key" annotation (!!, !, ?, ??) in book order. */
export function keyMoments(t: TreeIndex): MoveNode[] {
  return bookOrder(t).filter((n) => n.nags.some((g) => g >= 1 && g <= 4))
}
