// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import {
  blocksToText,
  clampRequest,
  COACH_LIMITS,
  movesInQuestion,
  type CoachRequest,
} from './coach'
import { moveText } from './coachFacts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

describe('movesInQuestion', () => {
  it('finds legal moves the question names', () => {
    expect(movesInQuestion(START, 'What about Nf3 or 1. d4?').map((m) => m.san)).toEqual([
      'Nf3',
      'd4',
    ])
  })
  it('reads black moves written with dots', () => {
    expect(movesInQuestion(AFTER_E4, 'why not ...g5?').map((m) => m.san)).toEqual(['g5'])
  })
  it('skips squares and illegal moves', () => {
    expect(movesInQuestion(START, 'Is the pawn on e4 weak? What about Nf6?')).toEqual([])
  })
  it('lists a move once', () => {
    expect(movesInQuestion(START, 'e4 e4 e4')).toHaveLength(1)
  })
})

describe('clampRequest', () => {
  it('trims to the server limits', () => {
    const req: CoachRequest = {
      kind: 'ask',
      positions: Array.from({ length: 20 }, (_, i) => ({
        id: `p${i}`,
        fen: START,
        label: '',
        engine: Array.from({ length: 5 }, () => ({ pv: ['e2e4'], cp: 20, depth: 10 })),
      })),
      focus: 'p0',
      bookText: ['', ...Array.from({ length: 10 }, () => 'x'.repeat(5000))],
      question: 'q'.repeat(900),
      history: Array.from({ length: 15 }, (_, i) => ({ role: 'user' as const, text: String(i) })),
    }
    const out = clampRequest(req)
    expect(out.positions).toHaveLength(COACH_LIMITS.positions)
    expect(out.positions[0].engine).toHaveLength(3)
    expect(out.bookText).toHaveLength(COACH_LIMITS.bookText)
    expect(out.bookText[0]).toHaveLength(COACH_LIMITS.bookTextChars)
    expect(out.question).toHaveLength(COACH_LIMITS.question)
    expect(out.history).toHaveLength(10)
    expect(out.history![9].text).toBe('14')
  })
})

describe('text helpers', () => {
  it('joins the author’s segments', () => {
    expect(
      blocksToText([
        {
          segments: [
            { kind: 'text', text: 'Threatening  ' },
            { kind: 'squareRef', text: 'f7', square: 'f7' },
          ],
        },
      ]),
    ).toBe('Threatening f7')
  })
  it('numbers moves from the position', () => {
    expect(moveText(START, 'e4')).toBe('1. e4')
    expect(moveText(AFTER_E4, 'c5')).toBe('1... c5')
  })
})
