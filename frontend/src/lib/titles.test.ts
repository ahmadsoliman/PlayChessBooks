// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { PageRun, PageTextLayer } from './pdf'
import {
  isAlike,
  kindOf,
  lineAt,
  linesOf,
  lineTop,
  similarTitles,
  startsAtMove1,
  titleTop,
  type TextLine,
} from './titles'

const SIZE = 0.015
const run = (text: string, x0: number, y0: number, more: Partial<PageRun> = {}): PageRun => {
  const size = more.size ?? SIZE
  return {
    text,
    x0,
    y0,
    x1: x0 + text.length * 0.6 * size,
    y1: y0 + size,
    size,
    font: 'f',
    bold: false,
    fontId: 'body',
    ...more,
  }
}
/** A line centred on the page. */
const centred = (text: string, y: number, more: Partial<PageRun> = {}) =>
  run(text, 0.5 - (text.length * 0.6 * (more.size ?? SIZE)) / 2, y, more)
const NOTE = 'A line of notes to the game before it, as wide as the page of this book is.'
const notes = (y: number, n: number) =>
  Array.from({ length: n }, (_, i) => run(NOTE, 0.16, y + i * 0.02))
const layer = (runs: PageRun[]): PageTextLayer => ({ runs, width: 600, height: 600 })
const page = (...titles: string[]) =>
  linesOf(
    layer([
      ...notes(0.1, 4),
      ...titles.map((t, i) => centred(t, 0.25 + i * 0.02)),
      run('1.e4 e5 2.Nf3 Nc6', 0.16, 0.32),
      ...notes(0.34, 10),
    ]),
  )
const like = (lines: TextLine[], text: string) => lines.find((l) => l.text === text)!

describe('a page’s lines', () => {
  it('join the runs at one height and keep two columns apart', () => {
    const lines = linesOf(
      layer([run('right column', 0.6, 0.2), run('1.', 0.1, 0.2), run('e4', 0.13, 0.201)]),
    )
    expect(lines.map((l) => l.text)).toEqual(['1. e4', 'right column'])
  })

  it('the line at a point, and the first line of its title', () => {
    const lines = page('Game 12', 'Smith - Jones')
    expect(lineAt(lines, 0.5, 0.277)?.text).toBe('Smith - Jones')
    expect(lineAt(lines, 0.5, 0.7)).toBeNull()
    expect(titleTop(like(lines, 'Smith - Jones'), lines).text).toBe('Game 12')
    // A line of the notes is where the reader said, not the paragraph's first.
    const note = lineAt(lines, 0.5, 0.38)!
    expect(titleTop(note, lines)).toBe(note)
  })
})

describe('titles like the one the reader showed', () => {
  const from = page('Game 12', 'Smith - Jones')
  const kind = kindOf(like(from, 'Game 12'), from)

  it('have the same label, or two players, or the same look', () => {
    expect(kind).toMatchObject({ label: 'game', centred: true })
    const other = page('Game 13', 'Brown - Green')
    expect(isAlike(like(other, 'Game 13'), other, kind)).toBe(true)
    expect(isAlike(like(other, 'Brown - Green'), other, kind)).toBe(false)
    const players = kindOf(like(from, 'Smith - Jones'), from)
    expect(isAlike(like(other, 'Brown - Green'), other, players)).toBe(true)
    expect(isAlike(like(other, NOTE), other, players)).toBe(false)
    expect(isAlike(like(other, '1.e4 e5 2.Nf3 Nc6'), other, players)).toBe(false)
  })

  it('a heading in a larger font is known by its font', () => {
    const big = (text: string, fontId = 'title') =>
      linesOf(layer([centred(text, 0.1, { size: 0.024, fontId }), ...notes(0.2, 12)]))
    const shown = big('The Lost Bishop')
    const look = kindOf(shown[0], shown)
    const [same, not] = [big('A Quiet Move'), big('A Quiet Move', 'other')]
    expect(isAlike(same[0], same, look)).toBe(true)
    expect(isAlike(not[0], not, look)).toBe(false)
  })

  it('plain text is like nothing else', () => {
    const plain = kindOf(like(from, NOTE), from)
    expect(from.filter((l) => l.text === NOTE).some((l) => isAlike(l, from, plain))).toBe(false)
  })

  it('are found all over the book, without running heads and the title itself', async () => {
    const head = centred('Game of the Year 3', 0.03)
    const pages: Record<number, TextLine[]> = {
      1: from,
      2: page('Game 13', 'Brown - Green'),
      3: page(),
      4: page('Game 14', 'Black - White'),
      5: page('Match 3', 'Brown - Green'),
    }
    for (const p of [6, 7, 8, 9, 10]) pages[p] = linesOf(layer([head, ...notes(0.1, 9)]))
    const find = (line: TextLine) =>
      similarTitles(
        { page: 1, line, lines: from },
        10,
        async (p) => pages[p],
        () => false,
      )
    const found = await find(like(from, 'Game 12'))
    expect(found!.map((t) => [t.page, t.line.text])).toEqual([
      [2, 'Game 13'],
      [4, 'Game 14'],
    ])
    // From the players' names: where each title starts, whatever stands above the names.
    const byNames = await find(like(from, 'Smith - Jones'))
    expect(byNames!.map((t) => [t.page, t.line.text])).toContainEqual([5, 'Match 3'])
  })

  it('the search stops when the reader goes on', async () => {
    const line = like(from, 'Game 12')
    const none = await similarTitles(
      { page: 1, line, lines: from },
      9,
      async () => from,
      () => true,
    )
    expect(none).toBeNull()
  })
})

describe('a game from move 1', () => {
  const parts = [{ page: 3, box: [0.1, 0.1, 0.95, 0.9] as [number, number, number, number] }]
  const text = (...lines: string[]) =>
    new Map([[3, layer(lines.map((t, i) => run(t, 0.16, 0.15 + i * 0.05)))]])
  const board = (y: number) => [
    { page: 3, box: [0.3, y, 0.7, y + 0.2] as [number, number, number, number] },
  ]

  it('is known by its first move, before any diagram', () => {
    expect(startsAtMove1(text('Game 12', '1.e4 e5'), parts, [])).toBe(true)
    expect(startsAtMove1(text('Game 12', '1. P—K4 P—K4'), parts, board(0.4))).toBe(true)
    expect(startsAtMove1(text('Game 12', '23.Nf5 Kh8', '1.e4 is best'), parts, [])).toBe(false)
    expect(startsAtMove1(text('Game 12', 'White is better.'), parts, [])).toBe(false)
    // The moves come after a diagram: the diagram is where it starts.
    expect(startsAtMove1(text('Game 12', '1.e4 e5'), parts, board(0.18))).toBe(false)
  })
})

describe('the top of a printed line', () => {
  it('is found from the ink of each row', () => {
    const ink = [0, 0, 5, 5, 0, 5, 0, 0, 0, 7, 7, 7, 0, 0]
    expect(lineTop(ink, 10)).toBe(9) // in the second line
    expect(lineTop(ink, 7)).toBe(9) // between the two: the one below
    expect(lineTop(ink, 5)).toBe(2) // a gap of one row is inside a letter
    expect(lineTop([0, 0, 0], 1)).toBe(2) // no ink: as far as it was looked
  })
})
