// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import {
  buildFen,
  castlingAllowed,
  EMPTY_PLACEMENT,
  parseFen,
  problems,
  START_PLACEMENT,
  type EditorPosition,
} from './boardEdit'

const pos = (fen: string): EditorPosition => parseFen(fen)!
const ALL = { K: true, Q: true, k: true, q: true }

describe('boardEdit', () => {
  it('round-trips a FEN', () => {
    const p = pos('r3k2r/8/8/8/8/8/8/R3K2R b Kq - 3 20')
    expect(p.turn).toBe('b')
    expect(buildFen(p)).toBe('r3k2r/8/8/8/8/8/8/R3K2R b Kq - 0 1')
  })

  it('rejects text that is not a FEN', () => {
    expect(parseFen('hello')).toBeNull()
    expect(parseFen('8/8/8/8/8/8/8/9 w - - 0 1')).toBeNull()
    expect(parseFen('8/8/8/8/8/8/8 w - - 0 1')).toBeNull()
    expect(parseFen('8/8/8/8/8/8/8/8 x - - 0 1')).toBeNull()
  })

  it('allows castling only with king and rook at home', () => {
    expect(castlingAllowed(START_PLACEMENT)).toEqual(ALL)
    expect(castlingAllowed('r3k3/8/8/8/8/8/8/4K2R')).toEqual({
      K: true,
      Q: false,
      k: false,
      q: true,
    })
    // Rights the placement doesn't allow are dropped from the FEN.
    expect(buildFen({ placement: '4k3/8/8/8/8/8/8/4K3', turn: 'w', castling: ALL })).toBe(
      '4k3/8/8/8/8/8/8/4K3 w - - 0 1',
    )
  })

  it('accepts legal positions', () => {
    expect(problems({ placement: START_PLACEMENT, turn: 'w', castling: ALL })).toEqual([])
    expect(problems(pos('8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'))).toEqual([])
  })

  it.each([
    [EMPTY_PLACEMENT + ' w - - 0 1', 'White has no king'],
    ['4k3/8/8/8/8/8/8/8 w - - 0 1', 'White has no king'],
    ['4k3/8/8/8/8/8/8/K1K5 w - - 0 1', 'more than one king'],
    ['4k3/8/8/8/8/8/8/K6P w - - 0 1', 'Pawns can'],
    ['4k3/pppppppp/p7/8/8/8/8/K7 w - - 0 1', 'more than 8 pawns'],
    ['4k3/8/8/8/8/8/PPPPPPPP/QQK5 w - - 0 1', 'promoted pieces'],
    ['4k2R/8/8/8/8/8/8/K7 w - - 0 1', 'Black is in check, but it is not their move'],
    ['4k3/8/8/8/8/8/8/K7 w K - 0 1', 'Castling needs'],
    ['4k3/8/8/8/8/2n1n3/8/3K4 w - - 0 1', 'impossible'],
  ])('%s → %s', (fen, problem) => {
    expect(problems(pos(fen)).join(' ')).toContain(problem)
  })
})
