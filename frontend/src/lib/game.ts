// SPDX-License-Identifier: GPL-3.0-or-later
import { Chess } from 'chess.js'
import type { Color, PlayedMove } from './position'

export type EndKind = 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty'

export interface GameResult {
  /** "1-0", "0-1" or "1/2-1/2" */
  score: string
  reason: string
  /** Why the game ended; absent for a resignation. */
  kind?: EndKind
  /** The side that won, or null for a draw. */
  winner?: Color | null
}

/** Replays the game so chess.js can check repetition and the 50-move rule. */
export function replay(startFen: string, moves: PlayedMove[]): Chess {
  const chess = new Chess(startFen)
  for (const m of moves)
    chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] })
  return chess
}

/** Board, side to move, castling and en passant: what counts for a repetition. */
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

const draw = (kind: EndKind, reason: string): GameResult => ({
  score: '1/2-1/2',
  reason,
  kind,
  winner: null,
})

/**
 * The result if the last position of `fens` ends the game by the rules, else null.
 * `fens` is every position of the game in order, so repetitions can be counted; it
 * works for any line (a lesson's tree path, a side line, a Play vs computer game).
 */
export function positionResult(fens: string[]): GameResult | null {
  const fen = fens.at(-1)
  if (!fen) return null
  let chess: Chess
  try {
    chess = new Chess(fen)
  } catch {
    return null
  }
  if (chess.isCheckmate()) {
    const winner: Color = chess.turn() === 'w' ? 'black' : 'white'
    return {
      score: winner === 'white' ? '1-0' : '0-1',
      reason: `Checkmate. ${winner === 'white' ? 'White' : 'Black'} wins.`,
      kind: 'checkmate',
      winner,
    }
  }
  if (chess.isStalemate()) return draw('stalemate', 'Stalemate. Draw.')
  if (chess.isInsufficientMaterial()) return draw('insufficient', 'Insufficient material. Draw.')
  const key = positionKey(fen)
  if (fens.filter((f) => positionKey(f) === key).length >= 3)
    return draw('repetition', 'Threefold repetition. Draw.')
  if (Number(fen.split(' ')[4] ?? 0) >= 100) return draw('fifty', '50-move rule. Draw.')
  return null
}

/** The result if the game is over by the rules, else null. */
export function gameResult(startFen: string, moves: PlayedMove[]): GameResult | null {
  return positionResult([startFen, ...moves.map((m) => m.fen)])
}

/** Short headline for a result: "Checkmate", "Draw by repetition"... */
export function resultTitle(r: GameResult): string {
  switch (r.kind) {
    case 'checkmate':
      return 'Checkmate'
    case 'stalemate':
      return 'Stalemate'
    case 'insufficient':
      return 'Draw: insufficient material'
    case 'repetition':
      return 'Draw by repetition'
    case 'fifty':
      return 'Draw by the 50-move rule'
    default:
      return r.reason
  }
}

/** Winner of a result from its score, so a resignation counts too. */
export function winnerOf(r: GameResult): Color | null {
  return r.score === '1-0' ? 'white' : r.score === '0-1' ? 'black' : null
}

/** One sentence on why the game ended. */
export function resultDetail(r: GameResult, fen: string): string {
  const toMove = fen.split(' ')[1] === 'b' ? 'Black' : 'White'
  switch (r.kind) {
    case 'checkmate':
      return `${toMove === 'White' ? 'Black' : 'White'} wins.`
    case 'stalemate':
      return `${toMove} has no legal move but isn’t in check, so the game is drawn.`
    case 'insufficient':
      return 'Neither side has enough pieces left to checkmate.'
    case 'repetition':
      return 'The same position came up three times.'
    case 'fifty':
      return 'Fifty moves each without a capture or a pawn move.'
    default:
      return r.reason
  }
}

/** "1-0" / "0-1" / "½-½" for display. */
export function displayScore(r: GameResult): string {
  return r.score === '1/2-1/2' ? '½–½' : r.score.replace('-', '–')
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
