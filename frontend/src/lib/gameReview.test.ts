// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { CoachEngineLine } from './coach'
import { chooseMistakes, linePawns, reviewGame, reviewRequest, type ReviewGame } from './gameReview'
import { playSan } from './position'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

function game(sans: string[], userColor: 'white' | 'black' = 'white'): ReviewGame {
  let fen = START
  const moves = sans.map((s) => {
    const m = playSan(fen, s)!
    fen = m.fen
    return m
  })
  return { startFen: START, userColor, moves }
}

describe('linePawns', () => {
  it('reads centipawns and caps mates', () => {
    expect(linePawns({ pv: [], cp: 150, depth: 10 }, START)).toBe(1.5)
    expect(linePawns({ pv: [], mate: -3, depth: 10 }, START)).toBe(-10)
    expect(linePawns({ pv: [], cp: 5000, depth: 10 }, START)).toBe(10)
  })
  it('scores checkmate and draws with no line', () => {
    const mated = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'
    expect(linePawns(undefined, mated)).toBe(-10)
    expect(linePawns(undefined, START)).toBe(0)
  })
})

describe('chooseMistakes', () => {
  it('takes the three biggest losses of at least 0.8, in game order', () => {
    const picked = chooseMistakes([
      { index: 0, loss: 0.1 },
      { index: 2, loss: 2.5 },
      { index: 4, loss: 0.9 },
      { index: 6, loss: 3 },
      { index: 8, loss: 1.2 },
      { index: 10, loss: 0.7 },
    ])
    expect(picked.map((m) => m.index)).toEqual([2, 6, 8])
  })
  it('falls back to the single worst move when none is a mistake', () => {
    expect(
      chooseMistakes([
        { index: 0, loss: 0.2 },
        { index: 2, loss: 0.5 },
      ]),
    ).toEqual([{ index: 2, loss: 0.5 }])
  })
})

describe('reviewGame', () => {
  it('scores the user’s moves from their side and searches each position once', async () => {
    // Fool's mate with the user as White: 2.g4 lets Black mate.
    const g = game(['f3', 'e5', 'g4', 'Qh4#'])
    const evals: Record<string, number> = {
      [START]: 20,
      [g.moves[0].fen]: -10, // after f3
      [g.moves[1].fen]: -80, // after e5, before g4
      // after g4: Black mates in 1
    }
    const searched: string[] = []
    const analyse = async (fen: string): Promise<CoachEngineLine[]> => {
      searched.push(fen)
      if (fen === g.moves[2].fen) return [{ pv: ['d8h4'], mate: -1, depth: 10 }]
      return [{ pv: [], cp: evals[fen] ?? 0, depth: 10 }]
    }
    const progress: [number, number][] = []
    const r = await reviewGame(g, analyse, (d, t) => progress.push([d, t]))
    expect(searched).toHaveLength(new Set(searched).size)
    expect(searched).toHaveLength(4)
    expect(progress.at(-1)).toEqual([4, 4])
    expect(r.mistakes.map((m) => m.index)).toEqual([2])
    expect(r.mistakes[0].loss).toBeCloseTo(9.2)

    const req = reviewRequest(g, r)
    expect(req.kind).toBe('review')
    expect(req.side).toBe('w')
    expect(req.focus).toBe('m3')
    expect(req.move).toEqual({ from: 'm3', uci: 'g2g4' })
    expect(req.positions.map((p) => p.id)).toEqual(['m3', 'played3'])
    expect(req.positions[0].label).toContain('2. g4')
    expect(req.positions[1].engine[0].mate).toBe(-1)
  })

  it('reviews only Black’s moves when the user plays Black', async () => {
    const g = game(['e4', 'f6', 'd4', 'g5', 'Qh5#'], 'black')
    const r = await reviewGame(g, async (fen) =>
      fen === g.moves[3].fen ? [{ pv: [], mate: 1, depth: 5 }] : [{ pv: [], cp: 30, depth: 5 }],
    )
    expect(r.mistakes.map((m) => m.index)).toEqual([3])
    expect(reviewRequest(g, r).side).toBe('b')
  })
})
