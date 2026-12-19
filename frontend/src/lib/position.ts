// SPDX-License-Identifier: GPL-3.0-or-later
import { Chess, type Square } from 'chess.js'

// FEN helpers that don't need the rules engine live in lib/fen.ts, so the landing page can use
// them without loading chess.js.
import type { Color } from './fen'
export { moveNumberOf, turnOf, type Color } from './fen'

/** The starting position of a game of chess. */
export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** Legal destinations in chessground's format. */
export function legalDests(fen: string): Map<Square, Square[]> {
  const dests = new Map<Square, Square[]>()
  const chess = new Chess(fen)
  for (const m of chess.moves({ verbose: true })) {
    dests.set(m.from, [...(dests.get(m.from) ?? []), m.to])
  }
  return dests
}

export interface PlayedMove {
  san: string
  uci: string
  fen: string
}

/** Play a UCI move; returns null if illegal. */
export function playUci(fen: string, uci: string): PlayedMove | null {
  const chess = new Chess(fen)
  try {
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    return { san: m.san, uci: m.lan, fen: chess.fen() }
  } catch {
    return null
  }
}

/** Play a SAN move; returns null if illegal. */
export function playSan(fen: string, san: string): PlayedMove | null {
  const chess = new Chess(fen)
  try {
    const m = chess.move(san)
    return { san: m.san, uci: m.lan, fen: chess.fen() }
  } catch {
    return null
  }
}

export function isPromotion(fen: string, from: string, to: string): boolean {
  const chess = new Chess(fen)
  const piece = chess.get(from as Square)
  return piece?.type === 'p' && (to[1] === '8' || to[1] === '1')
}

export function inCheck(fen: string): boolean {
  return new Chess(fen).inCheck()
}

const PIECES: Record<string, string> = {
  K: 'king',
  Q: 'queen',
  R: 'rook',
  B: 'bishop',
  N: 'knight',
}

/** "Black king to e7", for screen readers. */
export function describeMove(san: string, mover: Color): string {
  const side = mover === 'white' ? 'White' : 'Black'
  if (san.startsWith('O-O-O')) return `${side} castles queenside`
  if (san.startsWith('O-O')) return `${side} castles kingside`
  const piece = PIECES[san[0]] ?? 'pawn'
  const target = san.match(/([a-h][1-8])(?!.*[a-h][1-8])/)?.[1] ?? ''
  const capture = san.includes('x') ? ' takes on ' : ' to '
  const promo = san.match(/=([QRBN])/)?.[1]
  let text = `${side} ${piece}${capture}${target}`
  if (promo) text += `, promotes to ${PIECES[promo]}`
  if (san.endsWith('#')) text += ', checkmate'
  else if (san.endsWith('+')) text += ', check'
  return text
}
