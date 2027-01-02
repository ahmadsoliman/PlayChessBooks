// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { looksScanned, regionText, sideFromText, type PageRun, type PageTextLayer } from './pdf'

const run = (text: string, x0: number, y0: number, bold = false): PageRun => ({
  text,
  x0,
  y0,
  x1: x0 + 0.2,
  y1: y0 + 0.02,
  size: 0.02,
  font: bold ? 'Times-Bold' : 'Times-Roman',
  bold,
})

describe('region text', () => {
  const page3: PageTextLayer = {
    width: 500,
    height: 800,
    runs: [
      { ...run('39d', 0.05, 0.12), x1: 0.1 }, // the label beside the diagram
      run('Bacrot – Chabanon', 0.3, 0.42, true),
      run('1 Ne2', 0.1, 0.5, true),
      run('Next lesson', 0.1, 0.9),
    ],
  }
  const page4: PageTextLayer = { width: 500, height: 800, runs: [run('and wins.', 0.1, 0.06)] }
  const pages = new Map([
    [3, page3],
    [4, page4],
  ])
  const parts = [
    { page: 3, box: [0, 0.1, 1, 0.8] as [number, number, number, number] },
    { page: 4, box: [0, 0.05, 1, 0.1] as [number, number, number, number] },
  ]

  it('keeps the text below the diagram and in the continuation, in page points', () => {
    const text = regionText(pages, parts, [0.3, 0.1, 0.7, 0.4])
    expect(text.map((t) => [t.text, t.part])).toEqual([
      ['Bacrot – Chabanon', 0],
      ['1 Ne2', 0],
      ['and wins.', 1],
    ])
    expect(text[1]).toMatchObject({ x0: 50, y0: 400, size: 16, bold: true })
  })

  it('keeps everything inside a border the user drew', () => {
    expect(regionText(pages, parts.slice(0, 1), null).map((t) => t.text)).toContain('39d')
  })

  it('leaves out what is printed around a diagram inside the game', () => {
    const inside = [{ page: 3, box: [0, 0.45, 1, 0.6] as [number, number, number, number] }]
    expect(regionText(pages, parts, null, inside).map((t) => t.text)).toEqual([
      '39d',
      'Bacrot – Chabanon',
      'and wins.',
    ])
  })

  it('leaves out the letters and numbers around such a diagram, not the text beside them', () => {
    const at = (text: string, x: number, y: number): PageRun => ({
      ...run(text, x, y),
      x0: x - 0.01,
      x1: x + 0.01,
      y0: y - 0.01,
      y1: y + 0.01,
    })
    const layer: PageTextLayer = {
      width: 500,
      height: 800,
      runs: [
        at('8 … b5', 0.4, 0.18),
        ...[...'87654321'].map((c, k) => at(c, 0.28, 0.225 + 0.05 * k)),
        ...[...'abcdefgh'].map((c, k) => at(c, 0.325 + 0.05 * k, 0.62)),
        at('9 e4', 0.4, 0.66),
      ],
    }
    const whole = [{ page: 3, box: [0, 0, 1, 1] as [number, number, number, number] }]
    const board = [{ page: 3, box: [0.3, 0.2, 0.7, 0.6] as [number, number, number, number] }]
    const text = regionText(new Map([[3, layer]]), whole, null, board)
    expect(text.map((t) => t.text)).toEqual(['8 … b5', '9 e4'])
  })

  it('keeps the text beside the diagram, before the text below it', () => {
    const at = (text: string, x0: number, x1: number, y: number): PageRun => ({
      ...run(text, x0, y),
      x1,
    })
    const layer: PageTextLayer = {
      width: 500,
      height: 800,
      runs: [
        at('Diagram 1', 0.1, 0.2, 0.06), // over the board
        at('A heading', 0.6, 0.75, 0.06),
        ...[...'87654321'].map((c, k) => at(c, 0.06, 0.07, 0.11 + 0.0375 * k)),
        at('1.', 0.5, 0.52, 0.15),
        at('Nf6+', 0.52, 0.58, 0.15),
        at('and Black has to take the knight', 0.58, 0.95, 0.15),
        at('with the queen.', 0.5, 0.65, 0.41), // the same column, a little lower
        at('The next page shows more.', 0.1, 0.9, 0.5),
        at('A last line.', 0.5, 0.7, 0.55),
      ],
    }
    const whole = [{ page: 3, box: [0, 0, 1, 1] as [number, number, number, number] }]
    const more = { page: 4, box: [0, 0, 1, 1] as [number, number, number, number] }
    const text = regionText(
      new Map([
        [3, layer],
        [4, page4],
      ]),
      [...whole, more],
      [0.1, 0.1, 0.45, 0.4],
    )
    expect(text.map((t) => [t.text, t.part])).toEqual([
      ['A heading', 0],
      ['1.', 0],
      ['Nf6+', 0],
      ['and Black has to take the knight', 0],
      ['with the queen.', 0],
      ['The next page shows more.', 1],
      ['A last line.', 1],
      ['and wins.', 2],
    ])
  })

  it('a scan has (almost) no text layer', () => {
    expect(looksScanned([run('12', 0, 0)])).toBe(true)
    expect(looksScanned(page3.runs.concat(page3.runs, page3.runs))).toBe(false)
  })
})

describe('side marker', () => {
  it('is a lone W or B beside the top half of the diagram', () => {
    const board: [number, number, number, number] = [0.3, 0.1, 0.7, 0.4]
    const layer = (text: string, x: number, y: number): PageTextLayer => ({
      width: 500,
      height: 800,
      runs: [{ ...run(text, x, y), x1: x + 0.02 }],
    })
    expect(sideFromText(layer('B', 0.2, 0.15), board)).toBe('b')
    expect(sideFromText(layer('W', 0.72, 0.12), board)).toBe('w')
    expect(sideFromText(layer('B', 0.2, 0.35), board)).toBeUndefined() // bottom half
    expect(sideFromText(layer('Black', 0.2, 0.15), board)).toBeUndefined()
    expect(sideFromText(layer('B', 0.2, 0.15), null)).toBeUndefined()
  })

  const under = (...lines: string[]): PageTextLayer => ({
    width: 500,
    height: 800,
    runs: lines.map((text, i) => run(text, 0.35, 0.41 + 0.03 * i)),
  })
  const board: [number, number, number, number] = [0.3, 0.1, 0.7, 0.4]

  it('is named at the end of the caption under the diagram', () => {
    expect(sideFromText(under('a b c d e f g h', 'Diagram 9 · Black to move'), board)).toBe('b')
    expect(sideFromText(under('After 12…b6, White', 'to move.', 'A quiet plan.'), board)).toBe('w')
    expect(sideFromText(under('White to play and win'), board)).toBe('w')
  })

  it('is not taken from the text of the lesson', () => {
    expect(sideFromText(under('It is hard for White to move the rook.'), board)).toBeUndefined()
    expect(
      sideFromText(under('One', 'Two', 'Three', 'Four', 'White to move'), board),
    ).toBeUndefined()
    expect(sideFromText(under('Diagram 9'), board)).toBeUndefined()
  })
})
