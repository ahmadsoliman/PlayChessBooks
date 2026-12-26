// SPDX-License-Identifier: GPL-3.0-or-later
import type { BookMove, MoveNode } from '../types/lesson'
import { moveNumberOf, turnOf } from './position'
import { parentOf, type TreeIndex } from './tree'

export const DEPTH_BORDER = [
  'border-sky-500',
  'border-amber-500',
  'border-fuchsia-500',
  'border-emerald-500',
]
export const DEPTH_TEXT = ['text-sky-800', 'text-amber-800', 'text-fuchsia-800', 'text-emerald-800']

/** "2." for White, "2..." for Black when the number has to be shown. */
export function moveLabel(t: TreeIndex, n: MoveNode, forceNumber: boolean): string {
  const parent = parentOf(t, n.id)
  const fen = parent ? parent.fenAfter : n.fenAfter
  const num = moveNumberOf(fen)
  if (turnOf(fen) === 'white') return `${num}. ${n.san}`
  return forceNumber ? `${num}... ${n.san}` : n.san
}

/** The move played before the start position: "12. Qe1" or "12... Qxh4". */
export function lastMoveLabel(m: BookMove): string {
  return `${m.number}${m.side === 'w' ? '.' : '...'} ${m.san}`
}
