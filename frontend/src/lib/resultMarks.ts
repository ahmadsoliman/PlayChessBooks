// SPDX-License-Identifier: GPL-3.0-or-later
// Marks on the kings when a game is over: # on the mated king, a no-entry sign on the
// stalemated king, ½ on both kings for any draw. Shapes are 100×100 SVG on the square.
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { Chess } from 'chess.js'
import type { GameResult } from './game'
import type { Color } from './position'

const MATE = '#c0262d'
const DRAW = '#5b6780'

/** Square of the king of `color`, or null. */
export function kingSquare(fen: string, color: Color): Key | null {
  let chess: Chess
  try {
    chess = new Chess(fen)
  } catch {
    return null
  }
  const c = color === 'white' ? 'w' : 'b'
  for (const row of chess.board())
    for (const p of row) if (p?.type === 'k' && p.color === c) return p.square as Key
  return null
}

/** Badge in the top-right corner of a square; a white rim keeps it readable on any piece. */
function badge(fill: string, inner: string): string {
  return `<circle cx="78" cy="22" r="19" fill="${fill}" stroke="white" stroke-width="3.5"/>${inner}`
}

const glyph = (text: string, size = 26) =>
  `<text x="78" y="${22 + size * 0.36}" font-size="${size}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="white">${text}</text>`

/** A no-entry sign: a white bar across the badge. */
const BLOCK = `<rect x="66" y="19" width="24" height="6" rx="2" fill="white"/>`

/** The board marks for a finished game; empty when `result` is null or a resignation. */
export function resultShapes(fen: string, result: GameResult | null): DrawShape[] {
  if (!result?.kind) return []
  const toMove: Color = fen.split(' ')[1] === 'b' ? 'black' : 'white'
  const mark = (color: Color, html: string): DrawShape[] => {
    const sq = kingSquare(fen, color)
    return sq ? [{ orig: sq, customSvg: { html } }] : []
  }
  if (result.kind === 'checkmate') return mark(toMove, badge(MATE, glyph('#')))
  if (result.kind === 'stalemate')
    return [
      ...mark(toMove, badge(DRAW, BLOCK)),
      ...mark(toMove === 'white' ? 'black' : 'white', badge(DRAW, glyph('½', 22))),
    ]
  const half = badge(DRAW, glyph('½', 22))
  return [...mark('white', half), ...mark('black', half)]
}
