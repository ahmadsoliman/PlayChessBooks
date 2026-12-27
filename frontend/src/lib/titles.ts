// SPDX-License-Identifier: GPL-3.0-or-later
// A book's titles, from its own text, for the lessons a reader starts by hand (PRD §24.3): the
// line the reader pointed at, and the lines like it on other pages. The rules that find titles
// without any help are the server's (backend/app/pipeline/titles.py).
import type { PageRun, PageTextLayer, RegionPart } from './pdf'

/** A line of a page's text, in page fractions. */
export interface TextLine {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  size: number
  bold: boolean
  fontId?: string
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

/** The page's text in lines, top to bottom. Text at one height with a wide blank stretch in it
 * (two columns, a table of moves) makes several lines. */
export function linesOf(layer: PageTextLayer): TextLine[] {
  const runs = layer.runs.filter((r) => r.text.trim())
  if (!runs.length) return []
  const size = median(runs.map((r) => r.size))
  const wide = (3 * size * layer.height) / layer.width
  const rows: { y: number; runs: PageRun[] }[] = []
  const middle = (r: PageRun) => (r.y0 + r.y1) / 2
  for (const r of [...runs].sort((a, b) => middle(a) - middle(b))) {
    const row = rows[rows.length - 1]
    if (row && middle(r) - row.y < 0.5 * size) row.runs.push(r)
    else rows.push({ y: middle(r), runs: [r] })
  }
  return rows
    .flatMap((row) => {
      const parts: PageRun[][] = []
      for (const r of row.runs.sort((a, b) => a.x0 - b.x0)) {
        const last = parts[parts.length - 1]
        if (last && r.x0 - Math.max(...last.map((q) => q.x1)) <= wide) last.push(r)
        else parts.push([r])
      }
      return parts.map(lineOf)
    })
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
}

function lineOf(runs: PageRun[]): TextLine {
  const main = runs.reduce((a, b) => (b.text.length > a.text.length ? b : a))
  return {
    text: runs
      .map((r) => r.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
    x0: Math.min(...runs.map((r) => r.x0)),
    y0: Math.min(...runs.map((r) => r.y0)),
    x1: Math.max(...runs.map((r) => r.x1)),
    y1: Math.max(...runs.map((r) => r.y1)),
    size: main.size,
    bold: runs.every((r) => r.bold),
    fontId: main.fontId,
  }
}

/** The line at a point, or the nearest one within two lines' height of it (a finger on a phone
 * covers that much). */
export function lineAt(lines: TextLine[], x: number, y: number): TextLine | null {
  let best: { line: TextLine; far: number } | null = null
  for (const line of lines) {
    const dx = Math.max(line.x0 - x, x - line.x1, 0)
    const dy = Math.max(line.y0 - y, y - line.y1, 0)
    if (dy > 2 * line.size || dx > 0.12) continue
    const far = dy + dx / 4
    if (!best || far < best.far) best = { line, far }
  }
  return best?.line ?? null
}

/** The part of the page a line is set in: its column, as wide as the long lines around it. */
function columnOf(line: TextLine, lines: TextLine[]): [number, number] {
  const long = lines.filter((l) => l.text.length > 25 && l.x0 < line.x1 && l.x1 > line.x0)
  if (!long.length)
    return [Math.min(...lines.map((l) => l.x0)), Math.max(...lines.map((l) => l.x1))]
  return [median(long.map((l) => l.x0)), median(long.map((l) => l.x1))]
}

function isCentred(line: TextLine, lines: TextLine[]): boolean {
  const fits = ([x0, x1]: [number, number]) => {
    const left = (line.x0 - x0) / (x1 - x0)
    const right = (x1 - line.x1) / (x1 - x0)
    return left > 0.06 && right > 0.06 && Math.abs(left - right) < 0.14
  }
  const page: [number, number] = [
    Math.min(...lines.map((l) => l.x0)),
    Math.max(...lines.map((l) => l.x1)),
  ]
  return fits(columnOf(line, lines)) || fits(page)
}

const MOVE = /^\W{0,3}\d{1,3}\W{0,3}\s*(?:[KQRBNSTLDCFP♔-♟]|O-|0-|[a-h][1-8x×])/
const LABEL = /^\W*(\p{L}{3,})\W+(?:n\W?[ro°º]?\W*|№\s*)?(?:\d{1,3}|[IVXLC]+)\b/iu
const PLAYERS = /\p{L}{2,}\.?\s*(?:\sv(?:s|ersus)?\.?\s|[-–—])\s*(?:\p{L}{1,3}\.\s*)*\p{Lu}\p{L}+/u

/** The first line of the title that `line` is a part of: the players' names are often under
 * "Game 12". */
export function titleTop(line: TextLine, lines: TextLine[]): TextLine {
  let top = line
  if (!isCentred(line, lines) || line.text.length > 60) return top
  for (const above of [...lines].reverse()) {
    if (above.y0 >= top.y0 || above.x1 < top.x0 - 0.05 || above.x0 > top.x1 + 0.05) continue
    const near = top.y0 - above.y1 < 0.9 * Math.max(top.size, above.size)
    if (!near || !isCentred(above, lines) || above.text.length > 60 || MOVE.test(above.text)) break
    if (line.y0 - above.y0 > 6 * line.size) break
    top = above
  }
  return top
}

/** What makes a line a title of its kind. */
export interface TitleKind {
  /** "game" in "Game 12", "table" in "Table No. 5". */
  label: string | null
  /** Two names: "Smith - Jones", "Smith v. Jones". */
  players: boolean
  size: number
  /** How much larger than the page's text. */
  scale: number
  bold: boolean
  centred: boolean
  fontId?: string
}

export function kindOf(line: TextLine, lines: TextLine[]): TitleKind {
  return {
    label: LABEL.exec(line.text)?.[1].toLowerCase() ?? null,
    players: PLAYERS.test(line.text),
    size: line.size,
    scale: line.size / median(lines.map((l) => l.size)),
    bold: line.bold,
    centred: isCentred(line, lines),
    fontId: line.fontId,
  }
}

/** Whether a line on another page is a title like `kind`. */
export function isAlike(line: TextLine, lines: TextLine[], kind: TitleKind): boolean {
  if (line.text.length > 75 || line.text.length < 3 || MOVE.test(line.text)) return false
  const other = kindOf(line, lines)
  if (other.centred !== kind.centred || Math.abs(other.size / kind.size - 1) > 0.15) return false
  if (kind.label) return other.label === kind.label
  if (kind.players && other.players) return other.bold === kind.bold || other.centred
  // Set apart by how it looks: larger than the text, or in a font of its own.
  const same = Boolean(kind.fontId) && other.fontId === kind.fontId && other.bold === kind.bold
  return same && Math.abs(other.scale / kind.scale - 1) < 0.08 && kind.scale > 1.12
}

export interface TitleAt {
  page: number
  line: TextLine
}

/**
 * The titles like the one at `line` on the book's other pages. `linesOn` reads a page's lines.
 * Running heads, which are the same on many pages, are left out, and so is the second line of a
 * title. Stops, with null, when `stopped` says that the reader went on.
 */
export async function similarTitles(
  from: { page: number; line: TextLine; lines: TextLine[] },
  pageCount: number,
  linesOn: (page: number) => Promise<TextLine[]>,
  stopped: () => boolean,
): Promise<TitleAt[] | null> {
  const kind = kindOf(from.line, from.lines)
  const found: TitleAt[] = []
  for (let page = 1; page <= pageCount; page++) {
    if (stopped()) return null
    if (page === from.page) {
      add(page, from.lines)
      continue
    }
    add(page, await linesOn(page))
  }
  function add(page: number, lines: TextLine[]) {
    let last: TextLine | null = null
    for (const line of lines) {
      if (!isAlike(line, lines, kind)) continue
      if (last && line.y0 - last.y1 < 1.5 * line.size && line.x0 < last.x1 && last.x0 < line.x1)
        continue
      last = line
      found.push({ page, line: kind.label ? line : titleTop(line, lines) })
    }
  }
  const plain = (t: TitleAt) => t.line.text.replace(/\d+/g, '').trim().toLowerCase()
  const atTop = found.filter((t) => t.line.y0 < 0.12).map(plain)
  const heads = new Set(atTop.filter((text) => atTop.filter((o) => o === text).length > 3))
  return found.filter(
    (t) =>
      !(t.line.y0 < 0.12 && heads.has(plain(t))) &&
      !(t.page === from.page && Math.abs(t.line.y0 - from.line.y0) < 0.01),
  )
}

const FIRST_MOVE =
  /(?<![\w.])[1Il]\W{0,3}\s*(?:[a-h]\s?[234]\b|P\b|[KQ]?\.? ?K\s?t|[NSC♘♞♙♟]\s?[acfh]3\b)/

/** Whether a lesson's text starts with White's first move, before any of `boards`: then it is
 * read from the starting position, whatever diagrams come later. */
export function startsAtMove1(
  pages: Map<number, PageTextLayer>,
  parts: RegionPart[],
  boards: RegionPart[],
): boolean {
  for (const { page, box } of parts) {
    const layer = pages.get(page)
    if (!layer) return false
    const board = Math.min(
      ...boards.filter((b) => b.page === page && b.box[1] >= box[1]).map((b) => b.box[1]),
      box[3],
    )
    for (const line of linesOf(layer)) {
      const [cx, cy] = [(line.x0 + line.x1) / 2, (line.y0 + line.y1) / 2]
      if (cx < box[0] || cx >= box[2] || cy < box[1] || cy >= board) continue
      if (FIRST_MOVE.test(line.text)) return true
      const n = Number(/^\W{0,3}(\d{1,3})\W{0,3}\s*\S/.exec(MOVE.exec(line.text)?.[0] ?? '')?.[1])
      if (n > 1) return false
    }
    if (board < box[3]) return false
  }
  return false
}

/** On a page that is only a picture: the top of the line of print at row `at`, given how much
 * ink each row has (0 for a blank one). Between two lines, the one below. */
export function lineTop(ink: ArrayLike<number>, at: number): number {
  let y = Math.max(0, Math.min(Math.round(at), ink.length - 1))
  while (y < ink.length - 1 && !ink[y]) y++
  while (y > 0 && (ink[y - 1] || (y > 1 && ink[y - 2]))) y--
  return y
}
