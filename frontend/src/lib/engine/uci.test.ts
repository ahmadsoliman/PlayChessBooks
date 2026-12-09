// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { formatScore, parseBestMove, parseInfo, pvToSan, whiteShare } from './uci'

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
