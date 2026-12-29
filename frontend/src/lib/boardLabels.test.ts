// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { eraseBoard, labelRow, labelRuns, type Mark, type Pixels } from './boardLabels'

type Box = [number, number, number, number]

/** A white picture that boxes can be drawn on. */
function paper(width: number, height: number) {
  const px: Pixels = { data: new Uint8ClampedArray(4 * width * height).fill(255), width, height }
  const draw = ([x0, y0, x1, y1]: Box, level = 0) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++)
        px.data.fill(level, 4 * (y * width + x), 4 * (y * width + x) + 3)
  }
  const dark = ([x0, y0, x1, y1]: Box) => {
    let n = 0
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) if (px.data[4 * (y * width + x)] < 128) n++
    return n
  }
  return { px, draw, dark }
}

const SQ = 40
const BOARD: Box = [100, 120, 100 + 8 * SQ, 120 + 8 * SQ]
const [X0, Y0, X1, Y1] = BOARD
const ALL: Box = [0, 0, 520, 560]

/** A board with a frame, labels on `sides`, and a line of letters `near` px above and below it
 * (or its labels). */
function page(sides: string, near = 6) {
  const p = paper(520, 560)
  p.draw(BOARD)
  p.draw([X0 + 2, Y0 + 2, X1 - 2, Y1 - 2], 255)
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) {
      const [x, y] = [X0 + f * SQ, Y0 + r * SQ]
      if ((r + f) % 2) p.draw([x + 2, y + 2, x + SQ - 2, y + SQ - 2], 160)
    }
  const labels: Box[] = []
  for (let k = 0; k < 8; k++) {
    const [x, y] = [X0 + k * SQ + 15, Y0 + k * SQ + 13]
    if (sides.includes('b')) labels.push([x, Y1 + 6, x + 10, Y1 + 20])
    if (sides.includes('t')) labels.push([x, Y0 - 20, x + 10, Y0 - 6])
    if (sides.includes('l')) labels.push([X0 - 16, y, X0 - 6, y + 14])
    if (sides.includes('r')) labels.push([X1 + 6, y, X1 + 16, y + 14])
  }
  const above = Y0 - (sides.includes('t') ? 20 : 0) - near
  const below = Y1 + (sides.includes('b') ? 20 : 0) + near
  const text: Box[] = []
  for (let x = 40; x < 480; x += x % 5 ? 14 : 22)
    text.push([x, above - 18, x + 10, above], [x, below, x + 10, below + 18])
  ;[...labels, ...text].forEach((b) => p.draw(b))
  return { ...p, text }
}

const inked = (p: ReturnType<typeof page>) => p.text.reduce((n, b) => n + p.dark(b), 0)

describe('a diagram taken off a page', () => {
  for (const sides of ['', 'b', 'l', 'bl', 'br', 'tblr'])
    it(`goes with its labels (${sides || 'none'}), and the text stays`, () => {
      const p = page(sides)
      const before = inked(p)
      eraseBoard(p.px, BOARD, 4)
      expect(inked(p)).toBe(before)
      expect(p.dark(ALL)).toBe(before) // nothing else is left
    })

  it('keeps text that reaches into the rim around the board', () => {
    const p = page('l', 3)
    const before = inked(p)
    eraseBoard(p.px, BOARD, 6)
    expect(inked(p)).toBe(before)
  })

  it('is found again when its box takes in a label', () => {
    const p = page('bl')
    const before = inked(p)
    eraseBoard(p.px, [X0 - 16, Y0, X1, Y1 + 20], 4)
    expect(p.dark(ALL)).toBe(before)
  })

  it('goes on a page scanned askew, with its labels', () => {
    const p = page('bl', 30)
    // Each column 1 px lower than the one 40 px before it.
    const { data, width, height } = p.px
    const askew = new Uint8ClampedArray(data.length).fill(255)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const from = y - Math.floor(x / 40)
        if (from >= 0)
          askew.set(
            data.subarray(4 * (from * width + x), 4 * (from * width + x) + 4),
            4 * (y * width + x),
          )
      }
    data.set(askew)
    eraseBoard(p.px, [X0, Y0 + 2, X1, Y1 + 11], 4)
    expect(p.dark([60, 104, 480, 480])).toBe(0)
  })
})

describe('a row of labels', () => {
  const marks = (places: [number, number][], width = 0.25): Mark[] =>
    places.map(([a, d], i) => ({
      id: i + 1,
      a0: a - width / 2,
      a1: a + width / 2,
      d0: d - 0.15,
      d1: d + 0.15,
    }))
  const labels = Array.from({ length: 8 }, (_, k): [number, number] => [k + 0.5, 0.4])

  it('is one mark at each square', () => {
    expect(labelRow(marks(labels), false)).toMatchObject({ count: 8, places: [] })
  })

  it('may miss one, which is taken off where it must be', () => {
    const row = labelRow(marks(labels.filter(([a]) => a !== 3.5)), false)
    expect(row?.count).toBe(7)
    expect(row?.places).toHaveLength(1)
    expect(row!.places[0][0]).toBeLessThan(3.4)
    expect(row!.places[0][1]).toBeGreaterThan(3.6)
  })

  it('is not a line of text, nor the ends of lines beside the board', () => {
    const line = Array.from({ length: 26 }, (_, k): [number, number] => [0.3 * k + 0.1, 0.4])
    expect(labelRow(marks(line), false)).toBeNull()
    const ends = labels.flatMap(([a]) => [0.4, 0.7, 1].map((d): [number, number] => [a, d]))
    expect(labelRow(marks(ends, 0.3), true)).toBeNull()
    expect(labelRow(marks(labels.slice(0, 4)), false)).toBeNull()
  })
})

describe('labels in a page’s own text', () => {
  const box: Box = [0.2, 0.2, 0.6, 0.6] // squares of 0.05
  const run = (text: string, x: number, y: number) => ({
    text,
    x0: x - 0.005 * text.length,
    x1: x + 0.005 * text.length,
    y0: y - 0.008,
    y1: y + 0.008,
  })
  const files = [...'abcdefgh'].map((c, k) => run(c, 0.225 + 0.05 * k, 0.62))
  const ranks = [...'87654321'].map((c, k) => run(c, 0.18, 0.225 + 0.05 * k))

  it('are found one by one, or as one run', () => {
    expect(labelRuns([...files, ...ranks], box).size).toBe(16)
    expect(labelRuns([run('a b c d e f g h', 0.4, 0.62)], box).size).toBe(1)
    const turned = [...'12345678'].map((c, k) => run(c, 0.62, 0.225 + 0.05 * k))
    expect(labelRuns(turned, box).size).toBe(8)
  })

  it('are not the words and numbers of the text', () => {
    const text = [run('a', 0.3, 0.64), run('8', 0.18, 0.225), run('b5 (D)', 0.4, 0.18)]
    expect(labelRuns(text, box).size).toBe(0)
    expect(labelRuns([...text, ...files, ...ranks], box).size).toBe(16)
  })
})
