// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from 'vitest'
import type { BookRegion } from './books'
import type { PageTextLayer } from './pdf'
import { puzzleLines, readPuzzle } from './puzzleStart'

const run = (text: string, x0: number, y0: number, x1: number, y1: number) => ({
  text,
  x0,
  y0,
  x1,
  y1,
  size: y1 - y0,
  bold: false,
  font: '',
})

// Puzzle 1 of the e2e sample book: its number over the board, the task and answer under it.
const layer = {
  width: 595,
  height: 842,
  runs: [
    run('1', 0.254, 0.115, 0.266, 0.131),
    run('8', 0.106, 0.15, 0.114, 0.16),
    run('White to play', 0.202, 0.352, 0.319, 0.366),
    run('1.Rd8#', 0.228, 0.373, 0.293, 0.387),
  ],
} as unknown as PageTextLayer
const region = {
  parts: [{ page: 1, box: [0.1042, 0.1117, 0.4166, 0.3967] }],
  boardBox: [0.1176, 0.1425, 0.4032, 0.3445],
} as unknown as BookRegion

describe('puzzleLines', () => {
  test('a lone number over the board is kept, a rank label beside it is not', () => {
    expect(puzzleLines(layer, region)).toEqual({
      above: ['1'],
      below: ['White to play', '1.Rd8#'],
    })
  })

  test('reads the number, task and answer', () => {
    expect(readPuzzle(layer, region, {})).toMatchObject({
      number: '1',
      answer: '1.Rd8#',
      side: 'w',
    })
  })
})
