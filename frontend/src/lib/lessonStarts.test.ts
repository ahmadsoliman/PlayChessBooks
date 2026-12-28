// SPDX-License-Identifier: GPL-3.0-or-later
// Lessons that start at a title: found by the server, or shown by the reader (PRD §24.3).
import { describe, expect, it } from 'vitest'
import type { FoundRegion, PageBox } from './api'
import {
  asLeft,
  boardsInside,
  diagramTop,
  hasOldScans,
  isStale,
  joinAbove,
  joinWithAbove,
  keepIds,
  lessonsInReadingOrder,
  regionsOnPage,
  regionsTouching,
  RULES,
  startLessons,
  undoOf,
  withBorders,
  withRegion,
  withRegionOf,
  type Book,
  type BookRegion,
  type PageScan,
} from './books'

const scan = (regions: FoundRegion[], more: Partial<PageScan> = {}): PageScan => ({
  regions,
  lead: null,
  leadParts: [],
  leadContinues: false,
  gameLead: null,
  rest: [],
  rules: RULES,
  ...more,
})
const diagram = (id: string, box: PageBox, continues = false): FoundRegion => ({
  id,
  boxes: [box],
  boardBox: [0.35, box[1] + 0.01, 0.65, box[1] + 0.2],
  kind: 'lesson',
  score: 1,
  continues,
})
const game = (id: string, box: PageBox, continues = false): FoundRegion => ({
  ...diagram(id, box, continues),
  boardBox: null,
})
const book = (pages: Record<number, PageScan>, over: Partial<Book> = {}): Book => ({
  id: 'b',
  fingerprint: 'f',
  title: 'Games',
  pageCount: 20,
  groupId: 'g',
  createdAt: '',
  lastPage: 1,
  fileSize: 1,
  keepFile: false,
  pages,
  edits: {},
  drawn: {},
  lessons: {},
  ...over,
})
const ids = (b: Book, page: number) => regionsOnPage(b, page).map((r) => r.id)
/** The book after "Start a border here" at a point. */
const started = (b: Book, page: number, y: number, now = 0) =>
  withBorders(b, startLessons(b, [{ page, x: 0.2, y }], now)!)
const S = 'p3-s0-0'

describe('games found by their title', () => {
  const pages = {
    3: scan([diagram('r1', [0.1, 0.5, 0.9, 0.8]), game('t1-200', [0.1, 0.2, 0.9, 0.95], true)]),
    4: scan([diagram('r1', [0.1, 0.3, 0.9, 0.6])], {
      lead: [0.1, 0.05, 0.9, 0.28],
      leadParts: [[0.1, 0.05, 0.9, 0.28]],
      gameLead: { parts: [[0.1, 0.05, 0.9, 0.6]], continues: false },
    }),
  }

  it('keep the diagrams printed in them, also on the next page', () => {
    const b = book(pages)
    expect(ids(b, 3)).toEqual(['p3-t1-200'])
    const [g] = regionsOnPage(b, 3)
    expect(g).toMatchObject({ titled: true, boardBox: null, origin: 'found' })
    expect(g.parts).toEqual([
      { page: 3, box: [0.1, 0.2, 0.9, 0.95] },
      { page: 4, box: [0.1, 0.05, 0.9, 0.6] },
    ])
    expect(ids(b, 4)).toEqual([])
    expect(boardsInside(b, g).map((p) => p.page)).toEqual([3, 4])
  })

  it('leave a diagram its own border when the reader made a lesson from it or changed it', () => {
    expect(ids(book(pages, { lessons: { 'p3-r1': 'lesson' } }), 3)).toEqual(['p3-r1', 'p3-t1-200'])
    const [r1] = regionsOnPage(book({ 4: pages[4] }), 4)
    expect(r1.id).toBe('p4-r1') // no game runs into the page: a lesson of its own
    const moved = book(pages, { edits: { 'p4-r1': { ...r1, origin: 'adjusted' } } })
    expect(ids(moved, 4)).toEqual(['p4-r1'])
  })

  it('give their diagrams back when the reader removes the border', () => {
    const b = book(pages, { edits: { 'p3-t1-200': null } })
    expect(ids(b, 3)).toEqual(['p3-r1'])
    expect(ids(b, 4)).toEqual(['p4-r1'])
  })

  it('a lesson that starts at a diagram still ends at the next one', () => {
    const b = book({ 3: scan([diagram('r1', [0.1, 0.5, 0.9, 0.95], true)]), 4: pages[4] })
    expect(regionsOnPage(b, 3)[0].parts[1].box).toEqual([0.1, 0.05, 0.9, 0.28])
    expect(ids(b, 4)).toEqual(['p4-r1'])
  })
})

describe('Start a border here, and Split here', () => {
  it('cuts the border it is in: the first part keeps its id, the rest is a new lesson', () => {
    const b0 = book({
      3: scan([diagram('r1', [0.1, 0.1, 0.9, 0.95], true)]),
      4: scan([], { lead: [0.1, 0.05, 0.9, 0.3], leadParts: [[0.1, 0.05, 0.9, 0.3]] }),
    })
    const b = started({ ...b0, lessons: { 'p3-r1': 'kept' } }, 3, 0.6)
    const [r1, s] = regionsOnPage(b, 3)
    expect([r1.id, s.id]).toEqual(['p3-r1', S])
    expect(r1.parts).toEqual([{ page: 3, box: [0.1, 0.1, 0.9, 0.596] }])
    expect(s).toMatchObject({ titled: true, kind: 'lesson', origin: 'started', boardBox: null })
    // It goes on where the text went on, on the next page too.
    expect(s.parts).toEqual([
      { page: 3, box: [0.1, 0.6, 0.9, 0.95] },
      { page: 4, box: [0.1, 0.05, 0.9, 0.3] },
    ])
    expect(regionsTouching(b, 4).map((r) => r.id)).toEqual([S])
  })

  it('twice in one border makes three lessons', () => {
    const b = started(
      started(book({ 3: scan([game('t1-100', [0.1, 0.1, 0.9, 0.9])]) }), 3, 0.7),
      3,
      0.4,
      1,
    )
    const boxes = regionsOnPage(b, 3).map((r) => r.parts[0].box)
    expect(boxes.map((x) => [x[1], x[3]]).sort()).toEqual([
      [0.1, 0.396],
      [0.4, 0.696],
      [0.7, 0.9],
    ])
  })

  it('ends a lesson from the page before', () => {
    const b0 = book({
      2: scan([diagram('r1', [0.1, 0.5, 0.9, 0.95], true)]),
      3: scan([], {
        lead: [0.1, 0.05, 0.9, 0.95],
        leadParts: [[0.1, 0.05, 0.9, 0.95]],
        leadContinues: true,
      }),
      4: scan([], { lead: [0.1, 0.05, 0.9, 0.3], leadParts: [[0.1, 0.05, 0.9, 0.3]] }),
    })
    expect(regionsOnPage(b0, 2)[0].parts).toHaveLength(3)
    const b = started(b0, 3, 0.5)
    expect(regionsOnPage(b, 2)[0].parts.map((p) => [p.page, p.box[3]])).toEqual([
      [2, 0.95],
      [3, 0.496],
    ])
    expect(regionsOnPage(b, 3)[0].parts.map((p) => p.page)).toEqual([3, 4])
  })

  it('works where no text was found: down to the next border', () => {
    const b = started(book({ 3: scan([diagram('r1', [0.1, 0.6, 0.9, 0.9])]) }), 3, 0.2)
    expect(regionsOnPage(b, 3).find((r) => r.id === S)!.parts).toEqual([
      { page: 3, box: [0.1, 0.2, 0.9, 0.596] },
    ])
  })

  it('takes text that is in no lesson', () => {
    const rest = [{ parts: [[0.1, 0.3, 0.9, 0.8] as PageBox], continues: false }]
    const b = started(book({ 3: scan([], { rest }) }), 3, 0.4)
    expect(regionsOnPage(b, 3)[0].parts[0].box).toEqual([0.1, 0.4, 0.9, 0.8])
  })

  it('says nothing new at the top of a border, and waits for a page not looked at yet', () => {
    const b = book({ 3: scan([game('t1-100', [0.1, 0.1, 0.9, 0.9])]) })
    expect(startLessons(b, [{ page: 3, x: 0.2, y: 0.105 }])).toBeNull()
    // Accepted for page 5 before it was looked at; then the rules find the title there too.
    const later = started(b, 5, 0.3)
    expect(ids(later, 5)).toEqual([])
    const both = {
      ...later,
      pages: { ...b.pages, 5: scan([game('t1-300', [0.1, 0.297, 0.9, 0.9])]) },
    }
    expect(ids(both, 5)).toEqual(['p5-t1-300'])
  })

  it('can be undone, and its border moved or removed like any other', () => {
    const b0 = book({ 3: scan([diagram('r1', [0.1, 0.1, 0.9, 0.9])]) })
    const c = startLessons(b0, [{ page: 3, x: 0.2, y: 0.5 }], 0)!
    const b = withBorders(b0, c)
    expect(regionsOnPage(withBorders(b, undoOf(b0, c)), 3)).toEqual(regionsOnPage(b0, 3))
    const removed = withBorders(b, { edits: { [S]: null } })
    expect(regionsOnPage(removed, 3).map((r) => r.parts[0].box[3])).toEqual([0.496])
    // Started again at the same place: the same border.
    expect(ids(started(removed, 3, 0.5), 3)).toEqual(['p3-r1', S])
  })
})

describe('Join with the lesson above', () => {
  const pages = {
    3: scan([diagram('r1', [0.1, 0.1, 0.9, 0.5]), diagram('r2', [0.1, 0.51, 0.9, 0.9])]),
  }

  it('makes one lesson of two, and can be undone', () => {
    const b = book(pages)
    const [, r2] = regionsOnPage(b, 3)
    const c = joinAbove(b, r2)!
    const one = withBorders(b, c)
    expect(regionsOnPage(one, 3).map((r) => [r.id, r.parts])).toEqual([
      ['p3-r1', [{ page: 3, box: [0.1, 0.1, 0.9, 0.9] }]],
    ])
    expect(regionsOnPage(withBorders(one, undoOf(b, c)), 3)).toEqual(regionsOnPage(b, 3))
  })

  it('goes over to the next column and page', () => {
    const b = book({
      3: scan([diagram('r1', [0.05, 0.1, 0.48, 0.9]), diagram('r2', [0.52, 0.1, 0.95, 0.9])]),
      4: scan([diagram('r1', [0.05, 0.1, 0.48, 0.9])]),
    })
    const joined = (r: string, page: number) => {
      const region = regionsOnPage(b, page).find((q) => q.id === r)!
      return Object.values(joinAbove(b, region)!.edits!)[0]!.parts.map((p) => [p.page, p.box[0]])
    }
    expect(joined('p3-r2', 3)).toEqual([
      [3, 0.05],
      [3, 0.52],
    ])
    expect(joined('p4-r1', 4)).toEqual([
      [3, 0.52],
      [4, 0.05],
    ])
  })

  it('takes a start of the reader’s own away again', () => {
    const b0 = book(pages)
    const b = started(b0, 3, 0.3)
    const s = regionsOnPage(b, 3).find((r) => r.id === S)!
    expect(regionsOnPage(withBorders(b, joinAbove(b, s)!), 3)).toEqual(regionsOnPage(b0, 3))
  })

  it('says why it can’t with nothing above, or once a lesson was made from the border', () => {
    const why = (b: Book, n: number) =>
      (joinWithAbove(b, regionsOnPage(b, 3)[n]) as { why: string }).why
    expect(why(book(pages), 0)).toMatch(/^Page 2 hasn’t been looked at yet/) // not looked at yet
    expect(why(book({ ...pages, 2: scan([]) }), 0)).toMatch(/^There is no lesson above it/)
    expect(why(book(pages, { lessons: { 'p3-r2': 'l' } }), 1)).toMatch(
      /^A lesson was made from it already/,
    )
    expect(joinAbove(book(pages), regionsOnPage(book(pages), 3)[0])).toBeNull()
  })

  describe('with borders the reader drew', () => {
    const drew = (id: string, page: number, box: PageBox): BookRegion => ({
      id: `p${page}-${id}`,
      page,
      parts: [{ page, box }],
      boardBox: null,
      kind: 'lesson',
      score: 1,
      origin: 'drawn',
    })
    const shown = (b: Book, page: number) =>
      regionsOnPage(b, page).map((r) => [r.id, r.origin, r.parts.map((q) => [q.page, q.box[1]])])
    /** Joins the border and checks that Undo brings everything back. */
    const join = (b: Book, id: string, page: number) => {
      const c = joinAbove(
        b,
        regionsOnPage(b, page).find((r) => r.id === id)!,
      )!
      const after = withBorders(b, c)
      const back = withBorders(after, undoOf(b, c))
      for (const p of [3, 4]) expect(regionsOnPage(back, p)).toEqual(regionsOnPage(b, p))
      return after
    }
    const found = { 3: scan([diagram('r1', [0.1, 0.1, 0.9, 0.4])]), 4: scan([]) }

    it('joins one to a border that was found, and the other way round', () => {
      const under = book(found, { drawn: { 3: [drew('d1', 3, [0.1, 0.6, 0.9, 0.9])] } })
      const one = join(under, 'p3-d1', 3)
      expect(shown(one, 3)).toEqual([['p3-r1', 'adjusted', [[3, 0.1], [3, 0.6]]]]) // prettier-ignore
      expect(one.drawn[3]).toEqual([])

      const over = book({ 3: scan([diagram('r1', [0.1, 0.6, 0.9, 0.9])]), 4: scan([]) }, {
        drawn: { 3: [drew('d1', 3, [0.1, 0.1, 0.9, 0.4])] },
      }) // prettier-ignore
      expect(shown(join(over, 'p3-r1', 3), 3)).toEqual([
        ['p3-d1', 'drawn', [[3, 0.1], [3, 0.6]]], // prettier-ignore
      ])
    })

    it('joins two of them, on one page or over a page break', () => {
      const [a, b] = [drew('d1', 3, [0.1, 0.1, 0.9, 0.3]), drew('d2', 3, [0.1, 0.5, 0.9, 0.8])]
      const c = drew('d3', 4, [0.1, 0.1, 0.9, 0.3])
      const all = book({ 3: scan([]), 4: scan([]) }, { drawn: { 3: [a, b], 4: [c] } })
      const two = join(all, 'p3-d2', 3)
      expect(shown(two, 3)).toEqual([['p3-d1', 'drawn', [[3, 0.1], [3, 0.5]]]]) // prettier-ignore
      const three = join(two, 'p4-d3', 4)
      expect(three.drawn[4]).toEqual([])
      expect(shown(three, 3)[0][2]).toEqual([[3, 0.1], [3, 0.5], [4, 0.1]]) // prettier-ignore
    })

    it('makes one longer with a border started outside every other', () => {
      const b = started(
        book({ 3: scan([]) }, { drawn: { 3: [drew('d1', 3, [0.1, 0.1, 0.9, 0.3])] } }),
        3,
        0.5,
      )
      expect(ids(b, 3)).toEqual([S, 'p3-d1'])
      expect(shown(join(b, S, 3), 3)).toEqual([
        ['p3-d1', 'drawn', [[3, 0.1], [3, 0.5]]], // prettier-ignore
      ])
    })

    it('stops at 20 parts', () => {
      const long = (n: number) => ({
        ...drew('d1', 3, [0.1, 0.1, 0.2, 0.2]),
        parts: Array.from({ length: n }, (_, k) => ({
          page: 3,
          box: [0.1, 0.1 + 0.02 * (k % 2), 0.2, 0.2] as PageBox,
        })),
      })
      const with20 = (n: number) =>
        book({ 3: scan([]), 4: scan([]) }, {
          drawn: { 3: [long(n)], 4: [drew('d2', 4, [0.1, 0.1, 0.9, 0.3])] },
        }) // prettier-ignore
      const d2 = (b: Book) => regionsOnPage(b, 4)[0]
      expect(joinAbove(with20(19), d2(with20(19)))!.drawn![3][0].parts).toHaveLength(20)
      expect(joinWithAbove(with20(20), d2(with20(20)))).toEqual({
        why: 'That makes 21 parts. The most is 20.',
      })
    })
  })
})

describe('a border the reader changed', () => {
  const top = (b: Book) => regionsOnPage(b, 3).find((r) => r.id === 'p3-r1')!.parts[0].box
  const resized = (b: Book, y1: number) => {
    const r = regionsOnPage(b, 3).find((q) => q.id === 'p3-r1')!
    const [x0, y0, x1] = r.parts[0].box
    return withRegion(b, asLeft(b, { ...r, parts: [{ page: 3, box: [x0, y0, x1, y1] }] }))
  }
  const b0 = book({ 3: scan([diagram('r1', [0.1, 0.1, 0.9, 0.9])]) })

  it('stays as it is, also when a start had cut it', () => {
    const cut = started(b0, 3, 0.4)
    expect(top(cut)[3]).toBeCloseTo(0.396)
    const larger = resized(cut, 0.5)
    expect(top(larger)[3]).toBe(0.5)
    // Also when the border under it was removed, and only a strip of the board was left.
    const strip = withBorders(started(b0, 3, 0.15), { edits: { [S]: null } })
    expect(top(strip)[3]).toBeCloseTo(0.146)
    expect(top(resized(strip, 0.5))[3]).toBe(0.5)
    // A new start in it does cut it.
    expect(top(started(larger, 3, 0.3, 1))[3]).toBeCloseTo(0.296)
  })

  it('is split again where it was split before', () => {
    const removed = withBorders(started(b0, 3, 0.4), { edits: { [S]: null } })
    const again = started(resized(removed, 0.9), 3, 0.4, 1)
    expect(regionsOnPage(again, 3).map((r) => r.parts[0].box.slice(1, 4))).toEqual([
      [0.1, 0.9, 0.396],
      [0.4, 0.9, 0.9],
    ])
  })

  it('is made longer when the one under it joins it', () => {
    const b = resized(started(b0, 3, 0.4), 0.35)
    const s = regionsOnPage(b, 3).find((r) => r.id === S)!
    const c = joinAbove(b, s)!
    const one = withBorders(b, c)
    expect(regionsOnPage(one, 3).map((r) => r.id)).toEqual(['p3-r1'])
    expect(top(one)).toEqual([0.1, 0.1, 0.9, 0.9])
    expect(regionsOnPage(withBorders(one, undoOf(b, c)), 3)).toEqual(regionsOnPage(b, 3))
  })

  it('goes back when it could not be saved', () => {
    const [r1] = regionsOnPage(b0, 3)
    const drawn = { ...r1, id: 'p3-d1', origin: 'drawn' as const }
    const moved = { ...drawn, parts: [{ page: 3, box: [0, 0, 0.5, 0.5] as PageBox }] }
    const with1 = withRegion(b0, drawn)
    expect(withRegionOf(resized(b0, 0.5), b0, r1).edits).toEqual({})
    expect(withRegionOf(with1, b0, drawn).drawn[3]).toEqual([])
    expect(withRegionOf(withRegion(with1, moved), with1, moved)).toEqual(with1)
    expect(withRegionOf(withRegion(with1, drawn, true), with1, drawn)).toEqual(with1)
  })

  it('never starts inside a diagram, which would leave a strip of the board above it', () => {
    const on = { x: 0.5, y: 0.14 } // the second rank
    expect(diagramTop(b0, 3, on)).toBe(0.1)
    expect(startLessons(b0, [{ page: 3, ...on, y: diagramTop(b0, 3, on)! }])).toBeNull()
    expect(diagramTop(b0, 3, { x: 0.5, y: 0.6 })).toBeNull()
  })
})

describe('a game whose title stands over two columns', () => {
  const two: FoundRegion = {
    ...game('t1-114', [0.04, 0.22, 0.48, 0.94]),
    boxes: [
      [0.04, 0.22, 0.48, 0.94],
      [0.51, 0.22, 0.95, 0.94],
    ],
    title: [0.25, 0.11, 0.75, 0.2],
  }
  const b = book({ 3: scan([two]) })

  it('has one border for each column, and a start in its title says nothing new', () => {
    expect(regionsOnPage(b, 3)[0].parts.map((p) => p.box)).toEqual(two.boxes)
    expect(startLessons(b, [{ page: 3, x: 0.3, y: 0.11 }])).toBeNull()
    expect(startLessons(b, [{ page: 3, x: 0.1, y: 0.225 }])).toBeNull()
    // Also one the reader had shown before the title was found.
    const before = started(book({ 3: scan([]) }), 3, 0.223)
    expect(ids({ ...before, pages: b.pages }, 3)).toEqual(['p3-t1-114'])
  })

  it('takes the place of the wide border it had, also when that was removed', () => {
    const wide = game('t1-114', [0.04, 0.11, 0.95, 0.94])
    const old = { pages: { 3: scan([wide], { rules: 4 }) }, edits: {}, drawn: {} }
    expect(keepIds(old, 3, scan([two])).regions[0].id).toBe('t1-114')
    const gone = { ...old, edits: { 'p3-t1-114': null } }
    const now = keepIds(gone, 3, scan([two]))
    expect(ids(book({ 3: now }, { edits: gone.edits }), 3)).toEqual(['p3-t1-114b'])
  })
})

describe('a page looked at again', () => {
  it('keeps the ids of its lessons, whatever their new order', () => {
    const at = (id: string, x: number, y: number): FoundRegion => ({
      ...diagram(id, [x, y, x + 0.4, y + 0.3]),
      boardBox: [x + 0.05, y + 0.02, x + 0.35, y + 0.2],
    })
    const old = scan([
      at('r1', 0.55, 0.1),
      at('r2', 0.05, 0.3),
      game('t1-700', [0.05, 0.7, 0.95, 0.9]),
    ])
    const now = scan([
      at('r1', 0.05, 0.3),
      at('r2', 0.55, 0.1),
      at('r3', 0.55, 0.5),
      game('t2-701', [0.05, 0.701, 0.5, 0.9]),
    ])
    const b = book({ 3: old })
    expect(keepIds(b, 3, now).regions.map((r) => r.id)).toEqual(['r2', 'r1', 'r3', 't1-700'])
    expect(keepIds(b, 4, now)).toBe(now)
    // One that was not there before never takes the id of one that is gone.
    expect(keepIds(b, 3, scan([at('r1', 0.55, 0.6)])).regions[0].id).toBe('r1b')
  })

  describe('where the reader had removed a border', () => {
    // Two exercises in the right column, whose borders ran over the whole page at first.
    const wide = (id: string, y: number): FoundRegion => ({
      ...diagram(id, [0.06, y, 0.98, y + 0.38]),
      boardBox: [0.58, y, 0.94, y + 0.23],
    })
    const own = (id: string, y: number): FoundRegion => ({
      ...wide(id, y),
      boxes: [[0.53, y - 0.04, 0.98, y + 0.32]],
    })
    const right = scan([own('r1', 0.2), own('r2', 0.58)])
    const looked = (over: Partial<Book>, old: PageScan, now = right) => {
      const b = book({ 3: old }, over)
      return ids({ ...b, pages: { 3: keepIds(b, 3, now) } }, 3)
    }
    const both = { edits: { 'p3-r1': null, 'p3-r2': null } }

    it('shows the new one when the removed one had another shape', () => {
      const old = scan([wide('r1', 0.2), wide('r2', 0.58)], { rules: 2 })
      expect(looked(both, old)).toEqual(['p3-r1b', 'p3-r2b'])
      expect(looked({ edits: { 'p3-r1': null } }, old)).toEqual(['p3-r1b', 'p3-r2'])
    })

    it('keeps it away when the new one is the same', () => {
      const old = { ...right, rules: 2 }
      expect(looked(both, old)).toEqual([])
      expect(looked(both, { ...right, rules: RULES })).toEqual([])
      expect(looked(both, { regions: right.regions, lead: null })).toEqual([])
    })

    it('shows it also when the page was looked at again before this was fixed', () => {
      // Then the new border had the removed one's id, and its shape was gone.
      const old = { ...right, rules: 3 }
      expect(looked(both, old)).toEqual(['p3-r1b', 'p3-r2b'])
      // Not where the reader has a border of their own instead.
      const drawn: BookRegion = {
        id: 'p2-d1',
        page: 2,
        parts: [
          { page: 2, box: [0.1, 0.5, 0.9, 0.9] },
          { page: 3, box: [0.5, 0.1, 1, 0.55] },
        ],
        boardBox: null,
        kind: 'lesson',
        score: 1,
        origin: 'drawn',
      }
      expect(looked({ ...both, drawn: { 2: [drawn] } }, old)).toEqual(['p3-r2b'])
    })
  })
})

describe('reading order and books from before', () => {
  it('a game across both columns comes after both columns above it', () => {
    const across = {
      ...game('t1-500', [0.05, 0.5, 0.48, 0.95]),
      boxes: [
        [0.05, 0.5, 0.48, 0.95],
        [0.52, 0.5, 0.95, 0.95],
      ] as PageBox[],
    }
    const b = book({
      3: scan([
        across,
        diagram('r2', [0.52, 0.1, 0.95, 0.45]),
        diagram('r1', [0.05, 0.1, 0.48, 0.45]),
      ]),
    })
    expect(lessonsInReadingOrder(b, 3).map((r) => r.id)).toEqual(['p3-r1', 'p3-r2', 'p3-t1-500'])
  })

  it('pages found with older rules stay as they are until the reader asks to look again', () => {
    const old: PageScan = { regions: [diagram('r1', [0.1, 0.1, 0.9, 0.9])], lead: null }
    const b = book({ 3: old })
    expect(hasOldScans(b)).toBe(true)
    expect(isStale(b, old)).toBe(false)
    const asked = { ...b, rules: RULES }
    expect(isStale(asked, old)).toBe(true)
    expect(isStale(asked, scan([]))).toBe(false)
    expect(hasOldScans(asked)).toBe(false)
    expect(isStale(b, undefined)).toBe(true)
  })
})
