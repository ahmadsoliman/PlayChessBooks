// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { blocksToText, clampRequest, COACH_LIMITS, type CoachRequest } from './coach'
import { moveText } from './coachFacts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

describe('clampRequest', () => {
  it('trims to the server limits', () => {
    const req: CoachRequest = {
      kind: 'position',
      positions: Array.from({ length: 20 }, (_, i) => ({
        id: `p${i}`,
        fen: START,
        label: '',
        engine: Array.from({ length: 5 }, () => ({ pv: ['e2e4'], cp: 20, depth: 10 })),
      })),
      focus: 'p0',
      bookText: ['', ...Array.from({ length: 10 }, () => 'x'.repeat(5000))],
    }
    const out = clampRequest(req)
    expect(out.positions).toHaveLength(COACH_LIMITS.positions)
    expect(out.positions[0].engine).toHaveLength(3)
    expect(out.bookText).toHaveLength(COACH_LIMITS.bookText)
    expect(out.bookText[0]).toHaveLength(COACH_LIMITS.bookTextChars)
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
