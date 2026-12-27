// SPDX-License-Identifier: GPL-3.0-or-later
import type { MoveNode } from '../types/lesson'

/** A run of main-line moves printed on one bold line, then its commentary. */
export interface MainBlock {
  moves: MoveNode[]
  /** Alternatives to the last move of the block (its siblings), without the introduction's side lines. */
  alternatives: MoveNode[]
}

/** Group the main line like a book: consecutive moves share a line until text interrupts. */
export function mainBlocks(
  mainLine: MoveNode[],
  parents: Map<string, MoveNode | null>,
  /** Which side lines are shown (Hide side lines). */
  shown: (alternative: MoveNode) => boolean = () => true,
): MainBlock[] {
  const blocks: MainBlock[] = []
  let moves: MoveNode[] = []
  for (const n of mainLine.slice(1)) {
    if (n.preComment.length && moves.length) {
      blocks.push({ moves, alternatives: [] })
      moves = []
    }
    moves.push(n)
    const alternatives = parents
      .get(n.id)!
      .children.slice(1)
      .filter((a) => !a.beforeMain && shown(a))
    if (n.comment.length || alternatives.length) {
      blocks.push({ moves, alternatives })
      moves = []
    }
  }
  if (moves.length) blocks.push({ moves, alternatives: [] })
  return blocks
}
