// SPDX-License-Identifier: GPL-3.0-or-later
// Taking a diagram off a page picture, with the letters and numbers printed around it (a to h,
// 1 to 8), and leaving the text that stands close to it.
//
// The labels are told from text by where they stand, not by reading them: one mark at the middle
// of (nearly) every square along a side of the board, in one straight row, with nothing between
// them. A line of text has letters between those places too. The server does the same around the
// diagram a lesson starts from (backend/app/pipeline/labels.py); keep the rules in step.
//
// Lengths are in squares of the board. `along` runs along a side, from 0 to 8; `away` is the
// distance from the board's edge.

type Box = [number, number, number, number] // x0, y0, x1, y1

/** The pixels of a canvas (or a part of it), as getImageData gives them. */
export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** How far from the board labels are looked for. */
export const REACH = 1.3
const SMALLEST = 0.1 // a label's height or width; smaller marks are dots and specks
const LARGEST = 0.75
const OFF_CENTRE = 0.3 // how far a label may stand from the middle of its square
const OUT_OF_LINE = 0.14 // letters with and without a stem have their middles at two heights
const SLOPE = 0.04 // per square, for a page scanned a little askew
const ENOUGH = 6 // labels in a row; one or two may be damaged or run into something else
const MARGIN = 0.03 // taken off around a label, for its soft edge

/** One connected piece of print beside the board: from a0 to a1 along, d0 to d1 away. */
export interface Mark {
  id: number
  a0: number
  a1: number
  d0: number
  d1: number
}

/** A row of labels: the pieces of print they are made of, and the places (a0, a1, d0, d1) where
 * a label must be that isn't a piece of its own (it touches the frame or a word). */
export interface LabelRow {
  count: number
  ids: Set<number>
  places: Box[]
}

const along = (m: Mark) => (m.a0 + m.a1) / 2
const away = (m: Mark) => (m.d0 + m.d1) / 2
const extent = (m: Mark) => Math.max(m.a1 - m.a0, m.d1 - m.d0)
const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b)
  return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2
}

/** A piece of a label whose print is broken: with it, the label is no larger than the others. */
const pieceOf = (m: Mark, label: Mark, wide: number, tall: number) =>
  Math.max(m.a0 - label.a1, label.a0 - m.a1, m.d0 - label.d1, label.d0 - m.d1) <= 0.06 &&
  Math.max(m.a1, label.a1) - Math.min(m.a0, label.a0) <= 1.2 * wide + 0.05 &&
  Math.max(m.d1, label.d1) - Math.min(m.d0, label.d0) <= 1.2 * tall + 0.05

/** The labels along one side among the marks there. `sideways`: a column of numbers left or
 * right of the board, where a line of text can end right beside it. */
export function labelRow(all: Mark[], sideways: boolean): LabelRow | null {
  const marks = all.filter((m) => extent(m) >= SMALLEST)
  const near = marks.filter((m) => {
    const a = along(m)
    return (
      extent(m) <= LARGEST &&
      a >= 0 &&
      a < 8 &&
      Math.abs((a % 1) - 0.5) <= OFF_CENTRE &&
      m.d1 <= REACH
    )
  })
  const square = (m: Mark) => Math.floor(along(m))
  let row = new Map<number, Mark>()
  let [start, slope] = [Infinity, 0]
  near.forEach((a, i) => {
    for (const b of near.slice(i + 1)) {
      const [ka, kb] = [square(a), square(b)]
      if (Math.abs(ka - kb) < 4) continue
      const s = (away(b) - away(a)) / (kb - ka)
      if (Math.abs(s) > SLOPE) continue
      const from = away(a) - s * ka
      const found = new Map<number, Mark>()
      const off = (m: Mark) => Math.abs(away(m) - from - s * square(m))
      for (const m of near) {
        const held = found.get(square(m))
        if (off(m) <= OUT_OF_LINE && (!held || off(m) < off(held))) found.set(square(m), m)
      }
      if (found.size < ENOUGH) continue
      if (found.size > row.size || (found.size === row.size && from < start))
        [row, start, slope] = [found, from, s]
    }
  })
  if (!row.size) return null
  const off = (m: Mark) => Math.abs(away(m) - start - slope * square(m))
  // A damaged label, or one drawn a little off the line.
  for (const m of near) if (!row.has(square(m)) && off(m) <= 2 * OUT_OF_LINE) row.set(square(m), m)
  const labels = [...row.values()]
  const tall = median(labels.map((m) => m.d1 - m.d0))
  const wide = median(labels.map((m) => m.a1 - m.a0))
  const ids = new Set<number>()
  let others = 0
  for (const m of all) {
    const label = row.get(square(m))
    if (label && (m === label || pieceOf(m, label, wide, tall))) ids.add(m.id)
    else if (
      extent(m) >= SMALLEST &&
      along(m) >= 0 &&
      along(m) < 8 &&
      off(m) <= Math.max(OUT_OF_LINE, tall / 2)
    )
      others++
  }
  if (4 * others > row.size) return null // a line of text
  if (sideways) {
    const ends = labels.filter((l) =>
      marks.some(
        (m) =>
          !ids.has(m.id) &&
          m.d0 - l.d1 >= -0.05 &&
          m.d0 - l.d1 < 0.4 * (l.a1 - l.a0) &&
          Math.min(m.a1, l.a1) > Math.max(m.a0, l.a0),
      ),
    ).length
    if (3 * ends > row.size) return null // the last letters of lines of text
  }
  const places: Box[] = []
  for (let k = 0; k < 8; k++) {
    if (row.has(k)) continue
    const [at, w, h] = [start + slope * k, wide / 2 + MARGIN, tall / 2 + MARGIN]
    places.push([k + 0.5 - w, k + 0.5 + w, Math.max(0, at - h), at + h])
  }
  return { count: row.size, ids, places }
}

function toGray({ data, width, height }: Pixels): Uint8Array {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++)
    gray[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2] + 0.5
  return gray
}

/** The usual brightness outside the board: the paper. */
function paperOutside(gray: Uint8Array, width: number, [x0, y0, x1, y1]: Box): number {
  const counts = new Uint32Array(256)
  let n = 0
  for (let y = 0, i = 0; i < gray.length; y++)
    for (let x = 0; x < width; x++, i++) {
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue
      counts[gray[i]]++
      n++
    }
  let level = 0
  for (let seen = counts[0]; seen < n / 2 && level < 255;) seen += counts[++level]
  return level
}

/** The board's own edges. A label or a line of text that nearly touches the frame can make the
 * box found for the board too large; the frame is the first unbroken line from outside. */
function frameBox(gray: Uint8Array, width: number, height: number, box: Box, paper: number): Box {
  const square = (box[2] - box[0] + box[3] - box[1]) / 16
  const dark = 0.55 * paper
  const gap = 0.12 * square
  /** Whether a line runs along the middle of the board at x (or y) = `at`, give or take 1 px. */
  const line = (upright: boolean, at: number) => {
    const [from, to] = upright
      ? [box[1] + square, box[3] - square]
      : [box[0] + square, box[2] - square]
    const size = upright ? width : height
    let blank = 0
    for (let p = Math.round(from); p < to; p++) {
      let ink = false
      for (let q = Math.max(0, at - 1); q <= Math.min(size - 1, at + 1) && !ink; q++)
        ink = gray[upright ? p * width + q : q * width + p] < dark
      blank = ink ? 0 : blank + 1
      if (blank > gap) return false
    }
    return true
  }
  const edge = (side: number) => {
    const upright = side % 2 === 0
    const inward = side < 2 ? 1 : -1
    for (let d = Math.round(-0.06 * square); d <= square; d++) {
      const at = Math.round(box[side]) + inward * d
      if (at >= 0 && at < (upright ? width : height) && line(upright, at))
        return side < 2 ? at : at + 1
    }
    return null
  }
  const seen = [edge(0), edge(1), edge(2), edge(3)]
  const own = box.map((at, side) => seen[side] ?? at) as Box
  const uneven = ([x0, y0, x1, y1]: Box) => Math.abs(x1 - x0 - (y1 - y0))
  if (uneven(own) > 0.15 * square) {
    // Too long one way, with a side there that isn't seen (a faint line): it is where the board
    // is square.
    const long = own[2] - own[0] > own[3] - own[1] ? 0 : 1
    const size = Math.min(own[2] - own[0], own[3] - own[1])
    if (seen[long] === null && seen[long + 2] !== null) own[long] = own[long + 2] - size
    if (seen[long] !== null && seen[long + 2] === null) own[long + 2] = own[long] + size
  }
  return uneven(own) <= Math.max(uneven(box), 0.15 * square) ? own : box
}

/** Darker than the page around it, which works on a page with a shadow over it too. The board
 * itself counts as paper. */
function inkAround(gray: Uint8Array, width: number, height: number, box: Box, paper: number) {
  const [x0, y0, x1, y1] = box
  const r = Math.max(1, Math.round((x1 - x0) / 16))
  const row = width + 1
  const sums = new Float64Array(row * (height + 1))
  for (let y = 0; y < height; y++) {
    const across = y >= y0 && y < y1
    let sum = 0
    for (let x = 0; x < width; x++) {
      sum += across && x >= x0 && x < x1 ? paper : gray[y * width + x]
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + sum
    }
  }
  const ink = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const across = y >= y0 && y < y1
    const top = Math.max(0, y - r)
    const bottom = Math.min(height, y + r + 1)
    for (let x = 0; x < width; x++) {
      if (across && x >= x0 && x < x1) continue
      const left = Math.max(0, x - r)
      const right = Math.min(width, x + r + 1)
      const sum =
        sums[bottom * row + right] -
        sums[top * row + right] -
        sums[bottom * row + left] +
        sums[top * row + left]
      if (gray[y * width + x] * (bottom - top) * (right - left) < 0.82 * sum) ink[y * width + x] = 1
    }
  }
  return ink
}

/** The connected pieces of ink outside `hole`: which piece each pixel belongs to (0 for none),
 * and the box of each piece. */
function pieces(ink: Uint8Array, width: number, height: number, [hx0, hy0, hx1, hy1]: Box) {
  const ids = new Int32Array(ink.length)
  const boxes: Box[] = [[0, 0, 0, 0]]
  const stack: number[] = []
  const take = (x: number, y: number, id: number) => {
    const i = y * width + x
    if (!ink[i] || ids[i] || (x >= hx0 && x < hx1 && y >= hy0 && y < hy1)) return false
    ids[i] = id
    stack.push(i)
    return true
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!ink[y * width + x] || !take(x, y, boxes.length)) continue
      const box: Box = [x, y, x + 1, y + 1]
      while (stack.length) {
        const i = stack.pop()!
        const px = i % width
        const py = (i - px) / width
        if (px < box[0]) box[0] = px
        if (px >= box[2]) box[2] = px + 1
        if (py >= box[3]) box[3] = py + 1
        for (let ny = Math.max(0, py - 1); ny <= Math.min(height - 1, py + 1); ny++)
          for (let nx = Math.max(0, px - 1); nx <= Math.min(width - 1, px + 1); nx++)
            take(nx, ny, boxes.length)
      }
      boxes.push(box)
    }
  return { ids, boxes }
}

const SIDES = ['below', 'above', 'left', 'right'] as const
type Side = (typeof SIDES)[number]

/**
 * Paint a diagram white, with the letters and numbers around it. `box` is the board in `px`,
 * and `pad` how much around it goes too (what is left of its frame). Text that reaches into the
 * pad stays.
 */
export function eraseBoard(px: Pixels, box: Box, pad: number): void {
  const { data, width, height } = px
  const gray = toGray(px)
  const paper = paperOutside(gray, width, box)
  const board = frameBox(gray, width, height, box, paper)
  const [x0, y0, x1, y1] = board
  const [w, h] = [(x1 - x0) / 8, (y1 - y0) / 8]
  const wider = (by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by]
  const ink = inkAround(gray, width, height, wider(pad / 4), paper)

  type Pieces = ReturnType<typeof pieces>
  const found = new Map<Side, { row: LabelRow; print: Pieces }>()
  let print: Pieces | undefined
  // What is left of the frame can touch the labels: look a little further out as well.
  for (const rim of [pad / 4, pad / 2, pad]) {
    const seen = pieces(ink, width, height, wider(rim))
    print ??= seen
    for (const side of SIDES) {
      const marks: Mark[] = []
      seen.boxes.forEach(([bx0, by0, bx1, by1], id) => {
        if (!id) return
        const [ax0, ax1] = [(bx0 - x0) / w, (bx1 - x0) / w]
        const [ay0, ay1] = [(by0 - y0) / h, (by1 - y0) / h]
        const [a0, a1, d0, d1] = {
          below: [ax0, ax1, ay0 - 8, ay1 - 8],
          above: [ax0, ax1, -ay1, -ay0],
          left: [ay0, ay1, -ax1, -ax0],
          right: [ay0, ay1, ax0 - 8, ax1 - 8],
        }[side]
        if (d0 >= 0 && d0 < REACH) marks.push({ id, a0, a1, d0, d1 })
      })
      const row = labelRow(marks, side === 'left' || side === 'right')
      if (row && row.count > (found.get(side)?.row.count ?? 0))
        found.set(side, { row, print: seen })
    }
  }

  const white = (i: number) => {
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = 255
  }
  const each = ([bx0, by0, bx1, by1]: Box, visit: (i: number) => void) => {
    for (let y = Math.max(0, Math.floor(by0)); y < Math.min(height, Math.ceil(by1)); y++)
      for (let x = Math.max(0, Math.floor(bx0)); x < Math.min(width, Math.ceil(bx1)); x++)
        visit(y * width + x)
  }
  const isLabel = new Uint8Array(width * height)
  const margin = Math.max(1, Math.round(MARGIN * w))
  for (const [side, { row, print: seen }] of found) {
    const { ids, boxes } = seen
    const speck = SMALLEST * w
    const goes = boxes.map(
      (b, id) => row.ids.has(id) || Math.max(b[2] - b[0], b[3] - b[1]) < speck || !id,
    )
    for (const id of row.ids) {
      const [bx0, by0, bx1, by1] = boxes[id]
      each([bx0 - margin, by0 - margin, bx1 + margin, by1 + margin], (i) => {
        if (goes[ids[i]]) isLabel[i] = 1
      })
    }
    for (const [a0, a1, d0, d1] of row.places)
      each(
        {
          below: [x0 + a0 * w, y1 + d0 * h, x0 + a1 * w, y1 + d1 * h] as Box,
          above: [x0 + a0 * w, y0 - d1 * h, x0 + a1 * w, y0 - d0 * h] as Box,
          left: [x0 - d1 * w, y0 + a0 * h, x0 - d0 * w, y0 + a1 * h] as Box,
          right: [x1 + d0 * w, y0 + a0 * h, x1 + d1 * w, y0 + a1 * h] as Box,
        }[side],
        (i) => (isLabel[i] = 1),
      )
  }
  for (let i = 0; i < isLabel.length; i++) if (isLabel[i]) white(i)
  // Around the board: what is left of the frame goes, a letter that reaches in stays.
  const [px0, py0, px1, py1] = wider(pad)
  const reaches = print!.boxes.map(
    ([bx0, by0, bx1, by1]) =>
      (bx0 < px0 || by0 < py0 || bx1 > px1 || by1 > py1) && bx1 - bx0 <= w && by1 - by0 <= h,
  )
  const { ids } = print!
  each(wider(pad), (i) => {
    if (!ids[i] || !reaches[ids[i]]) white(i)
  })
}

/** A run of a page's own text, as far as telling labels apart needs. */
interface Run {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
}

/** The letters and numbers around the diagram at `box` among the runs of a page's own text. */
export function labelRuns<R extends Run>(runs: R[], box: Box): Set<R> {
  const [x0, y0, x1, y1] = box
  const [w, h] = [(x1 - x0) / 8, (y1 - y0) / 8]
  const cx = (r: R) => (r.x0 + r.x1) / 2
  const cy = (r: R) => (r.y0 + r.y1) / 2
  const labels = new Set<R>()
  const within = (v: number, from: number, to: number) => v > from && v < to

  const letters = runs.filter(
    (r) => /^\s*[a-h](?:\s*[a-h])*\s*$/.test(r.text) && within(cx(r), x0, x1),
  )
  for (const [from, to] of [
    [y0 - REACH * h, y0 + OFF_CENTRE * h],
    [y1 - OFF_CENTRE * h, y1 + REACH * h],
  ])
    for (const first of letters.filter((r) => within(cy(r), from, to))) {
      const line = letters.filter((r) => Math.abs(cy(r) - cy(first)) < 0.2 * h)
      const text = line.sort((a, b) => a.x0 - b.x0).map((r) => r.text.replace(/\s/g, ''))
      if (/^(?:abcdefgh|hgfedcba)$/.test(text.join(''))) line.forEach((r) => labels.add(r))
    }

  const numbers = runs.filter((r) => /^\s*[1-8]\s*$/.test(r.text))
  for (const [from, to] of [
    [x0 - REACH * w, x0 + OFF_CENTRE * w],
    [x1 - OFF_CENTRE * w, x1 + REACH * w],
  ])
    for (const whiteBelow of [true, false]) {
      const column = Array.from({ length: 8 }, (_, k) =>
        numbers.find(
          (r) =>
            Number(r.text) === (whiteBelow ? 8 - k : k + 1) &&
            within(cx(r), from, to) &&
            Math.abs(cy(r) - y0 - (k + 0.5) * h) < 0.4 * h,
        ),
      )
      const all = column.filter((r) => r !== undefined)
      if (all.length === 8) all.forEach((r) => labels.add(r))
    }
  return labels
}
