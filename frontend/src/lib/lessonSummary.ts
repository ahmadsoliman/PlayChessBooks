// SPDX-License-Identifier: GPL-3.0-or-later
// The lesson as plain text for the coach's summary (docs/ai-coach.md, phase 3): the intro,
// then the main line in SAN with move numbers and the author's comments in place.
import { blocksToText, COACH_LIMITS } from './coach'
import { moveLabel } from './display'
import { introLines } from './intro'
import type { TreeIndex } from './tree'
import type { GuessResult } from '../store/lessonStore'
import type { Lesson, MoveNode } from '../types/lesson'

const VARIATION_MOVES = 8

function variationText(tree: TreeIndex, start: MoveNode): string {
  const moves: string[] = []
  let n: MoveNode | undefined = start
  for (let i = 0; n && i < VARIATION_MOVES; i++, n = n.children[0])
    moves.push(moveLabel(tree, n, i === 0))
  const comment = blocksToText(start.comment)
  return `(${moves.join(' ')}${comment ? ` ${comment}` : ''})`
}

interface Piece {
  text: string
  comment: boolean
}

function pieces(lesson: Lesson, tree: TreeIndex, variations: boolean): Piece[] {
  const out: Piece[] = []
  const intro = blocksToText(lesson.intro)
  if (intro) out.push({ text: intro, comment: true })
  if (variations)
    for (const line of introLines(tree.root)) {
      const pre = blocksToText(line.preComment)
      out.push({ text: `${pre ? `${pre} ` : ''}${variationText(tree, line)}`, comment: true })
    }
  tree.mainLine.slice(1).forEach((n, i) => {
    const pre = blocksToText(n.preComment)
    if (pre) out.push({ text: pre, comment: true })
    out.push({ text: moveLabel(tree, n, i === 0 || !!pre), comment: false })
    const after = blocksToText(n.comment)
    if (after) out.push({ text: after, comment: true })
    if (variations) {
      for (const alt of tree.parent.get(n.id)?.children.slice(1) ?? [])
        if (!alt.beforeMain) out.push({ text: variationText(tree, alt), comment: true })
    }
  })
  return out
}

const join = (p: Piece[]) => p.map((x) => x.text).join(' ')

/**
 * The lesson for the summary, at most `max` characters: side lines go first, then the
 * author's comments from the end; the moves of the main line always stay.
 */
export function lessonText(
  lesson: Lesson,
  tree: TreeIndex,
  max = COACH_LIMITS.lessonTextChars,
): string {
  const full = join(pieces(lesson, tree, true))
  if (full.length <= max) return full
  const p = pieces(lesson, tree, false)
  let text = join(p)
  for (let i = p.length - 1; text.length > max && i >= 0; i--) {
    if (!p[i].comment) continue
    p.splice(i, 1)
    text = join(p)
  }
  return text.length > max ? text.slice(0, max) : text
}

/** Main-line moves the user didn't find in Guess the move, in book order. */
export function missedMoves(tree: TreeIndex, log: Record<string, GuessResult>): MoveNode[] {
  return tree.mainLine.slice(1).filter((n) => log[n.id] === 'missed')
}
