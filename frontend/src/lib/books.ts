// SPDX-License-Identifier: GPL-3.0-or-later
// PDF books in the library (PRD §24.6). A book is a group of lessons plus what was found on
// its pages; the PDF itself is saved only if the user keeps it.
import type { FoundRegion, PageBox, PageTextRun } from './api'
import { isFreeLesson } from './freeLessons'
import { repo, type Progress } from './repo'
import { createGroup } from './library'
import { MAX_PARTS } from './parts'
import type { OpenBook, RegionPart } from './pdf'
import type { PuzzleRecord, Side } from './puzzles'

/** What finding lessons on one page gave, cached so a book is never scanned twice. */
export interface PageScan {
  regions: FoundRegion[]
  lead: PageBox | null
  /** Pages scanned before lessons could run over several columns have only `lead`. */
  leadParts?: PageBox[]
  leadContinues?: boolean
  gameLead?: PageTextRun | null
  rest?: PageTextRun[]
  /** Which rules found the lessons (RULES when the page was looked at); none for the first. */
  rules?: number
}

/** The rules for finding lessons: 2 also finds games by their title, 3 also sees the columns of
 * pages of exercises and of pages with titles across them. 4 finds the same as 3, and shows a
 * border again where the reader had removed a wrong one (keepIds). 5 sees the columns under a
 * title of several lines, and starts the borders of such a game under the title. */
export const RULES = 5

/** Where the reader said a lesson starts: the top of its first line, in page fractions. */
export interface LessonStart {
  id: string // unique on the page: "s…"
  x: number
  y: number
}

/** A lesson on the book's pages, ready to draw and to read. */
export interface BookRegion {
  id: string // unique in the book: "p12-r2", or "p12-d1" for a border the user drew
  page: number // the page with the diagram
  parts: RegionPart[] // the first holds the diagram; the rest are where its text goes on
  boardBox: PageBox | null // null for a border drawn by hand, and for a game from its title
  kind: 'lesson' | 'position'
  score: number
  origin: 'found' | 'drawn' | 'adjusted' | 'started'
  /** It starts at a title, found or shown by the reader, and not at a diagram. Diagrams inside
   * it belong to the game. */
  titled?: boolean
  /** That title, where it stands over several columns: the parts start under it. */
  title?: PageBox
  /** Starts (as region ids) that do not cut this border: they were there when the reader gave it
   * the size it has. */
  past?: string[]
}

export interface Book {
  id: string
  fingerprint: string
  title: string
  pageCount: number
  groupId: string
  createdAt: string
  lastPage: number
  fileSize: number
  keepFile: boolean
  pages: Record<number, PageScan>
  /** Borders the user moved (or removed: null), by region id. */
  edits: Record<string, BookRegion | null>
  /** Borders the user drew, by page. */
  drawn: Record<number, BookRegion[]>
  /** Where the reader said a lesson starts, by page. */
  starts?: Record<number, LessonStart[]>
  /** The reader asked to look for lessons again with these rules: pages looked at with older
   * ones are looked at once more when they are opened. */
  rules?: number
  /** Lessons made from regions, by region id. */
  lessons: Record<string, string>
  /** Pages the reader bookmarked, in page order. Books opened before bookmarks have none. */
  bookmarks?: number[]
  /** One of the site's free books, by its slug: its PDF is the server's (lib/freeLibrary.ts), and
   * its lessons are the free ones. */
  shared?: string
  /** How the reader uses the book's borders: as lessons (the default) or as puzzles to solve. */
  mode?: BookMode
  /** Puzzles tried, by region id. */
  puzzles?: Record<string, PuzzleRecord>
  /** Answers printed together, by the puzzle's number, read from the pages in `answerPages`. */
  answers?: Record<string, string>
  answerPages?: number[]
  /** Who moves in this book's puzzles when a puzzle doesn't say: the reader's last choice. */
  puzzleSide?: Side
}

export type BookMode = 'lessons' | 'puzzles'

export interface BookFile {
  id: string
  /** The PDF's bytes. Older records hold a Blob; WebKit can't always store one (e.g. in
   * private windows), so new ones hold an ArrayBuffer. */
  file: Blob | ArrayBuffer
}

/** Below this score a border is drawn dashed: check it before using it. */
export const LOW_SCORE = 0.5

/** How far a lesson found on a page may run on (docs/split-lessons.md). */
export const MAX_PAGES = 3
export { MAX_PARTS }

/** Room left between two borders, and the most two borders may overlap and still be pulled
 * apart (a share of the page). */
const BORDER_GAP = 0.004
const MOST_OVERLAP = 0.03

/** The boxes with small overlaps taken out: two boxes that overlap (or come closer than the
 * gap) by at most MOST_OVERLAP on one side are cut back to BORDER_GAP apart, half-way between
 * them. Bigger overlaps (a box inside another) stay. Same rule as the server's separate_boxes
 * (backend/app/pipeline/regions.py), for books scanned before it. */
export function separateBoxes(boxes: PageBox[]): PageBox[] {
  const out = boxes.map((b) => [...b] as PageBox)
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]
      const b = out[j]
      const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + BORDER_GAP
      const oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + BORDER_GAP
      if (ox <= 0 || oy <= 0) continue
      const axis = ox <= oy ? 0 : 1
      if ((axis === 0 ? ox : oy) > MOST_OVERLAP + BORDER_GAP) continue
      const [first, second] = a[axis] + a[axis + 2] <= b[axis] + b[axis + 2] ? [a, b] : [b, a]
      const mid = (first[axis + 2] + second[axis]) / 2
      first[axis + 2] = mid - BORDER_GAP / 2
      second[axis] = mid + BORDER_GAP / 2
    }
  }
  return out
}

/** A page's scan with its borders pulled apart (scans saved before the server did it). */
const tidied = new WeakMap<PageScan, PageScan>()
function tidy(scan: PageScan | undefined): PageScan | undefined {
  if (!scan || scan.rules) return scan
  let t = tidied.get(scan)
  if (!t) {
    const lead = scan.leadParts ?? (scan.lead ? [scan.lead] : [])
    const all = separateBoxes([...scan.regions.flatMap((r) => r.boxes), ...lead])
    let k = 0
    t = {
      ...scan,
      regions: scan.regions.map((r) => ({ ...r, boxes: r.boxes.map(() => all[k++]) })),
      leadParts: all.slice(k),
    }
    tidied.set(scan, t)
  }
  return t
}

/** The text at the top of `page` that ends a lesson from an earlier page. A game that started at
 * its title goes on past the diagrams that belong to it. */
export function leadOf(page: PageScan | undefined, game = false): PageTextRun {
  const scan = tidy(page)
  if (!scan) return { parts: [], continues: false }
  if (game && scan.gameLead) return scan.gameLead
  const parts = scan.leadParts ?? (scan.lead ? [scan.lead] : [])
  return { parts, continues: Boolean(scan.leadContinues) }
}

/** Follow text over the pages after `page`, while each one's lead fills the page. */
export function follow(book: Book, page: number, run: PageTextRun, game: boolean): RegionPart[] {
  const parts: RegionPart[] = run.parts.map((box) => ({ page, box }))
  let goesOn = run.continues
  for (let next = page + 1; goesOn && next < page + MAX_PAGES; next++) {
    const lead = leadOf(book.pages[next], game)
    if (!lead.parts.length) break
    parts.push(...lead.parts.map((box) => ({ page: next, box })))
    goesOn = lead.continues
  }
  return parts.slice(0, MAX_PARTS)
}

/** What the rules found on a page, before the reader's changes. */
export function foundOn(book: Book, page: number): BookRegion[] {
  return (tidy(book.pages[page])?.regions ?? []).map((r) => ({
    id: `p${page}-${r.id}`,
    page,
    parts: follow(book, page, { parts: r.boxes, continues: r.continues }, !r.boardBox),
    boardBox: r.boardBox,
    kind: r.kind,
    score: r.score,
    origin: 'found' as const,
    ...(r.boardBox ? {} : { titled: true }),
    ...(r.title ? { title: r.title } : {}),
  }))
}

const holds = ([x0, y0, x1, y1]: PageBox, x: number, y: number) =>
  x >= x0 && x < x1 && y >= y0 && y < y1

/** How close to the top of a border a start says nothing new. */
const SAME_TOP = 0.012

const startsAt = (r: BookRegion, page: number, s: { x: number; y: number }) => {
  if (r.page !== page) return false
  if (r.title && s.y > r.title[1] - SAME_TOP && s.y < r.title[3]) return true
  const { box } = r.parts[0]
  return s.x >= box[0] && s.x < box[2] && Math.abs(s.y - box[1]) < SAME_TOP
}

const regionId = (page: number, s: LessonStart) => `p${page}-${s.id}`

/** The reader's starts on a page, without those where a title was found anyway (when the page
 * was looked at after the reader accepted "similar titles", say). */
function cutsOn(book: Book, page: number): LessonStart[] {
  const starts = book.starts?.[page]
  if (!starts?.length || !book.pages[page]) return []
  const own = foundOn(book, page).filter((r) => r.titled && book.edits[r.id] !== null)
  return starts.filter((s) => !own.some((r) => startsAt(r, page, s)))
}

/** The region up to the first place where the reader said another lesson starts, unless the
 * reader changed the border after that: then it is as they left it. */
function cutShort(book: Book, region: BookRegion): BookRegion {
  for (const [n, { page, box }] of region.parts.entries()) {
    const at = cutsOn(book, page)
      .filter((s) => regionId(page, s) !== region.id && holds(box, s.x, s.y))
      .filter((s) => !region.past?.includes(regionId(page, s)))
      .filter((s) => n > 0 || s.y - box[1] >= SAME_TOP)
      .map((s) => s.y)
    if (!at.length) continue
    const y = Math.min(...at)
    const parts = region.parts.slice(0, n)
    if (y - box[1] >= SAME_TOP) parts.push({ page, box: [box[0], box[1], box[2], y - BORDER_GAP] })
    return { ...region, parts }
  }
  return region
}

/** The text on a page that a lesson started at `s` goes on in: what is left, from there, of the
 * border it is in, of the end of an earlier lesson, or of text in no lesson. Outside all of
 * those, down to the next border in the same column. */
function textFrom(book: Book, page: number, s: LessonStart): RegionPart[] {
  const { x, y } = s
  const from = (parts: RegionPart[]) => {
    const n = parts.findIndex((p) => p.page === page && holds(p.box, x, y))
    if (n < 0) return null
    const [x0, , x1, y1] = parts[n].box
    return [{ page, box: [x0, y, x1, y1] as PageBox }, ...parts.slice(n + 1)]
  }
  const scan = tidy(book.pages[page])!
  const runs = (titled: boolean): PageTextRun[] =>
    scan.regions
      .filter((r) => !r.boardBox === titled)
      .map((r) => ({ parts: r.boxes, continues: r.continues }))
  const rest = scan.rest ?? []
  // The borders as the reader left them, then the text as it was found.
  const changed = [
    ...(book.drawn[page] ?? []),
    ...Object.values(book.edits).filter((r) => r !== null),
  ]
  for (const r of changed) {
    const parts = from(r.parts)
    if (parts) return parts
  }
  for (const run of [...runs(true), leadOf(scan, true), ...runs(false), leadOf(scan), ...rest]) {
    const parts = from(follow(book, page, run, true))
    if (parts) return parts
  }
  const boxes = [...runs(true), ...runs(false), leadOf(scan), ...rest].flatMap((run) => run.parts)
  const column = boxes.find((b) => x >= b[0] && x < b[2]) ?? [0.05, 0, 0.95, 0]
  const below = boxes.filter((b) => b[1] > y && b[0] < column[2] && b[2] > column[0])
  const end = Math.min(0.95, ...below.map((b) => b[1] - BORDER_GAP))
  const box: PageBox = [column[0], y, column[2], Math.max(end, y + 0.02)]
  return follow(book, page, { parts: [box], continues: !below.length }, true)
}

/** The lessons the reader started on a page. */
function startedOn(book: Book, page: number): BookRegion[] {
  return cutsOn(book, page).map((s) => ({
    id: regionId(page, s),
    page,
    parts: textFrom(book, page, s).slice(0, MAX_PARTS),
    boardBox: null,
    kind: 'lesson',
    score: 1,
    origin: 'started',
    titled: true,
  }))
}

/** The borders that start on a page: found, moved, drawn, and started by the reader. */
function bordersOn(book: Book, page: number): BookRegion[] {
  return [
    ...[...foundOn(book, page), ...startedOn(book, page)]
      .map((r) => (r.id in book.edits ? book.edits[r.id] : r))
      .filter((r): r is BookRegion => r !== null),
    ...(book.drawn[page] ?? []),
  ].map((r) => (book.starts ? cutShort(book, r) : r))
}

const inBox = ([bx0, by0, bx1, by1]: PageBox, [x0, y0, x1, y1]: PageBox) => {
  const [cx, cy] = [(bx0 + bx1) / 2, (by0 + by1) / 2]
  return cx >= x0 && cx < x1 && cy >= y0 && cy < y1
}

/** The diagrams printed inside a region, on any of its pages. */
export function boardsInside(book: Book, region: BookRegion): RegionPart[] {
  return region.parts.flatMap(({ page, box }) =>
    (book.pages[page]?.regions ?? [])
      .filter((r) => r.boardBox && inBox(r.boardBox, box))
      .map((r) => ({ page, box: r.boardBox! })),
  )
}

/** The lessons that start on `page`, with continuations, edits and drawn borders. A diagram
 * inside a game that started at its title is part of the game, not a lesson beside it, unless
 * the reader already made a lesson from it or changed its border. */
export function regionsOnPage(book: Book, page: number): BookRegion[] {
  const own = bordersOn(book, page)
  const games = own.filter((r) => r.titled)
  // A game from an earlier page can only take in diagrams here through the page's `gameLead`.
  if (book.pages[page]?.gameLead)
    for (let p = Math.max(1, page - MAX_PAGES + 1); p < page; p++)
      games.push(...bordersOn(book, p).filter((r) => r.titled))
  if (!games.length) return own
  const held = (r: BookRegion) =>
    r.origin === 'found' &&
    r.boardBox !== null &&
    !book.lessons[r.id] &&
    games.some((g) => g.parts.some((p) => p.page === page && inBox(r.boardBox!, p.box)))
  return own.filter((r) => !held(r))
}

/** Every region with a part on `page`: its own lessons plus ones that continue onto it. */
export function regionsTouching(book: Book, page: number): BookRegion[] {
  return regionsByPage(book).get(page) ?? []
}

/** Every region of the book by the pages it has a part on: on each page, the lessons
 * that continue onto it come first, then its own. A part the user added can be on any
 * later page, so every page with something on it is looked at. */
export function regionsByPage(book: Book): Map<number, BookRegion[]> {
  const pages = new Set([
    ...Object.keys(book.pages),
    ...Object.keys(book.drawn),
    ...Object.values(book.edits).flatMap((r) => (r ? [String(r.page)] : [])),
  ])
  const byPage = new Map<number, BookRegion[]>()
  for (const page of [...pages].map(Number).sort((a, b) => a - b)) {
    for (const region of regionsOnPage(book, page)) {
      for (const p of new Set(region.parts.map((part) => part.page))) {
        const list = byPage.get(p) ?? []
        list.push(region)
        byPage.set(p, list)
      }
    }
  }
  return byPage
}

/** A border as the reader leaves it now: what was started on its pages before cuts it no more. */
export const asLeft = (book: Book, region: BookRegion): BookRegion => {
  const pages = [...new Set(region.parts.map((p) => p.page))]
  const past = pages.flatMap((p) => (book.starts?.[p] ?? []).map((s) => regionId(p, s)))
  return { ...region, past: past.filter((id) => id !== region.id) }
}

/** The book with a border as the reader changed or drew it, or without it. */
export function withRegion<B extends Pick<Book, 'edits' | 'drawn'>>(
  book: B,
  region: BookRegion,
  removed = false,
): B {
  if (region.origin === 'drawn') {
    const list = (book.drawn[region.page] ?? []).filter((r) => r.id !== region.id)
    return { ...book, drawn: { ...book.drawn, [region.page]: removed ? list : [...list, region] } }
  }
  const edit: BookRegion | null = removed ? null : { ...region, origin: 'adjusted' }
  return { ...book, edits: { ...book.edits, [region.id]: edit } }
}

/** The book with that border as it was in `before`, when the change could not be saved. */
export function withRegionOf(book: Book, before: Book, region: BookRegion): Book {
  if (region.origin === 'drawn') {
    const was = before.drawn[region.page]?.find((r) => r.id === region.id)
    return withRegion(book, was ?? region, !was)
  }
  const edits = { ...book.edits }
  if (region.id in before.edits) edits[region.id] = before.edits[region.id]
  else delete edits[region.id]
  return { ...book, edits }
}

/** The region with one more part, where its text goes on (a box the user drew). */
export const withPart = (region: BookRegion, part: RegionPart): BookRegion => ({
  ...region,
  parts: [...region.parts, part],
})

/** The region without its last part (never the one with the diagram). */
export const withoutLastPart = (region: BookRegion): BookRegion => ({
  ...region,
  parts: region.parts.length > 1 ? region.parts.slice(0, -1) : region.parts,
})

/** The parts of two regions one after the other: a part right below the last one in the same
 * column makes it longer. */
function joined(above: RegionPart[], below: RegionPart[]): RegionPart[] {
  const parts = [...above]
  for (const next of below) {
    const last = parts[parts.length - 1]
    const [a, b] = [last.box, next.box]
    const shared = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
    const under = b[1] - a[3] > -0.05 && b[1] - a[3] < 0.1
    if (last.page === next.page && under && shared > 0.6 * Math.min(a[2] - a[0], b[2] - b[0]))
      parts[parts.length - 1] = {
        page: last.page,
        box: [Math.min(a[0], b[0]), a[1], Math.max(a[2], b[2]), Math.max(a[3], b[3])],
      }
    else parts.push(next)
  }
  return parts
}

/** What changes when the reader moves, joins or starts lessons, so that it can be saved, shown
 * and undone. */
export interface BorderChange {
  /** Edits by region id; undefined takes an edit back. */
  edits?: Record<string, BookRegion | null | undefined>
  /** All starts of these pages. */
  starts?: Record<number, LessonStart[]>
  /** All borders the reader drew on these pages. */
  drawn?: Record<number, BookRegion[]>
}

export function withBorders<B extends Pick<Book, 'edits' | 'starts' | 'drawn'>>(
  book: B,
  c: BorderChange,
): B {
  const edits = { ...book.edits }
  for (const [id, r] of Object.entries(c.edits ?? {})) {
    if (r === undefined) delete edits[id]
    else edits[id] = r && { ...r, origin: 'adjusted' }
  }
  return {
    ...book,
    edits,
    ...(c.starts ? { starts: { ...book.starts, ...c.starts } } : {}),
    ...(c.drawn ? { drawn: { ...book.drawn, ...c.drawn } } : {}),
  }
}

/** The change that takes `c` back. */
export const undoOf = (book: Book, c: BorderChange): BorderChange => {
  const before = <T>(now: Record<number, T[]> | undefined, changed: Record<number, T[]>) =>
    Object.fromEntries(Object.keys(changed).map((p) => [p, now?.[Number(p)] ?? []]))
  return {
    edits: Object.fromEntries(Object.keys(c.edits ?? {}).map((id) => [id, book.edits[id]])),
    starts: before(book.starts, c.starts ?? {}),
    ...(c.drawn ? { drawn: before(book.drawn, c.drawn) } : {}),
  }
}

/** "Join with the lesson above": the change that makes `region` a part of the lesson before it,
 * or why that can't be done, in a few words for the reader (one line of the menu). Borders the reader drew join like any
 * other. A start the reader showed is taken away again. */
export function joinWithAbove(book: Book, region: BookRegion): BorderChange | { why: string } {
  const { id, page } = region
  if (book.lessons[id]) return { why: 'A lesson was made from it already.' }
  const own = book.starts?.[page]?.find((s) => regionId(page, s) === id)
  const starts = own && {
    starts: { [page]: book.starts![page].filter((s) => s !== own) },
  }
  // Without the start, the border it cut has its text again. One the reader changed since then
  // doesn't, and there is none where the text was in no border: then the one above gets longer.
  if (own) {
    const c = { edits: id in book.edits ? { [id]: undefined } : {}, ...starts }
    const cut = regionsTouching(withBorders(book, c), page)
    if (cut.some((r) => r.parts.some((q) => q.page === page && holds(q.box, own.x, own.y))))
      return c
  }
  const above = regionAbove(book, region)
  if (!above)
    return {
      why:
        page > 1 && !book.pages[page - 1]
          ? `Page ${page - 1} hasn’t been looked at yet.`
          : 'There is no lesson above it.',
    }
  const parts = joined(above.parts, region.parts)
  if (parts.length > MAX_PARTS)
    return {
      why: `That makes ${parts.length} parts. The most is ${MAX_PARTS}.`,
    }
  const kind = above.kind === 'lesson' ? above.kind : region.kind
  const longer = asLeft(book, { ...above, parts, kind })
  const change: BorderChange = { edits: {}, ...starts }
  const drawnOn = (p: number) => change.drawn?.[p] ?? book.drawn[p] ?? []
  if (above.origin === 'drawn')
    change.drawn = {
      [above.page]: drawnOn(above.page).map((r) => (r.id === above.id ? longer : r)),
    }
  else change.edits![above.id] = longer
  if (region.origin === 'drawn')
    change.drawn = { ...change.drawn, [page]: drawnOn(page).filter((r) => r.id !== id) }
  else change.edits![id] = own ? undefined : null
  return change
}

/** The change that joins `region` with the lesson before it, or null when it can't be joined. */
export function joinAbove(book: Book, region: BookRegion): BorderChange | null {
  const c = joinWithAbove(book, region)
  return 'why' in c ? null : c
}

/** The top of the lesson of the diagram at a point of a page, if there is a diagram there. A
 * border that started inside a diagram would leave a strip of the board above it. */
export function diagramTop(book: Book, page: number, at: { x: number; y: number }): number | null {
  const r = book.pages[page]?.regions.find((q) => q.boardBox && holds(q.boardBox, at.x, at.y))
  return r ? Math.min(r.boardBox![1], r.boxes[0][1]) : null
}

/** "Start a border here" and "Split here": the change that starts one at each place, or null when
 * a border starts at every one of them already. `now` makes the ids unique. */
export function startLessons(
  book: Book,
  places: { page: number; x: number; y: number }[],
  now = Date.now(),
): BorderChange | null {
  const starts: Record<number, LessonStart[]> = {}
  const edits: BorderChange['edits'] = {}
  places.forEach(({ page, x, y }, i) => {
    if (regionsOnPage(book, page).some((r) => startsAt(r, page, { x, y }))) return
    const before = starts[page] ?? book.starts?.[page] ?? []
    // A start here whose border was removed: that one again.
    const again = before.find((s) => Math.abs(s.y - y) < SAME_TOP && Math.abs(s.x - x) < 0.3)
    const id = again && regionId(page, again)
    const passed = [...Object.values(book.edits), ...Object.values(book.drawn).flat()].some(
      (r) => id && r?.past?.includes(id),
    )
    if (id) edits[id] = undefined
    // (A border that this start cuts no more needs a new one.)
    if (!id || passed)
      starts[page] = [
        ...before.filter((s) => s !== again),
        { id: `s${now.toString(36)}-${i}`, x, y },
      ]
  })
  return Object.keys(starts).length || Object.keys(edits).length ? { starts, edits } : null
}

/** The lesson that ends right before `region`, on its page or the page before. */
function regionAbove(book: Book, region: BookRegion): BookRegion | null {
  const { page } = region
  const near = new Set([...regionsTouching(book, page - 1), ...regionsTouching(book, page)])
  const order = readingOrder([...near])
  const start = order(region.parts[0])
  let best: { region: BookRegion; at: number } | null = null
  for (const r of near) {
    const at = Math.max(...r.parts.map(order))
    if (r.id !== region.id && at < start && (!best || at > best.at)) best = { region: r, at }
  }
  return best?.region ?? null
}

/** The lessons that came with one of the site's free books, in the book's order, with the border
 * each is behind. */
export const sharedLessons = (book: Book): { id: string; region: BookRegion }[] =>
  Object.values(book.drawn)
    .flat()
    .filter((r) => isFreeLesson(book.lessons[r.id] ?? ''))
    .map((region) => ({ id: book.lessons[region.id], region }))

/** Pages whose lessons are known, and how many each has. */
export function lessonCount(book: Book, page: number): number | null {
  return book.pages[page] ? regionsOnPage(book, page).length : null
}

export const findBook = (id: string) => repo().getBook(id)
export const listBooks = () => repo().listBooks()
export const bookByFingerprint = (fp: string) => repo().bookByFingerprint(fp)
export const bookFile = (id: string, onProgress?: Progress) => repo().getBookFile(id, onProgress)

/** The book's PDF if this device has a copy (kept in the account or not). */
export const deviceCopy = async (id: string): Promise<Blob | undefined> =>
  repo()
    .deviceFiles?.get(id)
    .catch(() => undefined)

/** Keep a copy of the PDF on this device, so the book opens here without choosing it again.
 * Best effort: a full disk must not stop the book from opening. */
export const saveDeviceCopy = async (id: string, file: Blob): Promise<void> =>
  repo()
    .deviceFiles?.put(id, file)
    .catch((e) => console.warn('Could not keep the PDF here', e))

/** A new book (and its group) for a PDF that was just opened. */
export async function createBook(open: OpenBook, size: number): Promise<Book> {
  const group = await createGroup(open.title)
  const book: Book = {
    id: crypto.randomUUID(),
    fingerprint: open.fingerprint,
    title: open.title,
    pageCount: open.pageCount,
    groupId: group.id,
    createdAt: new Date().toISOString(),
    lastPage: 1,
    fileSize: size,
    keepFile: false,
    pages: {},
    edits: {},
    drawn: {},
    lessons: {},
    bookmarks: [],
  }
  await repo().putBook(book)
  return book
}

const change = (id: string, fn: (b: Book) => void) => repo().changeBook(id, fn)

const sameShape = (a: PageBox, b: PageBox) => a.every((side, i) => Math.abs(side - b[i]) < 0.05)

/** A page's new scan, with the ids that its lessons had in the old one: the lessons made from
 * them and the borders the reader changed go by those. A border that the reader removed stays
 * away, unless it has another shape now: what they removed was the wrong one. */
export function keepIds(
  book: Pick<Book, 'pages' | 'edits' | 'drawn'>,
  page: number,
  scan: PageScan,
): PageScan {
  const old = book.pages[page]
  if (!old?.regions.length) return scan
  const taken = new Set(old.regions.map((r) => r.id))
  const free = (id: string) => {
    let n = 0
    let own = id
    while (taken.has(own)) own = `${id}${String.fromCharCode(98 + n++)}` // r2b, r2c, …
    taken.add(own)
    return own
  }
  const same = (r: FoundRegion, o: FoundRegion) => {
    if (r.boardBox && o.boardBox) return inBox(r.boardBox, o.boardBox)
    const [a, b] = [r.boxes[0], o.boxes[0]]
    const top = (q: FoundRegion) => (q.title ?? q.boxes[0])[1]
    return (
      !r.boardBox &&
      !o.boardBox &&
      Math.abs(top(r) - top(o)) < SAME_TOP &&
      holds(b, a[0] + 0.02, b[1])
    )
  }
  const replaced = (r: FoundRegion) =>
    [...Object.values(book.edits), ...Object.values(book.drawn).flat()].some((own) =>
      own?.parts.some((p) => p.page === page && inBox(r.boardBox ?? r.boxes[0], p.box)),
    )
  const left = [...old.regions]
  const ids = scan.regions.map((r) => {
    const at = left.findIndex((o) => same(r, o))
    if (at < 0) return null
    const [was] = left.splice(at, 1)
    if (book.edits[`p${page}-${was.id}`] !== null) return was.id
    // With rules 3 a removed border kept its id whatever its shape, so the old scan can't tell
    // which one was removed. It stays away where the reader put a border of their own.
    const meant = old.rules === 3 ? replaced(r) : sameShape(was.boxes[0], r.boxes[0])
    return meant ? was.id : null
  })
  return { ...scan, regions: scan.regions.map((r, i) => ({ ...r, id: ids[i] ?? free(r.id) })) }
}

export const saveScan = (id: string, page: number, scan: PageScan) =>
  change(id, (b) => {
    b.pages[page] = scan
  })

export const saveLastPage = (id: string, page: number) =>
  change(id, (b) => {
    b.lastPage = page
  })

export const saveEdit = (id: string, region: BookRegion, removed = false) =>
  change(id, (b) => {
    Object.assign(b, withRegion(b, region, removed))
  })

/** Save what the reader changed about the borders (moved, joined, started, or undone). */
export const saveBorders = (id: string, c: BorderChange) =>
  change(id, (b) => {
    Object.assign(b, withBorders(b, c))
  })

/** Look for lessons again on pages looked at with older rules, as they are opened. */
export const saveRules = (id: string) =>
  change(id, (b) => {
    b.rules = RULES
  })

/** Whether a page still has to be looked at (again). */
export const isStale = (book: Pick<Book, 'rules'>, scan: PageScan | undefined) =>
  !scan || (scan.rules ?? 1) < (book.rules ?? 1)

/** Whether some page was looked at with older rules, so that looking again can find more. */
export const hasOldScans = (book: Book) =>
  (book.rules ?? 1) < RULES && Object.values(book.pages).some((s) => (s.rules ?? 1) < RULES)

export const recordLesson = (id: string, regionId: string, lessonId: string) =>
  change(id, (b) => {
    b.lessons[regionId] = lessonId
  })

/** The book's bookmarks with `page` added (or taken away), in page order. */
export function withBookmark(marks: number[] | undefined, page: number, on: boolean): number[] {
  const rest = (marks ?? []).filter((p) => p !== page)
  return on ? [...rest, page].sort((a, b) => a - b) : rest
}

export const setBookmark = (id: string, page: number, on: boolean) =>
  change(id, (b) => {
    b.bookmarks = withBookmark(b.bookmarks, page, on)
  })

/** Keep the PDF with the book (or stop keeping it). */
export const keepFile = (id: string, file: Blob | null, onProgress?: Progress) =>
  repo().setBookFile(id, file, onProgress)

/** Remove the book (and its kept PDF). Its lessons and group stay in the library. */
export const deleteBook = (id: string) => repo().deleteBook(id)

/** Open PDFs, kept in memory while the app runs, so going to a lesson and back is quick. */
export const openBooks = new Map<string, OpenBook & { file: Blob }>()

/** Where a part comes in reading order: down the left column, then the right. A lesson across the
 * page (its title stands over both columns) comes after everything above it. */
function readingOrder(regions: BookRegion[]): (part: RegionPart) => number {
  const across = regions.flatMap(({ parts }) =>
    parts.filter(
      ({ page, box: [x0, y0, x1] }) =>
        x1 - x0 > 0.6 ||
        parts.some((o) => o.page === page && o.box[0] >= x1 && Math.abs(o.box[1] - y0) < 0.015),
    ),
  )
  return ({ page, box: [x0, y0] }) => {
    const bands = across.filter((a) => a.page === page && a.box[1] <= y0 + 0.015).length
    return page * 100 + bands * 4 + (x0 < 0.4 ? 0 : 2) + y0
  }
}

/** Lessons on a page in reading order: the left column top to bottom, then the right. */
export function lessonsInReadingOrder(book: Book, page: number): BookRegion[] {
  const regions = regionsOnPage(book, page).filter((r) => r.kind === 'lesson')
  const order = readingOrder(regions)
  return regions.sort((a, b) => order(a.parts[0]) - order(b.parts[0]))
}

/** A border that can be a puzzle: it has a diagram to start from. */
export const isPuzzle = (r: BookRegion) => !r.titled && r.boardBox !== null

/** Puzzles on a page in the order they are numbered, whether found as lessons or as bare
 * positions. Diagrams side by side in rows (tops within half a board) go row by row, left to
 * right, as puzzle pages are set; otherwise in reading order, down one column, then the next. */
export function puzzlesInReadingOrder(book: Book, page: number): BookRegion[] {
  const regions = regionsOnPage(book, page).filter(isPuzzle)
  const order = readingOrder(regions)
  const inReading = regions.sort((a, b) => order(a.parts[0]) - order(b.parts[0]))
  const top = (r: BookRegion) => r.boardBox![1]
  const half = (r: BookRegion) => (r.boardBox![3] - r.boardBox![1]) / 2
  const byTop = [...inReading].sort((a, b) => top(a) - top(b))
  const rows: BookRegion[][] = []
  for (const r of byTop) {
    const row = rows.at(-1)
    if (row && top(r) - top(row[0]) < half(row[0])) row.push(r)
    else rows.push([r])
  }
  if (!rows.some((row) => row.length > 1)) return inReading
  return rows.flatMap((row) => row.sort((a, b) => a.boardBox![0] - b.boardBox![0]))
}

/** The puzzle after `regionId`, in reading order across pages; like nextRegion. `only`: just
 * the ones this test keeps (the missed ones, for another round). */
export function nextPuzzle(
  book: Book,
  regionId: string,
  scanned: (page: number) => boolean,
  only: (r: BookRegion) => boolean = () => true,
): { region: BookRegion } | { wait: number } | null {
  const from = Number(/^p(\d+)-/.exec(regionId)?.[1] ?? 0)
  if (!from) return null
  const last = Math.min(book.pageCount, from + NEXT_LESSON_PAGES)
  for (let page = from; page <= last; page++) {
    if (!scanned(page)) return { wait: page }
    const list = puzzlesInReadingOrder(book, page)
    const at = list.findIndex((r) => r.id === regionId)
    const after = (page === from ? (at < 0 ? [] : list.slice(at + 1)) : list).filter(only)
    if (after.length) return { region: after[0] }
  }
  return null
}

/** How the book's puzzles went: solved and missed, of those tried. */
export function puzzleCounts(book: Book): { solved: number; missed: number } {
  const all = Object.values(book.puzzles ?? {})
  return {
    solved: all.filter((p) => p.result === 'solved').length,
    missed: all.filter((p) => p.result === 'missed').length,
  }
}

/** The first missed puzzle, in page order, whose border is still there. */
export function firstMissed(book: Book, except?: string): BookRegion | null {
  const missed = new Set(
    Object.entries(book.puzzles ?? {})
      .filter(([id, p]) => p.result === 'missed' && id !== except)
      .map(([id]) => id),
  )
  if (!missed.size) return null
  for (const [page] of [...regionsByPage(book)].sort((a, b) => a[0] - b[0])) {
    const hit = puzzlesInReadingOrder(book, page).find((r) => missed.has(r.id))
    if (hit) return hit
  }
  return null
}

export const saveMode = (id: string, mode: BookMode) =>
  change(id, (b) => {
    b.mode = mode
  })

export const savePuzzle = (id: string, regionId: string, record: PuzzleRecord) =>
  change(id, (b) => {
    b.puzzles = { ...b.puzzles, [regionId]: record }
  })

export const savePuzzleSide = (id: string, side: Side) =>
  change(id, (b) => {
    b.puzzleSide = side
  })

/** Mark a page as answers (with what was read from it), or take the mark away. */
export const saveAnswerPage = (id: string, page: number, answers: Record<string, string> | null) =>
  change(id, (b) => {
    const pages = (b.answerPages ?? []).filter((p) => p !== page)
    b.answerPages = answers ? [...pages, page].sort((x, y) => x - y) : pages
    if (answers) b.answers = { ...b.answers, ...answers }
  })

/** How far on "Next lesson" looks for the next lesson in a book. */
export const NEXT_LESSON_PAGES = 6

/**
 * The lesson after `regionId` in the book, in reading order. `scanned(page)` says whether a
 * page has been looked at; an unscanned page on the way gives { wait: page }.
 */
export function nextRegion(
  book: Book,
  regionId: string,
  scanned: (page: number) => boolean,
): { region: BookRegion } | { wait: number } | null {
  const from = Number(/^p(\d+)-/.exec(regionId)?.[1] ?? 0)
  if (!from) return null
  // Counted from where the lesson ends: a long game fills many pages.
  const own = regionsOnPage(book, from).find((r) => r.id === regionId)
  const end = Math.max(from, ...(own?.parts.map((p) => p.page) ?? []))
  const last = Math.min(book.pageCount, end + NEXT_LESSON_PAGES)
  for (let page = from; page <= last; page++) {
    if (!scanned(page)) return { wait: page }
    const list = lessonsInReadingOrder(book, page)
    const after = page === from ? list.slice(list.findIndex((r) => r.id === regionId) + 1) : list
    if (page === from && !list.some((r) => r.id === regionId)) continue
    if (after.length) return { region: after[0] }
  }
  return null
}
