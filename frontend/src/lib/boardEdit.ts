// SPDX-License-Identifier: GPL-3.0-or-later
// Board editor logic (PRD §22): FEN parts, castling, and why a position is not legal.
import { Chess, type Square } from 'chess.js'

export type Side = 'w' | 'b'
export interface Castling {
  K: boolean
  Q: boolean
  k: boolean
  q: boolean
}
export interface EditorPosition {
  placement: string
  turn: Side
  castling: Castling
}

export const START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
export const EMPTY_PLACEMENT = '8/8/8/8/8/8/8/8'
const NO_CASTLING: Castling = { K: false, Q: false, k: false, q: false }
/** The position a game starts from. */
export const START_POSITION: EditorPosition = {
  placement: START_PLACEMENT,
  turn: 'w',
  castling: { K: true, Q: true, k: true, q: true },
}

/** Piece letters by square, from a FEN placement. */
export function squares(placement: string): Map<string, string> {
  const out = new Map<string, string>()
  placement.split('/').forEach((row, r) => {
    let f = 0
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch)
      else {
        out.set('abcdefgh'[f] + (8 - r), ch)
        f++
      }
    }
  })
  return out
}

const PLACEMENT_RE = /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8}$/

export function validPlacement(placement: string): boolean {
  if (!PLACEMENT_RE.test(placement)) return false
  return placement.split('/').every((row) => {
    let n = 0
    for (const ch of row) n += /\d/.test(ch) ? Number(ch) : 1
    return n === 8
  })
}

/** Which castling rights the piece placement allows (king and rook on home squares). */
export function castlingAllowed(placement: string): Castling {
  const sq = squares(placement)
  return {
    K: sq.get('e1') === 'K' && sq.get('h1') === 'R',
    Q: sq.get('e1') === 'K' && sq.get('a1') === 'R',
    k: sq.get('e8') === 'k' && sq.get('h8') === 'r',
    q: sq.get('e8') === 'k' && sq.get('a8') === 'r',
  }
}

/** Drop rights that the placement no longer allows. */
export function fixCastling(placement: string, c: Castling): Castling {
  const ok = castlingAllowed(placement)
  return { K: c.K && ok.K, Q: c.Q && ok.Q, k: c.k && ok.k, q: c.q && ok.q }
}

export function castlingString(c: Castling): string {
  return (['K', 'Q', 'k', 'q'] as const).filter((k) => c[k]).join('') || '-'
}

export function buildFen(p: EditorPosition): string {
  return `${p.placement} ${p.turn} ${castlingString(fixCastling(p.placement, p.castling))} - 0 1`
}

/** Parse a FEN typed by the user. Returns null if it is not a FEN at all. */
export function parseFen(fen: string): EditorPosition | null {
  const [placement, turn = 'w', castling = '-'] = fen.trim().split(/\s+/)
  if (!placement || !validPlacement(placement)) return null
  if (turn !== 'w' && turn !== 'b') return null
  if (!/^(-|K?Q?k?q?)$/.test(castling)) return null
  const c = { ...NO_CASTLING }
  for (const ch of castling) if (ch in c) c[ch as keyof Castling] = true
  return { placement, turn, castling: c }
}

const count = (sq: Map<string, string>, letter: string) =>
  [...sq.values()].filter((p) => p === letter).length

/** Why a position is not legal, in plain words (PRD §22.2). Empty when legal. */
export function problems(p: EditorPosition): string[] {
  const out: string[] = []
  const sq = squares(p.placement)
  for (const [side, name] of [
    ['w', 'White'],
    ['b', 'Black'],
  ] as const) {
    const up = (l: string) => (side === 'w' ? l.toUpperCase() : l)
    const kings = count(sq, up('k'))
    if (kings === 0) out.push(`${name} has no king.`)
    if (kings > 1) out.push(`${name} has more than one king.`)
    const pawns = count(sq, up('p'))
    if (pawns > 8) out.push(`${name} has more than 8 pawns.`)
    const pieces = [...sq.values()].filter((l) => (side === 'w') === (l === l.toUpperCase())).length
    if (pieces > 16) out.push(`${name} has more than 16 pieces.`)
    const extra =
      Math.max(0, count(sq, up('q')) - 1) +
      Math.max(0, count(sq, up('r')) - 2) +
      Math.max(0, count(sq, up('b')) - 2) +
      Math.max(0, count(sq, up('n')) - 2)
    if (pawns <= 8 && extra > 8 - pawns)
      out.push(`${name} has more promoted pieces than missing pawns allow.`)
  }
  for (const [s, l] of sq) {
    if ((l === 'p' || l === 'P') && (s[1] === '1' || s[1] === '8')) {
      out.push(`A pawn is on ${s}. Pawns can't stand on the first or last rank.`)
    }
  }
  const want = p.castling
  const ok = castlingAllowed(p.placement)
  if ((want.K && !ok.K) || (want.Q && !ok.Q) || (want.k && !ok.k) || (want.q && !ok.q)) {
    out.push('Castling needs the king and that rook on their starting squares.')
  }
  if (out.length) return out // the check tests below need two kings

  const other: Side = p.turn === 'w' ? 'b' : 'w'
  const king = (side: Side) =>
    [...sq].find(([, l]) => l === (side === 'w' ? 'K' : 'k'))![0] as Square
  const board = new Chess()
  board.load(`${p.placement} ${p.turn} - - 0 1`, { skipValidation: true })
  if (board.isAttacked(king(other), p.turn)) {
    out.push(`${other === 'w' ? 'White' : 'Black'} is in check, but it is not their move.`)
  }
  const checkers = board.attackers(king(p.turn), other)
  if (checkers.length > 2) out.push('The side to move is in check from more than two pieces.')
  if (checkers.length === 2) {
    const kinds = checkers.map((s) => board.get(s)?.type)
    if (kinds[0] === kinds[1] && (kinds[0] === 'p' || kinds[0] === 'n')) {
      out.push('This double check is impossible.')
    }
  }
  return out
}

export const isLegal = (p: EditorPosition) => problems(p).length === 0
