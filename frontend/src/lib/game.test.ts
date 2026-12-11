// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { gamePgn, gameResult, positionResult, winnerOf } from './game'
import { kingSquare, resultShapes } from './resultMarks'
import { playUci, type PlayedMove } from './position'

function play(fen: string, ...ucis: string[]): PlayedMove[] {
  const out: PlayedMove[] = []
  for (const u of ucis) {
    const m = playUci(out.at(-1)?.fen ?? fen, u)!
    out.push(m)
  }
  return out
}

describe('game end detection', () => {
  it('detects checkmate', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'
    expect(gameResult(fen, play(fen, 'a1a8'))).toEqual({
      score: '1-0',
      reason: 'Checkmate. White wins.',
      kind: 'checkmate',
      winner: 'white',
    })
  })

  it('detects stalemate and insufficient material', () => {
    const stale = '7k/8/6Q1/8/8/8/8/K7 w - - 0 1'
    expect(gameResult(stale, play(stale, 'g6f7'))?.reason).toBe('Stalemate. Draw.')
    const bare = '8/8/8/3k4/8/8/3K4/8 w - - 0 1'
    expect(gameResult(bare, [])?.reason).toBe('Insufficient material. Draw.')
  })

  it('detects threefold repetition', () => {
    const fen = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
    const moves = play(fen, 'd7e7', 'h5g5', 'e7d7', 'g5h5', 'd7e7', 'h5g5', 'e7d7', 'g5h5')
    expect(gameResult(fen, moves)?.reason).toBe('Threefold repetition. Draw.')
  })

  it('is null while the game goes on', () => {
    const fen = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
    expect(gameResult(fen, play(fen, 'd7e7'))).toBeNull()
  })

  it('writes a PGN with the start position', () => {
    const fen = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
    const pgn = gamePgn(fen, play(fen, 'd7e7', 'h5g6'), { White: 'You', Black: 'Stockfish' }, '*')
    expect(pgn).toContain('[FEN "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"]')
    expect(pgn).toContain('1. ... Ke7 2. Kg6')
  })
})

describe('positionResult', () => {
  it('counts repetitions over a whole line of positions', () => {
    const fen = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
    const moves = play(fen, 'd7e7', 'h5g5', 'e7d7', 'g5h5', 'd7e7', 'h5g5', 'e7d7', 'g5h5')
    const fens = [fen, ...moves.map((m) => m.fen)]
    expect(positionResult(fens)?.kind).toBe('repetition')
    expect(positionResult(fens.slice(0, -1))).toBeNull()
  })

  it('applies the 50-move rule from the FEN clock', () => {
    expect(positionResult(['8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 100 80'])?.kind).toBe('fifty')
  })

  it('gives the winner from the score, resignations included', () => {
    expect(winnerOf({ score: '0-1', reason: 'You resigned.' })).toBe('black')
    expect(winnerOf({ score: '1/2-1/2', reason: '' })).toBeNull()
  })
})

describe('result marks', () => {
  it('puts # on the mated king only', () => {
    const fen = play('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a8')[0].fen
    const shapes = resultShapes(fen, positionResult([fen]))
    expect(shapes.map((s) => s.orig)).toEqual(['g8'])
    expect(shapes[0].customSvg?.html).toContain('>#<')
  })

  it('blocks the stalemated king and marks the other king as a draw', () => {
    const fen = play('7k/8/6Q1/8/8/8/8/K7 w - - 0 1', 'g6f7')[0].fen
    const shapes = resultShapes(fen, positionResult([fen]))
    expect(shapes.map((s) => s.orig)).toEqual(['h8', 'a1'])
    expect(shapes[0].customSvg?.html).toContain('<rect')
    expect(shapes[1].customSvg?.html).toContain('½')
  })

  it('marks both kings for a draw, and nothing while the game goes on', () => {
    const bare = '8/8/8/3k4/8/8/3K4/8 w - - 0 1'
    expect(resultShapes(bare, positionResult([bare])).map((s) => s.orig)).toEqual(['d2', 'd5'])
    expect(resultShapes(bare, null)).toEqual([])
    expect(kingSquare(bare, 'black')).toBe('d5')
  })
})
