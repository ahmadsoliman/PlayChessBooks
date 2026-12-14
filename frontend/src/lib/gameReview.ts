// SPDX-License-Identifier: GPL-3.0-or-later
// Game review after a Play game (docs/ai-coach.md, phase 3): Stockfish checks every move the
// user made, the biggest drops become the coach's question, and the coach explains them.
import type { CoachEngineLine, CoachPosition, CoachRequest } from './coach'
import { moveNumberOf, turnOf, type Color } from './fen'
import { inCheck, type PlayedMove } from './position'

/** Mates count as 10 pawns, so one blunder into mate doesn't dwarf the rest. */
export const MATE_PAWNS = 10
/** A move that loses at least this much (in pawns) counts as a mistake. */
export const MISTAKE_PAWNS = 0.8
export const MAX_MISTAKES = 3

export interface ReviewGame {
  startFen: string
  userColor: Color
  moves: PlayedMove[]
}

/** Engine lines for a FEN (lib/coach.ts analyse in the app; a stub in tests). */
export type Analyse = (fen: string, ms?: number) => Promise<CoachEngineLine[]>

/** A line's score in pawns, from White's point of view, capped at ±MATE_PAWNS. */
export function linePawns(line: CoachEngineLine | undefined, fen: string): number {
  if (!line) {
    // No move to search: checkmate (the side to move lost) or a draw.
    if (!inCheck(fen)) return 0
    return turnOf(fen) === 'white' ? -MATE_PAWNS : MATE_PAWNS
  }
  if (line.mate !== undefined) return line.mate > 0 ? MATE_PAWNS : -MATE_PAWNS
  return Math.max(-MATE_PAWNS, Math.min(MATE_PAWNS, (line.cp ?? 0) / 100))
}

export interface MoveLoss {
  /** Index of the move in the game (0 = the first move). */
  index: number
  /** Pawns lost by the move, from the user's point of view (negative: it gained). */
  loss: number
}

/** The mistakes to talk about: the biggest losses of at least MISTAKE_PAWNS, in game order. */
export function chooseMistakes(losses: MoveLoss[]): MoveLoss[] {
  const sorted = [...losses].sort((a, b) => b.loss - a.loss || a.index - b.index)
  let pick = sorted.filter((l) => l.loss >= MISTAKE_PAWNS).slice(0, MAX_MISTAKES)
  if (!pick.length) pick = sorted.slice(0, 1)
  return pick.sort((a, b) => a.index - b.index)
}

const fenBefore = (g: ReviewGame, i: number) => (i ? g.moves[i - 1].fen : g.startFen)

/** "14. Nf3" or "14... Nf3" for the game's move `i`. */
export function gameMoveLabel(g: ReviewGame, i: number): string {
  const before = fenBefore(g, i)
  const num = moveNumberOf(before)
  return turnOf(before) === 'white' ? `${num}. ${g.moves[i].san}` : `${num}... ${g.moves[i].san}`
}

export interface Review {
  mistakes: MoveLoss[]
  /** Engine lines by FEN, for every position the review looked at. */
  lines: Map<string, CoachEngineLine[]>
}

/**
 * Check each of the user's moves: the score before and after it. Every position is searched
 * once (`ms` each); `onProgress(done, total)` reports the searches.
 */
export async function reviewGame(
  g: ReviewGame,
  analyse: Analyse,
  onProgress?: (done: number, total: number) => void,
  ms = 300,
): Promise<Review> {
  const userMoves = g.moves.map((_, i) => i).filter((i) => turnOf(fenBefore(g, i)) === g.userColor)
  const fens: string[] = []
  for (const i of userMoves) {
    for (const f of [fenBefore(g, i), g.moves[i].fen]) if (!fens.includes(f)) fens.push(f)
  }
  const lines = new Map<string, CoachEngineLine[]>()
  onProgress?.(0, fens.length)
  for (const f of fens) {
    lines.set(f, await analyse(f, ms))
    onProgress?.(lines.size, fens.length)
  }
  const sign = g.userColor === 'white' ? 1 : -1
  const losses = userMoves.map((i) => {
    const before = fenBefore(g, i)
    const after = g.moves[i].fen
    const b = linePawns(lines.get(before)?.[0], before) * sign
    const a = linePawns(lines.get(after)?.[0], after) * sign
    return { index: i, loss: Math.round((b - a) * 100) / 100 }
  })
  return { mistakes: userMoves.length ? chooseMistakes(losses) : [], lines }
}

/** The coach's question for a review: the position before each mistake and after it. */
export function reviewRequest(g: ReviewGame, review: Review): CoachRequest {
  const positions: CoachPosition[] = []
  for (const m of review.mistakes) {
    const before = fenBefore(g, m.index)
    const after = g.moves[m.index].fen
    const label = gameMoveLabel(g, m.index)
    positions.push(
      {
        id: `m${m.index + 1}`,
        fen: before,
        label: `before your move ${label} (it lost ${m.loss.toFixed(1)} pawns)`,
        engine: review.lines.get(before) ?? [],
      },
      {
        id: `played${m.index + 1}`,
        fen: after,
        label: `after your move ${label}`,
        engine: review.lines.get(after) ?? [],
      },
    )
  }
  const first = review.mistakes[0]
  return {
    kind: 'review',
    positions,
    focus: first ? `m${first.index + 1}` : '',
    move: first ? { from: `m${first.index + 1}`, uci: g.moves[first.index].uci } : undefined,
    bookText: [],
    side: g.userColor === 'white' ? 'w' : 'b',
  }
}
