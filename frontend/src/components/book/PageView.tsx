// SPDX-License-Identifier: GPL-3.0-or-later
// One page of a PDF book with a border around each lesson on it (PRD §24.2).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { PageBox } from '../../lib/api'
import { keepInView } from '../../lib/keepInView'
import { LOW_SCORE, type BookRegion } from '../../lib/books'
import { drawPage, type OpenBook } from '../../lib/pdf'
import type { ProgressMap } from '../../lib/progress'
import type { PageStatus } from './useLessonFinder'
import { useLessonCost } from '../../hooks/useLessonCost'
import { LessonCostMark } from '../billing/LessonCost'

/** Stable ref callback: keeps the region menu on screen and brings it into view once. */
function revealMenu(el: HTMLDivElement | null) {
  keepInView(el)
  el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
export const MENU_BUTTON =
  'w-full rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-ink'

export type RegionAction =
  | 'lesson'
  | 'position'
  | 'open'
  | 'adjust'
  | 'remove'
  | 'extend' // add a part where the text goes on
  | 'shorten' // remove the last part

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
  selected: string | null
  /** The lesson under the pointer: all its parts light up, on every page. */
  hovered: string | null
  drawing: boolean
  onVisible: (page: number, ratio: number) => void
  onSelect: (id: string | null) => void
  onHover: (id: string | null) => void
  onAction: (region: BookRegion, action: RegionAction) => void
  onDraw: (page: number, box: PageBox) => void
  onAdjust: (region: BookRegion, box: PageBox) => void
  onRetry: (page: number) => void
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
  const [editing, setEditing] = useState<{ id: string; box: PageBox } | null>(null)
  // Without the plan: the free lessons left on the buttons that make one, or a lock.
  const cost = useLessonCost()
  const { page, onVisible } = p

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
  const drawEnd = () => {
    if (!sketch) return
    const b = norm(sketch)
    setSketch(null)
    if (b[2] - b[0] > 0.05 && b[3] - b[1] > 0.05) p.onDraw(page, b)
  }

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
        className={`absolute inset-0 ${p.drawing ? 'cursor-crosshair touch-none' : ''}`}
        onPointerDown={(e) => {
          if (p.drawing) drawStart(e)
          // A tap on the page outside any border closes the open menu.
          else if (e.target === e.currentTarget) p.onSelect(null)
        }}
        onPointerMove={drawMove}
        onPointerUp={drawEnd}
      >
        {p.regions.map((r) => {
          const parts = r.parts.filter((part) => part.page === page)
          const mine = r.page === page
          const done = Boolean(p.lessons[r.id])
          const state = done ? (p.progress[p.lessons[r.id]]?.status ?? 'new') : null
          const label = `${r.kind === 'lesson' ? 'Lesson' : 'Position'} on page ${r.page}${
            state === 'finished'
              ? ', lesson done'
              : state === 'started'
                ? ', lesson started'
                : done
                  ? ', already a lesson'
                  : ''
          }`
          return parts.map((part, i) => {
            const isEditing = editing?.id === r.id && mine && i === 0
            const [x0, y0, x1, y1] = isEditing ? norm(editing.box) : part.box
            const low = r.score < LOW_SCORE && r.origin === 'found'
            return (
              <div
                key={`${r.id}-${i}`}
                data-region={mine && i === 0 ? r.id : undefined}
                className="absolute"
                style={{ left: pct(x0), top: pct(y0), width: pct(x1 - x0), height: pct(y1 - y0) }}
              >
                <button
                  type="button"
                  aria-label={label}
                  aria-expanded={p.selected === r.id}
                  data-testid="region"
                  data-kind={r.kind}
                  disabled={p.drawing}
                  data-linked={p.hovered === r.id ? 'true' : undefined}
                  onClick={() => p.onSelect(p.selected === r.id ? null : r.id)}
                  onContextMenu={(e) => {
                    // A right-click opens the same menu as a click (and not the browser's).
                    if (p.drawing) return
                    e.preventDefault()
                    p.onSelect(r.id)
                  }}
                  onPointerEnter={() => p.onHover(r.id)}
                  onPointerLeave={() => p.onHover(null)}
                  onFocus={() => p.onHover(r.id)}
                  onBlur={() => p.onHover(null)}
                  className={`region-border absolute inset-0 rounded-md ${
                    r.kind === 'lesson' ? 'region-lesson' : 'region-position'
                  } ${low ? 'region-low' : ''} ${p.selected === r.id ? 'region-selected' : ''} ${
                    p.hovered === r.id ? 'region-linked' : ''
                  } ${
                    mine ? '' : 'region-continued'
                  } ${p.returned === r.id ? 'region-returned' : ''} ${
                    state === 'finished' ? 'region-finished' : ''
                  }`}
                />
                {state && mine && i === 0 && <LessonMark state={state} />}
                {isEditing &&
                  ([0, 1, 2, 3] as const).map((k) => (
                    <span
                      key={k}
                      {...corner(k)}
                      aria-hidden="true"
                      className="absolute h-5 w-5 cursor-move touch-none rounded-full border-2 border-white bg-paper-ink shadow-lift"
                      style={{
                        left: k === 0 || k === 3 ? -10 : undefined,
                        right: k === 1 || k === 2 ? -10 : undefined,
                        top: k < 2 ? -10 : undefined,
                        bottom: k >= 2 ? -10 : undefined,
                      }}
                    />
                  ))}
                {p.selected === r.id && mine && i === 0 && (
                  <div
                    role="dialog"
                    ref={revealMenu}
                    aria-label={r.kind === 'lesson' ? 'Lesson' : 'Position'}
                    className="absolute top-2 right-2 z-20 w-64 scroll-mt-24 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-1.5 text-ink shadow-lift"
                  >
                    {isEditing ? (
                      <>
                        <button
                          className={MENU_BUTTON}
                          onClick={() => {
                            p.onAdjust(r, norm(editing.box))
                            setEditing(null)
                          }}
                        >
                          Save the border
                        </button>
                        <button className={MENU_BUTTON} onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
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
                        <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'position')}>
                          Just load the position
                        </button>
                        {r.kind === 'position' && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'lesson')}>
                            Read its text as a lesson
                            <LessonCostMark cost={cost} />
                          </button>
                        )}
                        <button
                          className={MENU_BUTTON}
                          onClick={() => setEditing({ id: r.id, box: r.parts[0].box })}
                        >
                          Adjust the border
                        </button>
                        {r.kind === 'lesson' && (
                          <button className={MENU_BUTTON} onClick={() => p.onAction(r, 'extend')}>
                            Add where it goes on
                          </button>
                        )}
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
                  </div>
                )}
              </div>
            )
          })
        })}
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
