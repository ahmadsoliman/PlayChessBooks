// SPDX-License-Identifier: GPL-3.0-or-later
import { Chess } from 'chess.js'
import type { PlayedMove } from './position'

export interface GameResult {
  /** "1-0", "0-1" or "1/2-1/2" */
  score: string
  reason: string
}

/** Replays the game so chess.js can check repetition and the 50-move rule. */
export function replay(startFen: string, moves: PlayedMove[]): Chess {
  const chess = new Chess(startFen)
  for (const m of moves)
    chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] })
  return chess
}

/** The result if the game is over by the rules, else null. */
export function gameResult(startFen: string, moves: PlayedMove[]): GameResult | null {
  const chess = replay(startFen, moves)
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'black' : 'white'
    return {
      score: winner === 'white' ? '1-0' : '0-1',
      reason: `Checkmate. ${winner === 'white' ? 'White' : 'Black'} wins.`,
    }
  }
  if (chess.isStalemate()) return { score: '1/2-1/2', reason: 'Stalemate. Draw.' }
  if (chess.isInsufficientMaterial())
    return { score: '1/2-1/2', reason: 'Insufficient material. Draw.' }
  if (chess.isThreefoldRepetition())
    return { score: '1/2-1/2', reason: 'Threefold repetition. Draw.' }
  if (chess.isDrawByFiftyMoves()) return { score: '1/2-1/2', reason: '50-move rule. Draw.' }
  return null
}

/** PGN of a Play vs computer game, starting from a set-up position. */
export function gamePgn(
  startFen: string,
  moves: PlayedMove[],
  headers: Record<string, string>,
  result: string,
): string {
  const chess = replay(startFen, moves)
  chess.setHeader('Result', result)
  for (const [k, v] of Object.entries(headers)) chess.setHeader(k, v)
  return chess.pgn()
}
