// SPDX-License-Identifier: GPL-3.0-or-later
// The book viewer (PRD §24.2): the PDF's pages with every lesson outlined. A lesson goes
// through the same review and reading as a photo (§24.4).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PageBox } from '../../lib/api'
import { SAVED_PDFS } from '../../lib/billing'
import {
  asLeft,
  boardsInside,
  deleteBook,
  diagramTop,
  firstMissed,
  hasOldScans,
  isPuzzle,
  joinAbove,
  joinWithAbove,
  keepFile,
  lessonCount,
  nextPuzzle,
  nextRegion,
  openBooks,
  puzzleCounts,
  regionsByPage,
  regionsOnPage,
  RULES,
  saveAnswerPage,
  saveBorders,
  saveEdit,
  saveLastPage,
  saveMode,
  saveRules,
  setBookmark,
  startLessons,
  undoOf,
  withBookmark,
  withBorders,
  withoutLastPart,
  withPart,
  withRegion,
  withRegionOf,
  type Book,
  type BookMode,
  type BookRegion,
  type BorderChange,
  type PageScan,
} from '../../lib/books'
import { bookPath, setPendingImport } from '../../lib/importSource'
import { answersFromLines } from '../../lib/puzzles'
import { readPuzzle, setPendingPuzzle, type PuzzleStart } from '../../lib/puzzleStart'
import { PUZZLE_TEXT as T } from '../puzzle/text'
import { lessonPath } from '../../lib/lessonPath'
import {
  cropRegion,
  looksScanned,
  pageTextLayer,
  printTop,
  regionText,
  sideFromText,
  type PageTextLayer,
} from '../../lib/pdf'
import { loadProgress, type ProgressMap } from '../../lib/progress'
import { lessonsAllowed, openPaywall } from '../../lib/paywall'
import { navigate } from '../../lib/router'
import {
  lineAt,
  linesOf,
  similarTitles,
  startsAtMove1,
  titleTop,
  type TextLine,
} from '../../lib/titles'
import { Link } from '../TopBar'
import { ThemeToggle } from '../ThemeToggle'
import { HelpButton } from '../HelpButton'
import { ShortcutsSheet } from '../ShortcutsSheet'
import { Tour } from '../tour/Tour'
import { findSeen } from '../../lib/tour'
import { wakeServer } from '../../lib/wake'
import { useShortcutsSheet } from '../../store/shortcutsSheet'
import { useTour } from '../../store/tourStore'
import './book.css'
import { BookmarkList, BookmarkToggle, BookmarksMenu } from './Bookmarks'
import { PageView, type RegionAction } from './PageView'
import type { MenuSpot } from './RegionMenu'
import { useLessonFinder } from './useLessonFinder'
import { scrollToShow, usePageScroll } from './usePageScroll'
import { useCloseAway } from '../../hooks/useMenuClose'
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
/** "Next puzzle" from the puzzle screen: `puzzle`, or `missed` for a round of missed ones. */
const nextAs = () => new URLSearchParams(window.location.search).get('as')
/** ... from a lesson opened in the library: the next lesson's back button goes there too. */
const fromLibrary = () => new URLSearchParams(window.location.search).get('from') === 'library'

/** Where a lesson that starts at this line starts: just above it. The point is at the line's
 * left end, which is in the first column also for a title over two. */
const placeOf = (page: number, line: TextLine) => ({
  page,
  x: line.x0 + 0.005,
  y: Math.max(0, line.y0 - 0.004),
})

/** The tour's step about a border's menu shows the menu, as a click on the border opens it. */
function openMenuForTour() {
  const border = findSeen('border')
  if (!border || findSeen('border-menu')) return
  const { left, top, right, bottom } = border.area
  border.el.querySelector('button')?.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      detail: 1, // a click, not a key press
      clientX: left + Math.min(48, (right - left) / 2),
      clientY: top + Math.min(48, (bottom - top) / 2),
    }),
  )
}

/** Lessons or puzzles: how the book's borders are used. */
function ModeSwitch({
  label,
  mode,
  onChange,
  className,
}: {
  label: string
  mode: BookMode
  onChange: (m: BookMode) => void
  className: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`${className} rounded-full border border-line bg-sunken p-0.5 text-sm`}
    >
      {(['lessons', 'puzzles'] as const).map((m) => (
        <button
          key={m}
          aria-pressed={mode === m}
          onClick={() => onChange(m)}
          className={`rounded-full px-3 py-1 font-medium ${
            mode === m ? 'bg-primary text-on-primary' : 'text-ink-soft hover:bg-hover'
          }`}
        >
          {m === 'lessons' ? T.lessonsMode : T.puzzlesMode}
        </button>
      ))}
    </div>
  )
}

/** What the reader just changed about the borders, under the header, with a way back. */
interface Notice {
  text: string
  undo?: BorderChange
  /** Titles like the one just started at, on other pages. */
  alike?: { page: number; x: number; y: number }[]
}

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
  const [notice, setNotice] = useState<Notice | null>(null)
  const mode: BookMode = book.mode ?? 'lessons'
  const [suggestOff, setSuggestOff] = useState(false)
  const column = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  const bookMenu = useRef<HTMLDivElement>(null)
  useCloseAway(bookMenu, menu === 'book', () => setMenu(null))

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

  // A lesson may be made soon: when the book opens, and again when a border is picked or drawn.
  const picking = !!selected || drawing
  // The site's own books have all their lessons, so only a border needs the server.
  const reads = picking || !initial.shared
  useEffect(() => {
    if (reads) void wakeServer()
  }, [picking, reads])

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

  // "?" opens the help sheet, as on the lesson screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey) return
      if (useTour.getState().running) return
      if ((e.target as Element | null)?.matches?.('input, select, textarea, dialog *')) return
      e.preventDefault()
      useShortcutsSheet.getState().setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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

  /** Save a change to the book. When that fails (no connection, say), the page says so, and the
   * change must not show: false. */
  const saved = async (save: () => Promise<void>) => {
    setMessage(null)
    try {
      await save()
      return true
    } catch (e) {
      setNotice(null)
      setMessage(e instanceof Error ? e.message : 'This could not be saved. Please try again.')
      return false
    }
  }

  // The book as it is now, for work that takes a while.
  const now = useRef(book)
  useEffect(() => {
    now.current = book
  }, [book])

  /** Change borders (join, start, undo): saved first, then shown, so that what the reader sees
   * is what the book has when it is opened again. One change waits for the one before it.
   * Answers how to undo it; null when there is nothing to change, undefined when not saved. */
  const turn = useRef<Promise<unknown>>(Promise.resolve())
  const changeBorders = (make: (b: Book) => BorderChange | null) => {
    const mine = turn.current.then(async () => {
      const c = make(now.current)
      if (!c) return null
      const undo = undoOf(now.current, c)
      setNotice({ text: 'Saving…' })
      if (!(await saved(() => saveBorders(book.id, c)))) return undefined
      now.current = withBorders(now.current, c)
      setBook((b) => withBorders(b, c))
      setNotice(null)
      return { change: c, undo }
    })
    turn.current = mine.catch(() => {})
    return mine
  }

  /** Save one border as the reader moved, drew or removed it. It shows at once, since they have
   * just put it there, with "Saving…" until it is saved; when that fails it goes back. */
  const [saving, setSaving] = useState(0)
  const updateRegion = (changed: BookRegion, removed = false) => {
    const before = now.current
    const region = asLeft(before, changed)
    const show = (as: (b: Book) => Book) => {
      now.current = as(now.current)
      setBook(as)
    }
    show((b) => withRegion(b, region, removed))
    setSaving((n) => n + 1)
    turn.current = turn.current.then(async () => {
      if (!(await saved(() => saveEdit(book.id, region, removed))))
        show((b) => withRegionOf(b, before, region))
      setSaving((n) => n - 1)
    })
  }
  const search = useRef(0)
  useEffect(
    () => () => {
      search.current++
    },
    [],
  )

  /** "Start a border here" or "Split here", then offer the same for the titles like this one (PRD §24.3). */
  const onStart = async (page: number, at: { x: number; y: number }, canvas: HTMLCanvasElement) => {
    setSelected(null)
    const run = ++search.current
    const layer = await finder.textOf(page)
    const lines = looksScanned(layer.runs) ? [] : linesOf(layer)
    const hit = lineAt(lines, at.x, at.y)
    // Inside a diagram, the border starts at the top of it.
    const top = diagramTop(now.current, page, at)
    const line = top === null && hit ? titleTop(hit, lines) : null
    const place = line
      ? placeOf(page, line)
      : { page, x: at.x, y: top ?? Math.max(0, printTop(canvas, at) - 0.004) }
    const done = await changeBorders((b) => startLessons(b, [place]))
    if (done === null) setNotice({ text: 'A border already starts here.' })
    if (!done) return
    const { change: c, undo } = done
    setReturned(
      Object.keys(c.edits ?? {})[0] ?? `p${page}-${c.starts?.[page].at(-1)?.id}`, // marked for a moment
    )
    const text = 'A border starts here now.'
    setNotice({ text, undo })
    if (!line) return
    const linesOn = async (p: number) =>
      linesOf(await pageTextLayer(await open.doc.getPage(p), false))
    const here = await linesOn(page)
    const same = here.find((l) => Math.abs(l.y0 - line.y0) < 0.003 && l.x0 === line.x0)
    if (!same) return
    const found = await similarTitles(
      { page, line: same, lines: here },
      open.pageCount,
      linesOn,
      () => search.current !== run,
    ).catch(() => null)
    const alike = (found ?? [])
      .map((t) => placeOf(t.page, t.line))
      .filter((p) => startLessons(now.current, [p]))
    if (search.current === run && alike.length) setNotice({ text, undo, alike })
  }

  const startAlike = async (places: NonNullable<Notice['alike']>) => {
    const done = await changeBorders((b) => startLessons(b, places))
    if (!done) return
    const many = places.length === 1 ? '1 more title' : `${places.length} more titles`
    setNotice({ text: `Borders start at ${many} now.`, undo: done.undo })
  }

  /** A click outside every border: a menu to start a border, if there is text there. */
  const onPage = async (spot: MenuSpot) => {
    if (!book.pages[spot.page])
      return setNotice({
        text:
          finder.status[spot.page] === 'failed'
            ? 'Lessons couldn’t be looked for on this page. Press Retry at the top of the page first.'
            : 'Still looking for lessons on this page. Try again in a moment.',
      })
    const layer = await finder.textOf(spot.page)
    if (looksScanned(layer.runs) || lineAt(linesOf(layer), spot.x, spot.y)) setSelected(spot)
  }

  const lookAgain = async () => {
    setMenu(null)
    if (!(await saved(() => saveRules(book.id)))) return
    const renewed = { ...now.current, rules: RULES }
    setBook((b) => ({ ...b, rules: RULES }))
    finder.again(renewed)
    want(current)
    setNotice({
      text: 'Looking for lessons again on each page you open. Your lessons and the borders you changed stay.',
    })
  }

  /** Lessons or puzzles: how the borders are used. Shown at once, saved after. */
  const setMode = (m: BookMode) => {
    setSuggestOff(true)
    setBook((b) => ({ ...b, mode: m }))
    void saved(() => saveMode(book.id, m))
  }

  /** Read the page's answers (its own text) and keep them by number, or take the mark away. */
  const markAnswers = async (page: number, on: boolean) => {
    setMenu(null)
    if (!on) {
      if (await saved(() => saveAnswerPage(book.id, page, null)))
        setBook((b) => ({ ...b, answerPages: (b.answerPages ?? []).filter((p) => p !== page) }))
      return
    }
    const layer = await finder.textOf(page)
    // Down the left column, then the right: an answer may go on at the top of the next column.
    const col = (l: TextLine) => (l.x0 > 0.45 && l.x1 - l.x0 < 0.55 ? 1 : 0)
    // A page of short answers has little text: any is read (a scan has none).
    const lines = linesOf(layer).sort((a, b) => col(a) - col(b) || a.y0 - b.y0)
    const found = answersFromLines(lines.map((l) => l.text))
    const n = Object.keys(found).length
    if (!n) return setNotice({ text: T.answersNone })
    if (!(await saved(() => saveAnswerPage(book.id, page, found)))) return
    setBook((b) => ({
      ...b,
      answerPages: [...new Set([...(b.answerPages ?? []), page])].sort((x, y) => x - y),
      answers: { ...b.answers, ...found },
    }))
    setNotice({ text: T.answersRead(n) })
  }

  /** Cut the puzzle's diagram out of the page, read what the page says about it, and open it:
   * at once when it was solved before, else after the board is read (and checked if needed). */
  const solveRegion = async (region: BookRegion, round?: 'missed') => {
    setBusy(region.id)
    setMessage(null)
    try {
      const layer = await finder.textOf(region.page)
      // Puzzle pages have little text, so any is read: a scan has none.
      const text = layer.runs.some((r) => r.text.trim()) ? layer : undefined
      const said = readPuzzle(text, region, now.current.answers)
      const [image] = await cropRegion(open.doc, region.parts.slice(0, 1))
      const preview = URL.createObjectURL(image)
      const start: PuzzleStart = {
        bookId: book.id,
        bookTitle: book.title,
        regionId: region.id,
        page: region.page,
        ...said,
        side: said.side ?? now.current.puzzleSide ?? null,
        preview,
        round,
      }
      await saveLastPage(book.id, region.page)
      setPendingImport({
        image,
        preview,
        groupId: book.groupId,
        origin: {
          kind: 'pdf',
          bookId: book.id,
          title: book.title,
          page: region.page,
          regionId: region.id,
        },
        positionOnly: true,
        sideHint: sideFromText(text, region.boardBox),
        puzzle: start,
      })
      const kept = now.current.puzzles?.[region.id]?.fen
      if (kept) {
        setPendingPuzzle({ ...start, fen: kept })
        navigate('/puzzle')
      } else navigate('/import/review')
    } catch {
      setMessage('This puzzle could not be cut out of the page. Try adjusting the border.')
    } finally {
      setBusy(null)
    }
  }

  /** Cut the lesson out of the page and hand it to the review page (PRD §24.4). */
  const importRegion = async (region: BookRegion, positionOnly: boolean, backToLibrary = false) => {
    setBusy(region.id)
    setMessage(null)
    try {
      const layers = new Map<number, PageTextLayer>()
      for (const part of region.parts) layers.set(part.page, await finder.textOf(part.page))
      const scanned = [...layers.values()].some((l) => looksScanned(l.runs))
      // A lesson that starts at a title: from move 1, or from a diagram right under the title.
      // The other diagrams in it are left out of what is read; the reader still sees them.
      const inside = region.titled ? boardsInside(book, region) : []
      const move1 = !scanned && startsAtMove1(layers, region.parts, inside)
      const first = move1
        ? undefined
        : inside.find((b) => b.page === region.page && b.box[1] - region.parts[0].box[1] < 0.12)
      const blank = inside.filter((b) => b !== first)
      const [image, ...continuations] = await cropRegion(
        open.doc,
        positionOnly ? region.parts.slice(0, 1) : region.parts,
        blank,
      )
      const [seen] = blank.length ? await cropRegion(open.doc, region.parts.slice(0, 1)) : [image]
      const textLayer =
        positionOnly || scanned
          ? undefined
          : regionText(layers, region.parts, region.boardBox ?? first?.box ?? null, blank)
      await saveLastPage(book.id, region.page)
      setPendingImport({
        image,
        preview: URL.createObjectURL(seen),
        noBoard: region.titled && !first ? { move1 } : undefined,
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
        sideHint: sideFromText(layers.get(region.page), region.boardBox ?? first?.box ?? null),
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
  const [as] = useState(nextAs)
  const round = as === 'missed' ? 'missed' : undefined
  const asPuzzle = as === 'puzzle' || as === 'missed'
  const [toLibrary] = useState(fromLibrary)
  const next = useMemo(() => {
    if (!after) return null
    if (round) {
      const region = firstMissed(book, after)
      return region ? { region } : null
    }
    const scanned = (p: number) => !!book.pages[p]
    return asPuzzle ? nextPuzzle(book, after, scanned) : nextRegion(book, after, scanned)
  }, [after, book, asPuzzle, round])
  const noun = asPuzzle ? 'puzzle' : 'lesson'
  const waiting = next && 'wait' in next ? next.wait : null
  const nextMessage = !after
    ? null
    : waiting !== null
      ? finder.status[waiting] === 'failed'
        ? `Page ${waiting} could not be looked at, so the next ${noun} wasn't found.`
        : `Finding the next ${noun}…`
      : !next
        ? round
          ? T.noMissed
          : `No more ${noun}s were found in the next pages. Pick one on the page.`
        : null
  const wentOn = useRef(false)
  useEffect(() => {
    if (!next || wentOn.current) return
    if ('wait' in next) {
      if (finder.status[next.wait] !== 'failed') want(next.wait)
      return
    }
    wentOn.current = true
    if (asPuzzle) {
      queueMicrotask(() => void solveRegion(next.region, round))
      return
    }
    const lessonId = book.lessons[next.region.id]
    if (lessonId) openLesson(lessonId, next.region, { toLibrary })
    // After this render: the import shows its progress on this screen.
    else queueMicrotask(() => void importRegion(next.region, false, toLibrary))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, finder.status, want])

  const onAction = (region: BookRegion, action: RegionAction) => {
    setSelected(null)
    setNotice(null)
    if (action === 'join') {
      void changeBorders((b) => joinAbove(b, region)).then((done) => {
        if (done) setNotice({ text: 'Joined with the lesson above.', undo: done.undo })
      })
    } else if (action === 'open') openLesson(book.lessons[region.id], region)
    else if (action === 'puzzle') void solveRegion(region)
    // Without the plan and with the free lessons used: the offer, not the board review.
    else if (action === 'lesson') {
      if (!lessonsAllowed()) openPaywall('lesson')
      else void importRegion(region, false)
    } else if (action === 'position') void importRegion(region, true)
    else if (action === 'remove') updateRegion(region, true)
    else if (action === 'extend') {
      setDrawing(false)
      setExtending(region)
    } else if (action === 'shorten') updateRegion(withoutLastPart(region))
  }

  const onDraw = (page: number, box: PageBox, end: { x: number; y: number }) => {
    if (extending) {
      updateRegion(withPart(extending, { page, box }))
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
    updateRegion(region)
    setDrawing(false)
    setSelected({ id: region.id, page, part: 0, ...end })
  }

  const onAdjust = (region: BookRegion, part: number, box: PageBox) =>
    updateRegion({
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
  const counts = puzzleCounts(book)
  const puzzlesHere = regionsOnPage(book, current).filter(
    (r) => isPuzzle(r) && r.kind === 'position',
  ).length
  // Offered until the reader picks a mode for the book.
  const suggest = !book.mode && !suggestOff && puzzlesHere >= 3
  const answerPages = book.answerPages ?? []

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
          {/* On a narrow screen the header has no room: the switch is under Book. */}
          <ModeSwitch
            label={T.modeLabel}
            mode={mode}
            onChange={setMode}
            className="hidden lg:flex"
          />
          <form
            data-tour="page-number"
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
            data-tour="draw"
            onClick={() => {
              setDrawing(!drawing)
              setExtending(null)
              setSelected(null)
            }}
          >
            Draw a border
          </button>
          <div ref={bookMenu} className="relative">
            <button
              className={QUIET}
              aria-expanded={menu === 'book'}
              data-tour="book-menu"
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
                {book.shared ? (
                  <p>
                    One of our free books. It opens on any device you sign in on, and it isn’t one
                    of the {SAVED_PDFS} PDFs your account saves.{' '}
                    <Link to={`/free-books/${book.shared}`} className="underline">
                      All its lessons
                    </Link>
                  </p>
                ) : (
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
                )}
                {keepError && (
                  <p role="alert" className="mt-2 text-red-800">
                    {keepError}
                  </p>
                )}
                <ModeSwitch
                  label={T.modeMenuLabel}
                  mode={mode}
                  onChange={(m) => {
                    setMenu(null)
                    setMode(m)
                  }}
                  className="mt-3 flex w-fit"
                />
                {mode === 'puzzles' && (
                  <div className="mt-3">
                    <button
                      className="font-medium underline underline-offset-2"
                      onClick={() => void markAnswers(current, !answerPages.includes(current))}
                    >
                      {answerPages.includes(current)
                        ? `Page ${current}: ${T.answersNot.toLowerCase()}`
                        : `Page ${current}: ${T.answersHere.toLowerCase()}`}
                    </button>
                    <p className="text-ink-faint">{T.answersByNumber}</p>
                  </div>
                )}
                {!book.shared && hasOldScans(book) && (
                  <div className="mt-3">
                    <button
                      className="font-medium underline underline-offset-2"
                      onClick={() => void lookAgain()}
                    >
                      Look for lessons again
                    </button>
                    <p className="text-ink-faint">
                      Now also finds games without a diagram, and the columns of exercise pages.
                      Your lessons and the borders you changed stay.
                    </p>
                  </div>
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
                  {book.shared
                    ? 'Remove this book from your library'
                    : 'Remove this book (its lessons stay)'}
                </button>
              </div>
            )}
          </div>
          <HelpButton label="Help (?)" />
          <ThemeToggle />
        </div>
        {suggest && !notice && (
          <p
            role="status"
            data-testid="puzzle-suggest"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line-soft px-4 py-1.5 text-sm text-ink-soft"
          >
            <span>{T.suggest}</span>
            <button
              className="font-medium text-ink underline underline-offset-2"
              onClick={() => setMode('puzzles')}
            >
              {T.suggestYes}
            </button>
            <button className="underline underline-offset-2" onClick={() => setSuggestOff(true)}>
              {T.suggestNo}
            </button>
          </p>
        )}
        {mode === 'puzzles' && !drawing && !extending && !notice && !message && !nextMessage && (
          <p
            data-testid="puzzle-counts"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line-soft px-4 py-1.5 text-sm text-ink-soft"
          >
            {counts.solved + counts.missed > 0 ? (
              <span>{T.counts(counts.solved, counts.missed)}</span>
            ) : (
              <span>{T.clickToSolve}</span>
            )}
            {counts.missed > 0 && (
              <button
                className="font-medium text-ink underline underline-offset-2"
                onClick={() => {
                  const r = firstMissed(book)
                  if (r) void solveRegion(r, 'missed')
                }}
              >
                {T.retryMissed}
              </button>
            )}
          </p>
        )}
        {!drawing &&
          !extending &&
          !finder.error &&
          !message &&
          !nextMessage &&
          !notice &&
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
        {notice && !drawing && !extending && (
          <p
            role="status"
            data-testid="border-notice"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line-soft px-4 py-1.5 text-sm text-ink-soft"
          >
            <span>
              {notice.text}
              {notice.alike &&
                (notice.alike.length === 1
                  ? ' 1 more title in the book looks like this one.'
                  : ` ${notice.alike.length} more titles in the book look like this one.`)}
            </span>
            {notice.alike && (
              <button
                className="font-medium text-ink underline underline-offset-2"
                onClick={() => void startAlike(notice.alike!)}
              >
                Start borders there too
              </button>
            )}
            {notice.undo && (
              <button
                className="underline underline-offset-2"
                onClick={() => {
                  search.current++
                  const back = notice.undo!
                  void changeBorders(() => back)
                }}
              >
                Undo
              </button>
            )}
            <button
              className="underline underline-offset-2"
              onClick={() => {
                search.current++
                setNotice(null)
              }}
            >
              Close
            </button>
          </p>
        )}
      </header>

      <div className="flex gap-4 px-3 py-4 sm:px-5">
        <nav
          aria-label="Bookmarks and pages with lessons"
          data-tour="lesson-pages"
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
          <p className="mb-2 text-xs text-ink-faint">
            One missing? Click its title on the page to start a border there.
          </p>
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
                whyNoJoin={(r) => {
                  const join = joinWithAbove(book, r)
                  return 'why' in join ? join.why : null
                }}
                onStart={(at, canvas) => void onStart(p, at, canvas)}
                onPage={(spot) => void onPage(spot)}
                mode={mode}
                puzzles={book.puzzles}
                answerPage={answerPages.includes(p)}
                onAnswers={(page, on) => void markAnswers(page, on)}
              />
            ))}
        </div>
      </div>
      {saving > 0 && !busy && (
        <div
          role="status"
          data-testid="saving-border"
          className="fixed inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm text-canvas shadow-lift"
        >
          Saving…
        </div>
      )}
      {busy && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm text-canvas shadow-lift"
        >
          {asPuzzle || mode === 'puzzles' ? 'Opening the puzzle…' : 'Cutting out the lesson…'}
        </div>
      )}
      <ShortcutsSheet screen="book" />
      <Tour
        id="book"
        // Not on the way to the next lesson, nor over something the reader has started.
        ready={
          aspect !== null &&
          (waiting === null || finder.status[waiting] === 'failed') &&
          !selected &&
          !menu &&
          !drawing &&
          !extending &&
          !busy
        }
        onStep={(step) => {
          if (step === 'fix') openMenuForTour()
          else setSelected(null)
        }}
      />
    </div>
  )
}
