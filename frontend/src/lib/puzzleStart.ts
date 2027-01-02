// SPDX-License-Identifier: GPL-3.0-or-later
// A puzzle on its way from a book's page to the puzzle screen (/puzzle): what the page says about
// it (its number, task and answer), and, once the board is read and checked, its position. Like
// the import's source it lives in memory: a reload goes back to the book.
import type { PageBox } from './api'
import type { BookRegion } from './books'
import type { PageTextLayer } from './pdf'
import {
  answerSide,
  plainMoves,
  puzzleNumber,
  readTask,
  type PuzzleTask,
  type Side,
} from './puzzles'
import { linesOf, type TextLine } from './titles'

export interface PuzzleStart {
  bookId: string
  bookTitle: string
  regionId: string
  page: number
  number: string | null
  task: PuzzleTask
  /** The book's answer, in its own words; null when the page has none for it. */
  answer: string | null
  /** Who moves, when the page says so (the task, or the answer's first move). */
  side: Side | null
  /** The printed diagram, to compare with the board (an object URL). */
  preview: string
  /** The position, once read and checked. */
  fen?: string
  /** Back to the board check: the reader said the board is wrong. */
  recheck?: boolean
  /** A round of the book's missed puzzles: "Next puzzle" goes to the next missed one. */
  round?: 'missed'
}

let pending: PuzzleStart | null = null

export function setPendingPuzzle(p: PuzzleStart) {
  pending = p
}

export const pendingPuzzle = () => pending

/** Text with a move in it: a piece's move, a capture by a pawn, or castling. */
const HAS_MOVE = /(?:^|[\s.])(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O)/

/** The letters and numbers printed around a diagram, which are no part of its text. */
const FILE_LABELS = /^[\sa-h]+$/
const RANK_LABELS = /^[\s1-8]+$/

const inside = (l: TextLine, [x0, y0, x1, y1]: PageBox) => {
  const [cx, cy] = [(l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2]
  return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1
}

/** The region's lines over its diagram and under it, from the page's own text. A scan has
 * none. */
export function puzzleLines(
  layer: PageTextLayer | undefined,
  region: BookRegion,
): { above: string[]; below: string[] } {
  if (!layer || !region.boardBox) return { above: [], below: [] }
  const part = region.parts[0].box
  const board = region.boardBox
  const mid = (l: TextLine) => (l.y0 + l.y1) / 2
  // Ranks run beside the board, so a lone 1 to 8 over it is the puzzle's number.
  const label = (l: TextLine) =>
    FILE_LABELS.test(l.text) || (RANK_LABELS.test(l.text) && mid(l) >= board[1])
  const lines = linesOf(layer).filter((l) => inside(l, part) && !inside(l, board) && !label(l))
  return {
    above: lines.filter((l) => mid(l) < board[1]).map((l) => l.text.trim()),
    below: lines.filter((l) => mid(l) >= board[1]).map((l) => l.text.trim()),
  }
}

/**
 * What the page says about a puzzle: its number, its task, and its answer, which is the text
 * under the task, or else the book's answers to that number. `answers`: those printed together
 * (Book.answers).
 */
export function readPuzzle(
  layer: PageTextLayer | undefined,
  region: BookRegion,
  answers: Record<string, string> | undefined,
): Pick<PuzzleStart, 'number' | 'task' | 'answer' | 'side'> {
  const { above, below } = puzzleLines(layer, region)
  const number = puzzleNumber(above, below)
  const task = readTask([...below, ...above])
  // The answer under the diagram is what follows the task line (or all of it, when there is none).
  const at = task.text ? below.findIndex((l) => l.includes(task.text!.slice(0, 12))) : -1
  const under = below
    .slice(at + 1)
    .filter((l) => !/^\s*1\s*(\.{3}|…|\.)\s*\?+\s*$/.test(l))
    .join(' ')
    .trim()
  const own = HAS_MOVE.test(plainMoves(under)) ? under : null
  const answer = own ?? (number && answers?.[number]) ?? null
  return { number, task, answer, side: task.side ?? (answer ? answerSide(answer) : null) }
}
