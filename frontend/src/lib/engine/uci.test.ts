// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import {
  formatScore,
  FULL_STRENGTH,
  LEVELS,
  levelName,
  parseBestMove,
  parseInfo,
  pvMoves,
  pvToSan,
  whiteShare,
} from './uci'

// Recorded from stockfish-19-lite-single on the fixture position (Black to move).
const LINE =
  'info depth 8 seldepth 13 multipv 1 score cp -177 nodes 3414 nps 426750 hashfull 1 time 8 pv d7e8 h5g6 e8f8'
const START = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'

describe('UCI parsing', () => {
  it('parses info lines and converts scores to White’s view', () => {
    const black = parseInfo(LINE, false)!
    expect(black).toEqual({
      multipv: 1,
      depth: 8,
      score: { cp: 177 },
      pv: ['d7e8', 'h5g6', 'e8f8'],
    })
    expect(parseInfo(LINE, true)!.score).toEqual({ cp: -177 })
    expect(parseInfo('info depth 20 multipv 2 score mate 3 pv a1a2', false)!.score).toEqual({
      mate: -3,
    })
  })

  it('ignores lines without a PV', () => {
    expect(parseInfo('info string NNUE evaluation enabled', true)).toBeNull()
    expect(parseInfo('info depth 1 currmove e2e4 currmovenumber 1', true)).toBeNull()
  })

  it('parses bestmove', () => {
    expect(parseBestMove('bestmove d7e8 ponder h5g6')).toBe('d7e8')
    expect(parseBestMove('bestmove (none)')).toBeNull()
  })

  it('formats scores and the eval bar share', () => {
    expect(formatScore({ cp: 125 })).toBe('+1.25')
    expect(formatScore({ cp: -40 })).toBe('-0.40')
    expect(formatScore({ mate: -2 })).toBe('#-2')
    expect(whiteShare({ cp: 0 })).toBeCloseTo(0.5)
    expect(whiteShare({ cp: 400 })).toBeGreaterThan(0.75)
    expect(whiteShare({ mate: 3 })).toBe(1)
  })

  it('turns a PV into numbered SAN', () => {
    expect(pvToSan(START, ['d7e8', 'h5g6', 'e8f8'], 8)).toBe('1... Ke8 2. Kg6 Kf8')
    expect(pvToSan(START, ['d7e8', 'a1a2'], 8)).toBe('1... Ke8')
  })
})

describe('computer levels', () => {
  const depth = (go: string) => Number(go.match(/depth (\d+)/)?.[1] ?? Infinity)
  it('get stronger in order: more skill and a deeper search', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const [a, b] = [LEVELS[i - 1], LEVELS[i]]
      expect(Number(b.options['Skill Level'])).toBeGreaterThan(Number(a.options['Skill Level']))
      expect(depth(b.go)).toBeGreaterThan(depth(a.go))
    }
  })
  it('never use UCI_Elo, which did not grade the levels', () => {
    for (const l of LEVELS) expect(l.options.UCI_LimitStrength).toBe(false)
    expect(LEVELS[FULL_STRENGTH].label).toBe('Full strength')
  })
  it('show an estimated Elo that rises with each level', () => {
    for (let i = 1; i < LEVELS.length; i++)
      expect(parseInt(LEVELS[i].elo)).toBeGreaterThan(parseInt(LEVELS[i - 1].elo))
    expect(levelName(LEVELS[2])).toBe('Club (1400)')
  })
})

describe('engine line moves for the move preview', () => {
  it('gives each move with the position after it', () => {
    const START = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
    const moves = pvMoves(START, ['d7e8', 'h5g6'], 8)
    expect(moves.map((m) => m.text)).toEqual(['1... Ke8', '2. Kg6'])
    expect(moves[1].uci).toBe('h5g6')
    expect(moves[1].fen.split(' ')[0]).toBe('4k3/8/6K1/3b1P2/7P/6P1/8/8')
  })
})
