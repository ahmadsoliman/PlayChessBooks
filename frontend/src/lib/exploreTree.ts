// SPDX-License-Identifier: GPL-3.0-or-later
// Your moves in Explore (PRD §25.4): every line tried off the book is kept, as nodes added to
// a copy of the book's move tree. They are stored apart from the lesson, as a flat list.
import type { MoveNode } from '../types/lesson'
import { playUci } from './position'

/** One of your moves: played from `parentId` (a book node or another of your moves). */
export interface UserMove {
  id: string
  parentId: string
  uci: string
}

const PREFIX = 'u:'

export const isUserNode = (n: Pick<MoveNode, 'id'>) => n.id.startsWith(PREFIX)

/** An id for a new move of yours that no book node or earlier move uses. */
export function newUserMoveId(moves: UserMove[]): string {
  let max = 0
  for (const m of moves) max = Math.max(max, Number(m.id.slice(PREFIX.length)) || 0)
  return `${PREFIX}${max + 1}`
}

/**
 * A copy of the book tree with your moves added after the book's own children, so the book's
 * main line and variations keep their places. Moves that are illegal from their parent, or
 * whose parent is gone, are left out (with their descendants). Book nodes are shared, not
 * copied, wherever no move of yours hangs below them.
 */
export function graftMoves(root: MoveNode, moves: UserMove[]): MoveNode {
  if (!moves.length) return root
  const byParent = new Map<string, UserMove[]>()
  for (const m of moves) byParent.set(m.parentId, [...(byParent.get(m.parentId) ?? []), m])
  // Book nodes that have moves of yours somewhere below them need a copy.
  const touched = new Set<string>()
  const mark = (n: MoveNode): boolean => {
    let hit = byParent.has(n.id)
    for (const c of n.children) if (mark(c)) hit = true
    if (hit) touched.add(n.id)
    return hit
  }
  mark(root)

  const userNode = (m: UserMove, parent: MoveNode): MoveNode | null => {
    const played = playUci(parent.fenAfter, m.uci)
    if (!played) return null
    const n: MoveNode = {
      id: m.id,
      ply: parent.ply + 1,
      san: played.san,
      uci: played.uci,
      fenAfter: played.fen,
      nags: [],
      preComment: [],
      comment: [],
      annotations: [],
      children: [],
      isMainLine: false,
    }
    n.children = yours(n)
    return n
  }
  const yours = (parent: MoveNode): MoveNode[] => {
    const out: MoveNode[] = []
    for (const m of byParent.get(parent.id) ?? []) {
      if (out.some((c) => c.uci === m.uci)) continue
      const n = userNode(m, parent)
      if (n) out.push(n)
    }
    return out
  }
  const copy = (n: MoveNode): MoveNode => {
    if (!touched.has(n.id)) return n
    const book = n.children.map(copy)
    const mine = yours(n).filter((c) => !book.some((b) => b.uci === c.uci))
    return { ...n, children: [...book, ...mine] }
  }
  return copy(root)
}

/** Your move and every move of yours played after it. */
export function withDescendants(moves: UserMove[], id: string): Set<string> {
  const gone = new Set([id])
  // Moves are stored parents first, so one pass finds the whole subtree.
  for (const m of moves) if (gone.has(m.parentId)) gone.add(m.id)
  return gone
}

/** Remove your move `id` and everything after it. */
export function deleteFrom(moves: UserMove[], id: string): UserMove[] {
  const gone = withDescendants(moves, id)
  return moves.filter((m) => !gone.has(m.id))
}

/** Keep only well-formed entries (stored data may be old or edited by hand). */
export function cleanMoves(value: unknown): UserMove[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (m): m is UserMove =>
      !!m &&
      typeof m.id === 'string' &&
      m.id.startsWith(PREFIX) &&
      typeof m.parentId === 'string' &&
      typeof m.uci === 'string' &&
      /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci),
  )
}

/** Settings key for a saved lesson's moves. */
export const exploreKey = (lessonId: string) => `explore:${lessonId}`
