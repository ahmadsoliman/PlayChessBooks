// SPDX-License-Identifier: GPL-3.0-or-later
// Fix a misread move in a lesson, or add a move the reader couldn't play. The moves after a
// fixed move are played again from their text (SAN) in the new position; a move that no longer
// fits is removed with the moves after it, and the user can undo the whole fix.
import type { Lesson, MoveNode } from '../types/lesson'
import { playSan, playUci } from './position'

export interface FixResult {
  lesson: Lesson
  /** The move that was fixed or added. */
  nodeId: string
  /** Later moves that no longer fit the fixed position and were removed. */
  dropped: number
}

export type FixProblem = 'illegal' | 'same' | 'sibling'

interface Found {
  node: MoveNode
  parent: MoveNode | null
}

function find(root: MoveNode, id: string, parent: MoveNode | null = null): Found | null {
  if (root.id === id) return { node: root, parent }
  for (const c of root.children) {
    const hit = find(c, id, root)
    if (hit) return hit
  }
  return null
}

const count = (n: MoveNode): number => 1 + n.children.reduce((s, c) => s + count(c), 0)

/** Play `n`'s children again from `n`'s position; returns how many moves were removed. */
function replay(n: MoveNode): number {
  let dropped = 0
  n.children = n.children.filter((c) => {
    const played = playSan(n.fenAfter, c.san)
    if (!played) {
      dropped += count(c)
      return false
    }
    c.san = played.san
    c.uci = played.uci
    c.fenAfter = played.fen
    dropped += replay(c)
    return true
  })
  return dropped
}

/** Reading notes whose move is gone point at nothing: keep only the ones still in the tree. */
function keepNotes(lesson: Lesson) {
  if (!lesson.readingNotes?.length) return
  const ids = new Set<string>()
  const visit = (n: MoveNode) => {
    ids.add(n.id)
    n.children.forEach(visit)
  }
  visit(lesson.root)
  lesson.readingNotes = lesson.readingNotes.filter(
    (n) => n.kind === 'noMainLine' || ids.has(n.nodeId),
  )
}

/** Replace the move `nodeId` with `uci`, played from the position before it. */
export function replaceMove(lesson: Lesson, nodeId: string, uci: string): FixResult | FixProblem {
  const copy = structuredClone(lesson)
  const hit = find(copy.root, nodeId)
  if (!hit?.parent) return 'illegal'
  const { node, parent } = hit
  const played = playUci(parent.fenAfter, uci)
  if (!played) return 'illegal'
  if (played.uci === node.uci) return 'same'
  if (parent.children.some((c) => c !== node && c.uci === played.uci)) return 'sibling'
  node.san = played.san
  node.uci = played.uci
  node.fenAfter = played.fen
  const dropped = replay(node)
  keepNotes(copy)
  // The page text no longer says what the moves are: the move review can't use it.
  copy.reading = null
  return { lesson: copy, nodeId, dropped }
}

/** A new move id that no book move has. */
function newId(root: MoveNode): string {
  let max = 0
  const visit = (n: MoveNode) => {
    const m = /^n(\d+)$/.exec(n.id)
    if (m) max = Math.max(max, Number(m[1]))
    n.children.forEach(visit)
  }
  visit(root)
  return `n${max + 1}`
}

/**
 * Add `uci` after the move `parentId`: as the main move if the line stopped there, else as a
 * side line. `noteIndex` is the reading note it answers, which goes away.
 */
export function addMove(
  lesson: Lesson,
  parentId: string,
  uci: string,
  noteIndex?: number,
): FixResult | FixProblem {
  const copy = structuredClone(lesson)
  const hit = find(copy.root, parentId)
  if (!hit) return 'illegal'
  const parent = hit.node
  const played = playUci(parent.fenAfter, uci)
  if (!played) return 'illegal'
  const have = parent.children.find((c) => c.uci === played.uci)
  if (have) return 'sibling'
  const node: MoveNode = {
    id: newId(copy.root),
    ply: parent.ply + 1,
    san: played.san,
    uci: played.uci,
    fenAfter: played.fen,
    nags: [],
    preComment: [],
    comment: [],
    annotations: [],
    children: [],
    isMainLine: parent.isMainLine && parent.children.length === 0,
  }
  parent.children.push(node)
  copy.reading = null
  if (noteIndex !== undefined && copy.readingNotes) {
    copy.readingNotes = copy.readingNotes.filter((_, i) => i !== noteIndex)
  }
  return { lesson: copy, nodeId: node.id, dropped: 0 }
}

/** Turn typed text ("Kg6", "g4", "e2e4") into a move from `fen`, or null. */
export function typedMove(fen: string, text: string): string | null {
  const t = text
    .trim()
    .replace(/^\d+\.+\s*/, '')
    .replace(/[!?]+$/, '')
  if (!t) return null
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(t)) return playUci(fen, t.toLowerCase())?.uci ?? null
  return playSan(fen, t)?.uci ?? null
}
