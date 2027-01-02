// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import {
  answerLine,
  answerSide,
  answersFromLines,
  asGood,
  forMover,
  fromSquare,
  plainMoves,
  puzzleNumber,
  readTask,
} from './puzzles'

// Black: Kf6, rooks d8 and h4. White: Kg1, pawns f2, g3, h2. Black to move.
const ROOKS = '3r4/8/5k2/8/7r/6P1/5P1P/6K1 b - - 0 30'
// White: Kg1, Rd1; Black: Kg8, pawns f7 g7 h7. A back-rank mate in one.
const BACK_RANK = '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1'

describe('readTask', () => {
  it('reads who moves and a mate in n', () => {
    expect(readTask(['White to play and mate in two moves.'])).toEqual({
      text: 'White to play and mate in two moves',
      side: 'w',
      mateIn: 2,
    })
    expect(readTask(['Black wins'])).toMatchObject({ side: 'b', mateIn: null })
    expect(readTask(['Mate in 3'])).toMatchObject({ side: null, mateIn: 3 })
  })
  it('reads "1.?" and "1...?" under a diagram', () => {
    expect(readTask(['1.?']).side).toBe('w')
    expect(readTask(['1...?']).side).toBe('b')
  })
  it('finds nothing in other text', () => {
    expect(readTask(['Smith – Jones, London 1900'])).toEqual({
      text: null,
      side: null,
      mateIn: null,
    })
  })
})

describe('puzzleNumber', () => {
  it('reads plain, labelled and roman numbers over the diagram', () => {
    expect(puzzleNumber(['12'])).toBe('12')
    expect(puzzleNumber(['No. 7'])).toBe('7')
    expect(puzzleNumber(['(31)'])).toBe('31')
    expect(puzzleNumber(['PROBLEM XII.'])).toBe('12')
    // The number and the top of a board drawn in a chess font, on one line.
    expect(puzzleNumber(['5 1222222223'])).toBe('5')
  })
  it('takes no move number for the puzzle’s', () => {
    expect(puzzleNumber(['12.Qh7+ Kxh7'])).toBeNull()
  })
})

describe('plainMoves and answerSide', () => {
  it('turns chess-font figurines into letters', () => {
    expect(plainMoves('30...¦xh2†! 31.¢xh2 ¦h8‡')).toBe('30...Rxh2+! 31.Kxh2 Rh8#')
  })
  it('tells the side from how the first move is numbered', () => {
    expect(answerSide('30...¦xh2†! 31.¢xh2')).toBe('b')
    expect(answerSide('The key is 1.Rd8 mate')).toBe('w')
    expect(answerSide('no moves here')).toBeNull()
  })
})

describe('answerLine', () => {
  it('reads the moves from the first legal one, in a chess font too', () => {
    expect(answerLine(ROOKS, '30...¦xh2†! 31.¢xh2 ¦h8 mate Black would have lost')).toEqual({
      moves: ['Rxh2', 'Kxh2', 'Rh8+'],
      side: 'b',
    })
  })
  it('stops where words go on', () => {
    expect(
      answerLine(BACK_RANK, 'The key is 1.Rd8#! and that is all. 2.Rd1 is wrong')?.moves,
    ).toEqual(['Rd8#'])
  })
  it('says when the moves fit only the other side', () => {
    expect(answerLine(ROOKS.replace(' b ', ' w '), '30...Rxh2+ 31.Kxh2')?.side).toBe('b')
  })
  it('gives null when no move fits', () => {
    expect(answerLine(BACK_RANK, 'Qh7+ Kxh7')).toBeNull()
  })
})

describe('answersFromLines', () => {
  it('reads "(n)" answers, several to a line', () => {
    expect(
      answersFromLines(['Solutions', '(1) 1. Qxf7+ *', '(2) 1. Rd8# * (3) 1. Nf7+ *']),
    ).toEqual({
      '1': '1. Qxf7+ *',
      '2': '1. Rd8# *',
      '3': '1. Nf7+ *',
    })
  })
  it('reads "n." answers under a heading of the game, with the lines under them', () => {
    const lines = [
      '1. Smith – Jones, London (6) 1900',
      '30...Rxh2+! 31.Kxh2 Rh8 mate',
      '2. Brown – Green, Paris 1901',
      '18.Rf8+! Bxf8',
      '19.d6+ and wins.',
    ]
    expect(answersFromLines(lines)).toEqual({
      '1': 'Smith – Jones, London (6) 1900 30...Rxh2+! 31.Kxh2 Rh8 mate',
      '2': 'Brown – Green, Paris 1901 18.Rf8+! Bxf8 19.d6+ and wins.',
    })
  })
  it('keeps move numbers inside an answer', () => {
    expect(answersFromLines(['4. 1.Qh5 g6', '2. Qxe5'])).toEqual({ '4': '1.Qh5 g6 2. Qxe5' })
  })
})

describe('asGood', () => {
  it('takes a mate as fast, or faster', () => {
    expect(asGood({ mate: 2 }, { mate: 2 })).toBe(true)
    expect(asGood({ mate: 2 }, { mate: 1 })).toBe(true)
    expect(asGood({ mate: 2 }, { mate: 4 })).toBe(false)
    expect(asGood({ mate: 2 }, { cp: 900 })).toBe(false)
  })
  it('takes a move close to the best, and keeps a win a win', () => {
    expect(asGood({ cp: 40 }, { cp: 0 })).toBe(true)
    expect(asGood({ cp: 40 }, { cp: -60 })).toBe(false)
    expect(asGood({ cp: 600 }, { cp: 480 })).toBe(true)
    expect(asGood({ cp: 600 }, { cp: 120 })).toBe(false)
    expect(asGood({ cp: 300 }, { mate: 5 })).toBe(true)
  })
  it('turns White’s scores to the mover’s', () => {
    expect(forMover({ cp: 150 }, 'b')).toEqual({ cp: -150 })
    expect(forMover({ mate: -3 }, 'b')).toEqual({ mate: 3 })
  })
})

describe('fromSquare', () => {
  it('gives the square of the piece to move', () => {
    expect(fromSquare(BACK_RANK, 'Rd8#')).toBe('d1')
    expect(fromSquare(BACK_RANK, 'Qh7')).toBeNull()
  })
})
