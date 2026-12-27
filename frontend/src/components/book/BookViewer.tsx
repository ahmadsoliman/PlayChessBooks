// SPDX-License-Identifier: GPL-3.0-or-later
// The book viewer (PRD §24.2): the PDF's pages with every lesson outlined. A lesson goes
// through the same review and reading as a photo (§24.4).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PageBox } from '../../lib/api'
import { SAVED_PDFS } from '../../lib/billing'
import {
  deleteBook,
  keepFile,
  lessonCount,
  nextRegion,
  openBooks,
  regionsByPage,
  saveEdit,
  saveLastPage,
  setBookmark,
  withBookmark,
  withoutLastPart,
  withPart,
  type Book,
  type BookRegion,
  type PageScan,
} from '../../lib/books'
import { bookPath, setPendingImport } from '../../lib/importSource'
import { lessonPath } from '../../lib/lessonPath'
import {
  cropRegion,
  looksScanned,
  regionText,
  sideFromText,
  type PageTextLayer,
} from '../../lib/pdf'
import { loadProgress, type ProgressMap } from '../../lib/progress'
import { lessonsAllowed, openPaywall } from '../../lib/paywall'
import { navigate } from '../../lib/router'
import { Link } from '../TopBar'
import { ThemeToggle } from '../ThemeToggle'
import './book.css'
import { BookmarkList, BookmarkToggle, BookmarksMenu } from './Bookmarks'
import { PageView, type RegionAction } from './PageView'
import type { MenuSpot } from './RegionMenu'
import { useLessonFinder } from './useLessonFinder'
import { scrollToShow, usePageScroll } from './usePageScroll'
import { keepInView } from '../../lib/keepInView'
import { onScreen } from '../../lib/placeMenu'

const NONE: BookRegion[] = []
const ZOOMS = [0.6, 0.8, 1, 1.25, 1.5, 2]
const QUIET =
  'rounded-full px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink disabled:opacity-40'

const startPage = (book: Book) => {
  const p = Number(new URLSearchParams(window.location.search).get('page'))
  return p >= 1 && p <= book.pageCount ? p : book.lastPage
}

/** The lesson the reader came back from, whose border is shown and marked on opening. */
const returnedFrom = () => new URLSearchParams(window.location.search).get('region')

/** "Next lesson" from the end of a lesson: go on to the lesson after this region. */
const nextAfter = () => new URLSearchParams(window.location.search).get('after')
/** ... from a lesson opened in the library: the next lesson's back button goes there too. */
const fromLibrary = () => new URLSearchParams(window.location.search).get('from') === 'library'

export function BookViewer({ initial }: { initial: Book }) {
  const [book, setBook] = useState(initial)
  const open = openBooks.get(book.id)!
  const [aspect, setAspect] = useState<number | null>(null)
  const [zoom, setZoom] = useState(2)
  const [avail, setAvail] = useState(() => Math.min(window.innerWidth - 24, 900))
  const [selected, setSelected] = useState<MenuSpot | null>(null)
  const [drawing, setDrawing] = useState(false)
  /** The lesson whose next part the reader is drawing ("Add where it goes on"). */
  const [extending, setExtending] = useState<BookRegion | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [menu, setMenu] = useState<'book' | 'bookmarks' | null>(null)
  const [returned, setReturned] = useState<string | null>(null)
  const column = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)

  /** Where a border's menu may be: over the pages, below the header, on screen. */
  const menuArea = useCallback(() => {
    const { left, top, right, bottom } = column.current!.getBoundingClientRect()
    const below = header.current?.getBoundingClientRect().bottom ?? 0
    return onScreen({ left, top: Math.max(top, below), right, bottom })
  }, [])

  const onScan = useCallback((page: number, scan: PageScan) => {
    setBook((b) => ({ ...b, pages: { ...b.pages, [page]: scan } }))
  }, [])
  const finder = useLessonFinder(book, open, onScan)
  const { want } = finder
  // Pages being searched for lessons now, for the line under the header.
  const finding = Object.entries(finder.status)
    .filter(([, st]) => st === 'finding')
    .map(([p]) => Number(p))
    .sort((a, b) => a - b)

  // How far the reader got in each of the book's lessons, for the marks on the pages. The
  // viewer opens again when the reader comes back from a lesson, so reading once is enough.
  const [progress, setProgress] = useState<ProgressMap>({})
  useEffect(() => {
    let live = true
    void loadProgress()
      .then((m) => live && setProgress(m))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  // Page size from page 1 (books keep one size); the column decides the width. Pages are
  // laid out only once both are known, so opening at a page lands on it.
  useEffect(() => {
    void open.doc.getPage(1).then((pg) => {
      const v = pg.getViewport({ scale: 1 })
      setAspect(v.height / v.width)
    })
  }, [open])
  useLayoutEffect(() => {
    const el = column.current
    if (!el) return
    setAvail(Math.min(el.clientWidth, 900))
    const ro = new ResizeObserver(([e]) => setAvail(Math.min(e.contentRect.width, 900)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const width = Math.round(avail * ZOOMS[zoom])

  // The page counter follows the scroll; the book opens at the page in the URL (where the
  // reader left off, or the page of the lesson they came back from).
  const { current, goTo } = usePageScroll({
    count: book.pageCount,
    ready: aspect !== null,
    start: startPage(initial),
    size: width,
    header,
    onOpened: () => {
      const id = returnedFrom()
      const el = id && document.querySelector(`[data-region="${CSS.escape(id)}"]`)
      if (!el) return
      // Bring the lesson into view, then mark it for a moment so it's easy to spot.
      const top = header.current?.getBoundingClientRect().bottom ?? 0
      window.scrollBy({
        top: scrollToShow(el.getBoundingClientRect(), top, window.innerHeight),
        behavior: 'instant',
      })
      setReturned(id)
    },
  })
  useEffect(() => {
    if (!returned) return
    const t = setTimeout(() => setReturned(null), 2400)
    return () => clearTimeout(t)
  }, [returned])

  const onVisible = useCallback(
    (page: number, ratio: number) => {
      if (ratio > 0) want(page)
    },
    [want],
  )

  // Remember the page, in the URL and the book.
  useEffect(() => {
    const t = setTimeout(() => {
      const url = new URL(window.location.href)
      url.searchParams.set('page', String(current))
      url.searchParams.delete('region')
      window.history.replaceState(null, '', url)
      void saveLastPage(book.id, current)
    }, 400)
    return () => clearTimeout(t)
  }, [current, book.id])

  const bookmarks = book.bookmarks ?? []
  const toggleBookmark = (page: number) => {
    const on = !bookmarks.includes(page)
    setBook((b) => ({ ...b, bookmarks: withBookmark(b.bookmarks, page, on) }))
    void setBookmark(book.id, page, on)
  }
  const jump = (page: number) => {
    setMenu(null)
    // A far jump is instant: a smooth one would draw every page on the way.
    goTo(page, Math.abs(page - current) <= 3)
  }

  const updateRegion = async (region: BookRegion, removed = false) => {
    await saveEdit(book.id, region, removed)
    setBook((b) => {
      if (region.origin === 'drawn') {
        const list = (b.drawn[region.page] ?? []).filter((r) => r.id !== region.id)
        return { ...b, drawn: { ...b.drawn, [region.page]: removed ? list : [...list, region] } }
      }
      return {
        ...b,
        edits: { ...b.edits, [region.id]: removed ? null : { ...region, origin: 'adjusted' } },
      }
    })
  }

  /** Cut the lesson out of the page and hand it to the review page (PRD §24.4). */
  const importRegion = async (region: BookRegion, positionOnly: boolean, backToLibrary = false) => {
    setBusy(region.id)
    setMessage(null)
    try {
      const [image, ...continuations] = await cropRegion(
        open.doc,
        positionOnly ? region.parts.slice(0, 1) : region.parts,
      )
      const layers = new Map<number, PageTextLayer>()
      for (const part of region.parts) layers.set(part.page, await finder.textOf(part.page))
      const scanned = [...layers.values()].some((l) => looksScanned(l.runs))
      const textLayer =
        positionOnly || scanned ? undefined : regionText(layers, region.parts, region.boardBox)
      await saveLastPage(book.id, region.page)
      setPendingImport({
        image,
        preview: URL.createObjectURL(image),
        continuations,
        textLayer,
        groupId: book.groupId,
        origin: {
          kind: 'pdf',
          bookId: book.id,
          title: book.title,
          page: region.page,
          regionId: region.id,
        },
        positionOnly,
        backToLibrary,
        sideHint: sideFromText(layers.get(region.page), region.boardBox),
      })
      navigate('/import/review')
    } catch {
      setMessage('This part of the page could not be cut out. Try adjusting the border.')
    } finally {
      setBusy(null)
    }
  }

  /** Open a lesson already made, with its page here to come back to. `next`: "Next lesson" only
   * passes through the book, so it takes the place of this screen in the browser's history. */
  const openLesson = (id: string, region: BookRegion, next?: { toLibrary: boolean }) => {
    const back = next?.toLibrary ? null : bookPath(book.id, region.page, region.id)
    navigate(lessonPath(id, { mode: 'study', back }), !!next)
  }

  // "Next lesson" at the end of a lesson: find the lesson after it (looking at the next pages
  // if needed) and open it, or take it to the board review if it isn't a lesson yet.
  const [after] = useState(nextAfter)
  const [toLibrary] = useState(fromLibrary)
  const next = useMemo(
    () => (after ? nextRegion(book, after, (p) => !!book.pages[p]) : null),
    [after, book],
  )
  const waiting = next && 'wait' in next ? next.wait : null
  const nextMessage = !after
    ? null
    : waiting !== null
      ? finder.status[waiting] === 'failed'
        ? `Page ${waiting} could not be looked at, so the next lesson wasn't found.`
        : 'Finding the next lesson…'
      : !next
        ? 'No more lessons were found in the next pages. Pick one on the page.'
        : null
  const wentOn = useRef(false)
  useEffect(() => {
    if (!next || wentOn.current) return
    if ('wait' in next) {
      if (finder.status[next.wait] !== 'failed') want(next.wait)
      return
    }
    wentOn.current = true
    const lessonId = book.lessons[next.region.id]
    if (lessonId) openLesson(lessonId, next.region, { toLibrary })
    // After this render: the import shows its progress on this screen.
    else queueMicrotask(() => void importRegion(next.region, false, toLibrary))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, finder.status, want])

  const onAction = (region: BookRegion, action: RegionAction) => {
    setSelected(null)
    if (action === 'open') openLesson(book.lessons[region.id], region)
    // Without the plan and with the free lessons used: the offer, not the board review.
    else if (action === 'lesson') {
      if (!lessonsAllowed()) openPaywall('lesson')
      else void importRegion(region, false)
    } else if (action === 'position') void importRegion(region, true)
    else if (action === 'remove') void updateRegion(region, true)
    else if (action === 'extend') {
      setDrawing(false)
      setExtending(region)
    } else if (action === 'shorten') void updateRegion(withoutLastPart(region))
  }

  const onDraw = (page: number, box: PageBox, end: { x: number; y: number }) => {
    if (extending) {
      void updateRegion(withPart(extending, { page, box }))
      setExtending(null)
      setSelected({ id: extending.id, page, part: extending.parts.length, ...end })
      return
    }
    const region: BookRegion = {
      id: `p${page}-d${Date.now().toString(36)}`,
      page,
      parts: [{ page, box }],
      boardBox: null,
      kind: 'lesson',
      score: 1,
      origin: 'drawn',
    }
    void updateRegion(region)
    setDrawing(false)
    setSelected({ id: region.id, page, part: 0, ...end })
  }

  const onAdjust = (region: BookRegion, part: number, box: PageBox) =>
    void updateRegion({
      ...region,
      parts: region.parts.map((q, n) => (n === part ? { ...q, box } : q)),
    })

  const [keepError, setKeepError] = useState<string | null>(null)
  const onKeep = async (keep: boolean) => {
    setKeepError(null)
    try {
      await keepFile(book.id, keep ? open.file : null)
      setBook((b) => ({ ...b, keepFile: keep }))
    } catch (e) {
      setKeepError(e instanceof Error ? e.message : 'Could not save the PDF. Please try again.')
    }
  }

  const pages = useMemo(
    () => Array.from({ length: book.pageCount }, (_, i) => i + 1),
    [book.pageCount],
  )
  const byPage = useMemo(() => regionsByPage(book), [book])
  const withLessons = pages.filter((p) => (lessonCount(book, p) ?? 0) > 0)
  const sizeMb = Math.max(1, Math.round(book.fileSize / 1024 / 1024))

  return (
    <div className="min-h-dvh bg-sunken text-ink">
      <header
        ref={header}
        className="sticky top-0 z-30 border-b border-line-soft bg-canvas/90 backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 sm:px-4">
          <Link to="/library" aria-label="Library" className={QUIET}>
            ←<span className="hidden sm:inline"> Library</span>
          </Link>
          <h1 className="sr-only min-w-0 flex-1 truncate font-book text-base font-semibold sm:not-sr-only lg:text-lg">
            {book.title}
          </h1>
          <form
            className="flex items-center gap-1 text-sm"
            onSubmit={(e) => {
              e.preventDefault()
              const input = e.currentTarget.elements.namedItem('page') as HTMLInputElement
              jump(Number(input.value))
            }}
          >
            <label className="sr-only" htmlFor="page-jump">
              Page
            </label>
            <input
              key={current}
              id="page-jump"
              name="page"
              type="number"
              min={1}
              max={book.pageCount}
              defaultValue={current}
              className="w-16 rounded-lg border border-line bg-surface px-2 py-1 text-right"
            />
            <span className="text-ink-faint">/ {book.pageCount}</span>
          </form>
          <BookmarkToggle
            page={current}
            on={bookmarks.includes(current)}
            onToggle={() => toggleBookmark(current)}
          />
          <BookmarksMenu
            open={menu === 'bookmarks'}
            onOpen={(o) => setMenu(o ? 'bookmarks' : null)}
            pages={bookmarks}
            current={current}
            lessonCount={(p) => lessonCount(book, p)}
            onJump={jump}
            onRemove={(p) => toggleBookmark(p)}
          />
          <button
            className={QUIET}
            aria-label="Zoom out"
            disabled={zoom === 0}
            onClick={() => setZoom(zoom - 1)}
          >
            −
          </button>
          <button
            className={QUIET}
            aria-label="Zoom in"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom(zoom + 1)}
          >
            +
          </button>
          <button
            className={`${QUIET} ${drawing ? '!bg-marker !text-on-marker' : ''}`}
            aria-pressed={drawing}
            onClick={() => {
              setDrawing(!drawing)
              setExtending(null)
              setSelected(null)
            }}
          >
            Draw a border
          </button>
          <div className="relative">
            <button
              className={QUIET}
              aria-expanded={menu === 'book'}
              onClick={() => setMenu(menu === 'book' ? null : 'book')}
            >
              Book ▾
            </button>
            {menu === 'book' && (
              <div
                role="dialog"
                aria-label="Book"
                ref={keepInView}
                className="absolute right-0 z-40 mt-1 w-72 max-w-[calc(100vw-1rem)] rounded-xl border border-line bg-surface p-3 text-sm shadow-lift"
              >
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={book.keepFile}
                    onChange={(e) => void onKeep(e.target.checked)}
                    className="mt-1"
                  />
                  <span>
                    Keep this PDF in your account ({sizeMb} MB), so it opens on any device without
                    choosing it again. The PDFs of your latest {SAVED_PDFS} books are saved.
                  </span>
                </label>
                {keepError && (
                  <p role="alert" className="mt-2 text-red-800">
                    {keepError}
                  </p>
                )}
                <button
                  className="mt-3 text-red-800 underline underline-offset-2"
                  onClick={() => {
                    void deleteBook(book.id).then(() => {
                      openBooks.delete(book.id)
                      navigate('/library')
                    })
                  }}
                >
                  Remove this book (its lessons stay)
                </button>
              </div>
            )}
          </div>
          <ThemeToggle />
        </div>
        {!drawing &&
          !extending &&
          !finder.error &&
          !message &&
          !nextMessage &&
          finding.length > 0 && (
            <p
              role="status"
              data-testid="finding-status"
              className="flex items-center gap-2 border-t border-line-soft px-4 py-1.5 text-sm text-ink-soft"
            >
              <span
                aria-hidden
                className="h-3 w-3 animate-spin rounded-full border-2 border-ink-soft border-t-transparent motion-reduce:animate-none"
              />
              Looking for lessons on{' '}
              {finding.length === 1
                ? `page ${finding[0]}`
                : `pages ${finding.slice(0, -1).join(', ')} and ${finding[finding.length - 1]}`}
              …
            </p>
          )}
        {(drawing || extending || finder.error || message || nextMessage) && (
          <p role="status" className="border-t border-line-soft px-4 py-1.5 text-sm text-ink-soft">
            {extending ? (
              <>
                Drag over the text where the lesson from page {extending.page} goes on, on this or a
                later page.{' '}
                <button className="underline underline-offset-2" onClick={() => setExtending(null)}>
                  Cancel
                </button>
              </>
            ) : drawing ? (
              'Drag over a page to draw a border around a lesson.'
            ) : (
              (message ?? nextMessage ?? finder.error)
            )}
          </p>
        )}
      </header>

      <div className="flex gap-4 px-3 py-4 sm:px-5">
        <nav
          aria-label="Bookmarks and pages with lessons"
          className="sticky top-16 hidden max-h-[calc(100dvh-5rem)] w-40 shrink-0 overflow-y-auto lg:block"
        >
          {bookmarks.length > 0 && (
            <div className="mb-5">
              <p className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">
                Bookmarks
              </p>
              <BookmarkList
                pages={bookmarks}
                current={current}
                lessonCount={(p) => lessonCount(book, p)}
                onJump={jump}
              />
            </div>
          )}
          <p className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">
            Lessons found
          </p>
          {withLessons.length === 0 && (
            <p className="text-sm text-ink-faint">None yet. Scroll through the book.</p>
          )}
          <ul className="space-y-0.5 text-sm">
            {withLessons.map((p) => (
              <li key={p}>
                <button
                  onClick={() => jump(p)}
                  aria-current={p === current ? 'page' : undefined}
                  className={`w-full rounded-lg px-2 py-1 text-left hover:bg-hover ${p === current ? 'bg-surface font-semibold' : ''}`}
                >
                  Page {p}
                  <span className="float-right text-ink-faint">{lessonCount(book, p)}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div
          ref={column}
          className="flex min-w-0 flex-1 flex-col items-center gap-4 overflow-x-auto"
        >
          {aspect !== null &&
            pages.map((p) => (
              <PageView
                key={p}
                open={open}
                page={p}
                width={width}
                aspect={aspect}
                bookmarked={bookmarks.includes(p)}
                returned={returned}
                regions={byPage.get(p) ?? NONE}
                status={finder.status[p]}
                lessons={book.lessons}
                progress={progress}
                selected={selected}
                menuArea={menuArea}
                hovered={drawing || extending ? null : hovered}
                drawing={drawing || extending !== null}
                onVisible={onVisible}
                onSelect={setSelected}
                onHover={setHovered}
                onAction={onAction}
                onDraw={onDraw}
                onAdjust={onAdjust}
                onRetry={finder.retry}
              />
            ))}
        </div>
      </div>
      {busy && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm text-canvas shadow-lift"
        >
          Cutting out the lesson…
        </div>
      )}
    </div>
  )
}
