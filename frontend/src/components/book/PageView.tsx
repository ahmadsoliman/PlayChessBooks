// SPDX-License-Identifier: GPL-3.0-or-later
// One page of a PDF book with a border around each lesson on it (PRD §24.2).
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { PageBox } from '../../lib/api'
import { isPuzzle, LOW_SCORE, MAX_PARTS, type BookMode, type BookRegion } from '../../lib/books'
import type { PuzzleRecord } from '../../lib/puzzles'
import { PUZZLE_TEXT } from '../puzzle/text'
import { drawPage, type OpenBook } from '../../lib/pdf'
import { openingPoint, type Area } from '../../lib/placeMenu'
import type { ProgressMap } from '../../lib/progress'
import { PAGE_LAYER, PAGE_SPOT, RegionMenu, type MenuSpot } from './RegionMenu'
import type { PageStatus } from './useLessonFinder'
import { useLessonCost } from '../../hooks/useLessonCost'
import { LessonCostMark } from '../billing/LessonCost'

export const MENU_BUTTON =
  'w-full rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-ink'

/** A menu button that can't be used now, greyed out, with the reason under it. It can still be
 * reached with the keyboard, so that a screen reader says why. */
function Unavailable({ label, why }: { label: string; why: string }) {
  return (
    <button
      type="button"
      aria-disabled="true"
      className="w-full cursor-not-allowed rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-faint focus-visible:outline-2 focus-visible:outline-ink"
    >
      {label}
      <span className="mt-0.5 block text-xs font-normal">{why}</span>
    </button>
  )
}

export type RegionAction =
  | 'lesson'
  | 'position'
  | 'open'
  | 'adjust'
  | 'remove'
  | 'extend' // add a part where the text goes on
  | 'shorten' // remove the last part
  | 'join' // make it a part of the lesson above
  | 'puzzle' // solve it as a puzzle

interface Props {
  open: OpenBook
  page: number
  width: number
  aspect: number // height / width
  bookmarked: boolean
  /** The region of the lesson the reader just came back from, marked for a moment. */
  returned: string | null
  regions: BookRegion[] // every region with a part on this page
  status?: PageStatus
  lessons: Record<string, string>
  /** How far the reader got in each lesson, by lesson id. */
  progress: ProgressMap
  /** The border whose menu is open, and where on which page it was opened. */
  selected: MenuSpot | null
  /** The part of the screen a border's menu may use. */
  menuArea: () => Area
  /** The lesson under the pointer: all its parts light up, on every page. */
  hovered: string | null
  drawing: boolean
  onVisible: (page: number, ratio: number) => void
  onSelect: (spot: MenuSpot | null) => void
  onHover: (id: string | null) => void
  onAction: (region: BookRegion, action: RegionAction) => void
  /** `end` is where the pointer let go: the new border's menu opens there. */
  onDraw: (page: number, box: PageBox, end: { x: number; y: number }) => void
  onAdjust: (region: BookRegion, part: number, box: PageBox) => void
  onRetry: (page: number) => void
  /** Why "Join with the lesson above" can do nothing for this border; null when it can. */
  whyNoJoin: (region: BookRegion) => string | null
  /** A border starts at this point of the page (its picture is in `canvas`). */
  onStart: (at: { x: number; y: number }, canvas: HTMLCanvasElement) => void
  /** A click on the page outside every border, with no menu open. */
  onPage: (spot: MenuSpot) => void
  /** Lessons or puzzles: puzzles put "Solve" first, mark how each went and hide answers. */
  mode?: BookMode
  /** Puzzles tried, by region id. */
  puzzles?: Record<string, PuzzleRecord>
  /** The page holds the book's answers: covered in puzzle mode until the reader opens it. */
  answerPage?: boolean
  /** Mark the page as answers, or take the mark away. */
  onAnswers?: (page: number, on: boolean) => void
}

const pct = (n: number) => `${(n * 100).toFixed(3)}%`
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const norm = ([x0, y0, x1, y1]: PageBox): PageBox => [
  Math.min(x0, x1),
  Math.min(y0, y1),
  Math.max(x0, x1),
  Math.max(y0, y1),
]

export function PageView(p: Props) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(false)
  const [drawn, setDrawn] = useState(false)
  const [sketch, setSketch] = useState<PageBox | null>(null)
  // The border being adjusted: the one whose menu is open. When that menu is gone, so is this.
  const [adjusting, setEditing] = useState<{ spot: MenuSpot; box: PageBox } | null>(null)
  const editing = adjusting && adjusting.spot === p.selected ? adjusting : null
  // Without the plan: the free lessons left on the buttons that make one, or a lock.
  const cost = useLessonCost()
  const { page, onVisible } = p
  const puzzles = p.mode === 'puzzles'
  // Answers shown by the reader, under a diagram or on a page of answers.
  const [shown, setShown] = useState<Set<string>>(() => new Set())
  const show = (key: string) => setShown((s) => new Set(s).add(key))
  const solveButton = (r: BookRegion) =>
    isPuzzle(r) && (
      <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'puzzle')}>
        {p.puzzles?.[r.id] ? PUZZLE_TEXT.solveAgain : PUZZLE_TEXT.solve}
      </button>
    )
  const joinButton = (r: BookRegion) => {
    const why = p.whyNoJoin(r)
    const label = 'Join with the lesson above'
    if (why) return <Unavailable label={label} why={why} />
    return (
      <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'join')}>
        {label}
      </button>
    )
  }

  // Draw the page only while it is near the screen; far pages give their memory back.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const nearby = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      rootMargin: '1200px 0px',
    })
    const seen = new IntersectionObserver(([e]) => onVisible(page, e.intersectionRatio), {
      threshold: [0, 0.25, 0.5, 0.75, 1],
    })
    nearby.observe(el)
    seen.observe(el)
    return () => {
      nearby.disconnect()
      seen.disconnect()
    }
  }, [page, onVisible])

  useEffect(() => {
    const c = canvas.current
    if (!near || !c) return
    let live = true
    void p.open.doc
      .getPage(page)
      .then((pg) => drawPage(pg, c, p.width))
      .then(() => live && setDrawn(true))
      .catch(() => {})
    return () => {
      live = false
      setDrawn(false)
      c.width = c.height = 0
    }
  }, [near, page, p.open, p.width])

  const at = (e: ReactPointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect()
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]
  }

  // Drawing a border by hand.
  const drawStart = (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const [x, y] = at(e)
    setSketch([x, y, x, y])
  }
  const drawMove = (e: ReactPointerEvent) => {
    if (!sketch) return
    const [x, y] = at(e)
    setSketch([sketch[0], sketch[1], x, y])
  }
  // The end is where the pointer let go: while the page is busy, `sketch` can miss the last moves.
  const drawEnd = (e: ReactPointerEvent) => {
    if (!sketch) return
    const [x, y] = at(e)
    const b = norm([sketch[0], sketch[1], x, y])
    setSketch(null)
    if (b[2] - b[0] > 0.05 && b[3] - b[1] > 0.05) p.onDraw(page, b, { x, y })
  }

  // Opening a border's menu, where the reader clicked or tapped it.
  const spotOf = (
    e: ReactMouseEvent<HTMLButtonElement>,
    id: string,
    part: number,
    keyboard: boolean,
  ): MenuSpot => {
    const { clientX, clientY } = e
    const border = e.currentTarget.getBoundingClientRect()
    const { x, y } = openingPoint({ clientX, clientY, keyboard }, border, p.menuArea())
    const r = box.current!.getBoundingClientRect()
    const spot = { id, page, part, x: (x - r.left) / r.width, y: (y - r.top) / r.height }
    return keyboard ? { ...spot, byKey: true } : spot
  }

  // What a press on the page outside every border did: closed the open menu, or nothing yet, so
  // that the click after it can open the page's own menu.
  const free = useRef(false)
  const startHere = (label: string) => (
    <button
      className={MENU_BUTTON}
      onClick={() => p.selected && canvas.current && p.onStart(p.selected, canvas.current)}
    >
      {label}
    </button>
  )

  // Moving a corner of a border.
  const corner = (k: 0 | 1 | 2 | 3) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!editing || !e.currentTarget.hasPointerCapture(e.pointerId)) return
      const [x, y] = at(e)
      const b = [...editing.box] as PageBox
      if (k === 0 || k === 3) b[0] = x
      else b[2] = x
      if (k === 0 || k === 1) b[1] = y
      else b[3] = y
      setEditing({ ...editing, box: b })
    },
  })

  return (
    <div
      ref={box}
      id={`page-${page}`}
      data-testid={`page-${page}`}
      aria-label={`Page ${page}`}
      role="region"
      className="relative mx-auto scroll-mt-24 bg-white shadow-lift"
      style={{ width: p.width, height: Math.round(p.width * p.aspect) }}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      {p.bookmarked && (
        <svg
          data-testid="bookmark-ribbon"
          aria-hidden="true"
          viewBox="0 0 20 32"
          className="pointer-events-none absolute -top-1 left-5 z-10 h-10 w-6 drop-shadow"
        >
          <path d="M0 0h20v32l-10-7-10 7z" fill="var(--marker)" />
        </svg>
      )}
      {!drawn && (
        <span className="absolute inset-0 m-auto h-fit w-fit text-sm text-stone-400 dark:text-stone-600">
          Page {page}
        </span>
      )}

      <div
        {...{ [PAGE_LAYER]: true }}
        className={`absolute inset-0 ${p.drawing ? 'cursor-crosshair touch-none' : ''}`}
        onPointerDown={(e) => {
          free.current = !p.drawing && !p.selected && e.target === e.currentTarget
          if (editing) return // a press beside the border must not lose its new size
          if (p.drawing) drawStart(e)
          // A tap on the page outside any border closes the open menu.
          else if (e.target === e.currentTarget) p.onSelect(null)
        }}
        onClick={(e) => {
          if (!free.current || e.target !== e.currentTarget) return
          free.current = false
          const r = e.currentTarget.getBoundingClientRect()
          const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
          p.onPage({ id: PAGE_SPOT, page, part: 0, x, y })
        }}
        onPointerMove={drawMove}
        onPointerUp={drawEnd}
      >
        {p.regions.map((r) => {
          const parts = r.parts.flatMap((part, n) => (part.page === page ? [{ ...part, n }] : []))
          const mine = r.page === page
          const done = Boolean(p.lessons[r.id])
          const state = done ? (p.progress[p.lessons[r.id]]?.status ?? 'new') : null
          const tried = puzzles && isPuzzle(r) ? p.puzzles?.[r.id]?.result : undefined
          const label =
            puzzles && isPuzzle(r)
              ? `Puzzle on page ${r.page}${tried ? `, ${tried}` : ''}`
              : `${r.kind === 'lesson' ? 'Lesson' : 'Position'} on page ${r.page}${
                  state === 'finished'
                    ? ', lesson done'
                    : state === 'started'
                      ? ', lesson started'
                      : done
                        ? ', already a lesson'
                        : ''
                }`
          return parts.map((part, i) => {
            const isOpen =
              p.selected?.id === r.id && p.selected.page === page && p.selected.part === part.n
            const isEditing = isOpen && editing !== null
            const save = () => {
              p.onAdjust(r, part.n, norm(editing!.box))
              p.onSelect(null)
            }
            const [x0, y0, x1, y1] = isEditing ? norm(editing.box) : part.box
            const low = r.score < LOW_SCORE && r.origin === 'found'
            return (
              <Fragment key={`${r.id}-${i}`}>
                <div
                  data-region={mine && i === 0 ? r.id : undefined}
                  data-tour="border"
                  className="absolute"
                  style={{ left: pct(x0), top: pct(y0), width: pct(x1 - x0), height: pct(y1 - y0) }}
                >
                  <button
                    type="button"
                    aria-label={label}
                    aria-expanded={isOpen}
                    data-testid="region"
                    data-kind={r.kind}
                    disabled={p.drawing}
                    data-linked={p.hovered === r.id ? 'true' : undefined}
                    // A key press on the button is a click too, one that counts no presses.
                    onClick={(e) => {
                      if (!editing)
                        p.onSelect(isOpen ? null : spotOf(e, r.id, part.n, e.detail === 0))
                    }}
                    onContextMenu={(e) => {
                      // A right-click opens the same menu as a click (and not the browser's).
                      if (p.drawing) return
                      e.preventDefault()
                      if (!editing) p.onSelect(spotOf(e, r.id, part.n, false))
                    }}
                    onPointerEnter={() => p.onHover(r.id)}
                    onPointerLeave={() => p.onHover(null)}
                    onFocus={() => p.onHover(r.id)}
                    onBlur={() => p.onHover(null)}
                    className={`region-border absolute inset-0 rounded-md ${
                      r.kind === 'lesson' ? 'region-lesson' : 'region-position'
                    } ${low ? 'region-low' : ''} ${p.selected?.id === r.id ? 'region-selected' : ''} ${
                      p.hovered === r.id ? 'region-linked' : ''
                    } ${
                      mine ? '' : 'region-continued'
                    } ${p.returned === r.id ? 'region-returned' : ''} ${
                      state === 'finished' ? 'region-finished' : ''
                    }`}
                  />
                  {state && mine && i === 0 && !puzzles && <LessonMark state={state} />}
                  {puzzles && mine && i === 0 && isPuzzle(r) && (
                    <PuzzleMark result={p.puzzles?.[r.id]?.result} />
                  )}
                  {isEditing &&
                    ([0, 1, 2, 3] as const).map((k) => (
                      <span
                        key={k}
                        {...corner(k)}
                        aria-hidden="true"
                        className="absolute z-[25] h-5 w-5 cursor-move touch-none rounded-full border-2 border-white bg-paper-ink shadow-lift"
                        style={{
                          left: k === 0 || k === 3 ? -10 : undefined,
                          right: k === 1 || k === 2 ? -10 : undefined,
                          top: k < 2 ? -10 : undefined,
                          bottom: k >= 2 ? -10 : undefined,
                        }}
                      />
                    ))}
                </div>
                {puzzles &&
                  mine &&
                  i === 0 &&
                  isPuzzle(r) &&
                  !shown.has(r.id) &&
                  !p.puzzles?.[r.id] &&
                  (() => {
                    // What is under the diagram and its task line may be the answer.
                    const top = r.boardBox![3] + 0.03
                    if (part.box[3] - top < 0.015) return null
                    return (
                      <div
                        data-testid="answer-cover"
                        className="pointer-events-none absolute z-[5] flex items-start justify-center rounded-md bg-sunken/80 backdrop-blur-[6px]"
                        style={{
                          left: pct(part.box[0]),
                          top: pct(top),
                          width: pct(part.box[2] - part.box[0]),
                          height: pct(part.box[3] - top),
                        }}
                      >
                        <button
                          type="button"
                          className="pointer-events-auto mt-1 rounded-full bg-surface px-2.5 py-0.5 text-xs font-medium shadow-lift"
                          onClick={() => show(r.id)}
                        >
                          {PUZZLE_TEXT.answerHidden}
                        </button>
                      </div>
                    )
                  })()}
                {isOpen && p.selected && (
                  <RegionMenu
                    spot={p.selected}
                    label={r.kind === 'lesson' ? 'Lesson' : 'Position'}
                    width={p.width}
                    area={p.menuArea}
                    onSave={isEditing ? save : undefined}
                    onClose={() => p.onSelect(null)}
                  >
                    {isEditing ? (
                      <>
                        <button className={MENU_BUTTON} onClick={save}>
                          Save the border
                        </button>
                        <button className={MENU_BUTTON} onClick={() => p.onSelect(null)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        {puzzles && solveButton(r)}
                        {done && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'open')}>
                            Open the lesson
                          </button>
                        )}
                        {r.kind === 'lesson' && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'lesson')}>
                            {done ? 'Make the lesson again' : 'Turn into a lesson'}
                            <LessonCostMark cost={cost} />
                          </button>
                        )}
                        {!r.titled && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'position')}>
                            Just load the position
                          </button>
                        )}
                        {!puzzles && r.kind === 'position' && solveButton(r)}
                        {r.kind === 'position' && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'lesson')}>
                            Read its text as a lesson
                            <LessonCostMark cost={cost} />
                          </button>
                        )}
                        {!p.selected.byKey && startHere('Split here')}
                        {joinButton(r)}
                        <button
                          className={MENU_BUTTON}
                          onClick={() => setEditing({ spot: p.selected!, box: part.box })}
                        >
                          Adjust the border
                        </button>
                        {r.kind === 'lesson' &&
                          (r.parts.length < MAX_PARTS ? (
                            <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'extend')}>
                              Add where it goes on
                            </button>
                          ) : (
                            <Unavailable
                              label="Add where it goes on"
                              why={`It has ${MAX_PARTS} parts, the most it can.`}
                            />
                          ))}
                        {r.parts.length > 1 && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'shorten')}>
                            Remove its last part
                          </button>
                        )}
                        <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'remove')}>
                          Remove this border
                        </button>
                        {low && (
                          <p className="px-3 pt-1 pb-1.5 text-xs text-ink-faint">
                            This border is a guess. Check it first.
                          </p>
                        )}
                      </>
                    )}
                  </RegionMenu>
                )}
              </Fragment>
            )
          })
        })}
        {p.selected?.id === PAGE_SPOT && p.selected.page === page && (
          <RegionMenu
            spot={p.selected}
            label="Page"
            width={p.width}
            area={p.menuArea}
            onClose={() => p.onSelect(null)}
          >
            {startHere('Start a border here')}
            {puzzles && p.onAnswers && (
              <button
                className={MENU_BUTTON}
                onClick={() => {
                  p.onSelect(null)
                  p.onAnswers!(page, !p.answerPage)
                }}
              >
                {p.answerPage ? PUZZLE_TEXT.answersNot : PUZZLE_TEXT.answersHere}
              </button>
            )}
          </RegionMenu>
        )}
        {sketch && (
          <div
            className="region-border region-lesson absolute rounded-md"
            style={(() => {
              const [x0, y0, x1, y1] = norm(sketch)
              return { left: pct(x0), top: pct(y0), width: pct(x1 - x0), height: pct(y1 - y0) }
            })()}
          />
        )}
      </div>

      {puzzles && p.answerPage && !shown.has('page') && (
        <div
          data-testid="answers-cover"
          className="absolute inset-0 z-[26] flex flex-col items-center justify-center gap-3 rounded bg-sunken/85 backdrop-blur-md"
        >
          <p className="font-medium">{PUZZLE_TEXT.answersHidden}</p>
          <button
            className="rounded-full bg-surface px-4 py-1.5 text-sm font-medium shadow-lift"
            onClick={() => show('page')}
          >
            {PUZZLE_TEXT.showAnswers}
          </button>
        </div>
      )}
      {p.status === 'finding' && (
        <span className="absolute top-2 right-2 rounded-full bg-surface/90 px-2.5 py-1 text-xs text-ink-soft shadow-lift">
          Looking for lessons…
        </span>
      )}
      {p.status === 'failed' && (
        <button
          onClick={() => p.onRetry(page)}
          className="absolute top-2 right-2 rounded-full bg-surface px-3 py-1 text-xs font-medium text-red-800 shadow-lift"
        >
          Couldn't look for lessons. Retry
        </button>
      )}
    </div>
  )
}

/** The mark on a puzzle in puzzle mode: solved, missed, or not tried yet. */
function PuzzleMark({ result }: { result?: PuzzleRecord['result'] }) {
  const base =
    'pointer-events-none absolute -top-3 -right-3 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold shadow-lift'
  if (!result)
    return (
      <span
        aria-hidden="true"
        data-testid="puzzle-mark"
        data-state="new"
        className={`${base} border border-line bg-surface text-ink-faint`}
      >
        ?
      </span>
    )
  return (
    <span
      aria-hidden="true"
      data-testid="puzzle-mark"
      data-state={result}
      className={`${base} ${result === 'solved' ? 'bg-green-700' : 'bg-red-700'} text-surface`}
    >
      {result === 'solved' ? '✓' : '✗'}
    </span>
  )
}

/** The mark on a region that is a lesson: made (not opened yet), started, or done. */
function LessonMark({ state }: { state: 'new' | 'started' | 'finished' }) {
  const base =
    'pointer-events-none absolute -top-3 -right-3 flex h-6 items-center gap-1 rounded-full px-2 text-xs font-semibold whitespace-nowrap shadow-lift'
  if (state === 'finished')
    return (
      <span
        aria-hidden="true"
        data-testid="lesson-mark"
        data-state={state}
        className={`${base} bg-green-700 text-surface`}
      >
        ✓ Done
      </span>
    )
  return (
    <span
      aria-hidden="true"
      data-testid="lesson-mark"
      data-state={state}
      className={`${base} ${state === 'started' ? 'border border-primary bg-surface text-primary' : 'bg-paper-ink text-white'}`}
    >
      {state === 'started' ? 'Started' : 'Lesson'}
    </span>
  )
}
