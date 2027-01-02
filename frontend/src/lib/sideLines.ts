// SPDX-License-Identifier: GPL-3.0-or-later
// "Hide side lines": the lesson shows the game's own moves and the comments on them, and leaves
// the author's side lines out of the text, the choices under it and the arrow keys. Off by
// default; the choice is kept in this browser. Nothing is removed from the lesson: Copy PGN,
// share links and the move review still have every line.
import type { MoveNode } from '../types/lesson'
import { isUserNode } from './exploreTree'
import { pathTo, type TreeIndex } from './tree'

const KEY = 'pcb-hide-side-lines'

export function sideLinesHidden(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false // private mode: the choice lasts for this page only (lessonStore)
  }
}

export function saveSideLinesHidden(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Not kept: see sideLinesHidden.
  }
}

const hasYourMoves = (n: MoveNode): boolean => isUserNode(n) || n.children.some(hasYourMoves)

export interface SideLineView {
  tree: TreeIndex | null
  hideSideLines: boolean
  /** The move the board is on. */
  currentId: string
}

/**
 * Whether the side line that starts at `start` is shown. With side lines hidden two kinds still
 * are: the one the board is in (a move played on the board can open it), and one with your own
 * moves in it, so nothing you played disappears.
 */
export function sideLineShown(s: SideLineView, start: MoveNode): boolean {
  if (!s.hideSideLines || hasYourMoves(start)) return true
  return !!s.tree?.byId.has(s.currentId) && pathTo(s.tree, s.currentId).includes(start)
}

/** The moves that go on from `n`: its main move, then the side lines that are shown. */
export function shownChildren(s: SideLineView, n: MoveNode): MoveNode[] {
  return n.children.filter((c, i) => i === 0 || sideLineShown(s, c))
}

/** Whether "Hide side lines" keeps any line of the lesson out of the text right now. */
export function anyLineHidden(s: SideLineView): boolean {
  if (!s.hideSideLines || !s.tree) return false
  return [...s.tree.byId.values()].some((n) => shownChildren(s, n).length < n.children.length)
}
