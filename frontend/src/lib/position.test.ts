// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { describeMove, isPromotion, legalDests, playUci } from './position'

const START = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'

describe('position helpers', () => {
  it('lists legal destinations', () => {
    expect(legalDests(START).get('d7')).toContain('e7')
    expect(legalDests(START).has('h5')).toBe(false) // White is not to move
  })

  it('plays UCI moves', () => {
    expect(playUci(START, 'd7e7')?.san).toBe('Ke7')
    expect(playUci(START, 'd7d1')).toBeNull()
  })

  it('detects promotions', () => {
    expect(isPromotion('8/6P1/8/8/8/8/k7/K7 w - - 0 1', 'g7', 'g8')).toBe(true)
    expect(isPromotion(START, 'd7', 'e7')).toBe(false)
  })

  it('describes moves for screen readers', () => {
    expect(describeMove('Ke7', 'black')).toBe('Black king to e7')
    expect(describeMove('Bxf7+', 'black')).toBe('Black bishop takes on f7, check')
    expect(describeMove('g8=Q', 'white')).toBe('White pawn to g8, promotes to queen')
    expect(describeMove('O-O', 'white')).toBe('White castles kingside')
  })
})
