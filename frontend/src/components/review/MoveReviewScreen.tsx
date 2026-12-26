// SPDX-License-Identifier: GPL-3.0-or-later
// /lesson/:id/review — check the moves of a page that was not all read, before the lesson.
// The page images on one side; on the other a small board, the problem being fixed, and the
// text as read with every move marked. A fix changes the move in the text, or the user's own
// edit replaces a whole paragraph; the changed text is saved and the server checks every move
// in it again (POST /reread, lib/moveReview.ts). Whose move it is can be switched the same way.
// The page image is not read again, except once per lesson with "Read the text again".
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { ApiError, downscale, extractAndWait, reread, startExtract } from '../../lib/api'
import type { Side } from '../../lib/boardEdit'
import { moveLabel } from '../../lib/display'
import { lessonBack, lessonPath } from '../../lib/lessonPath'
import { getLesson, saveLesson } from '../../lib/library'
import {
  countMoves,
  legalTyped,
  likelyMoves,
  mergeReread,
  paragraphMarkdown,
  pieces,
  problemNotes,
  replaceSpan,
  withEditedParagraph,
  withTurn,
  worseReading,
  type Piece,
} from '../../lib/moveReview'
import { playUci, turnOf } from '../../lib/position'
import { noteTitle } from '../../lib/readingNotes'
import { onNoAccess } from '../../lib/paywall'
import { rereadImages, reviewImages, setReread } from '../../lib/reviewImages'
import { navigate } from '../../lib/router'
import { indexTree, parentOf, pathTo, type TreeIndex } from '../../lib/tree'
import { isMemoryLesson, memoryLesson } from '../../lib/unsaved'
import type { Lesson, TextRun, TextSpan } from '../../types/lesson'
import { Board } from '../Board'
import { Link, TopBar } from '../TopBar'
import { PageCarousel } from './PageCarousel'
import './review.css'

type Selection =
  | { kind: 'problem'; note: number }
  | { kind: 'move'; nodeId: string }
  | { kind: 'unread'; span: TextSpan; text: string }
  | { kind: 'paragraph'; p: number }
  | null

const BTN =
  'rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium hover:bg-hover disabled:opacity-40'
const PRIMARY =
  'rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover disabled:opacity-40'

export function MoveReviewScreen({ id }: { id: string }) {
  const [lesson, setLesson] = useState<Lesson | null | 'missing'>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const l = memoryLesson(id) ?? (await getLesson(id).catch(() => undefined))
      if (live) setLesson(l ?? 'missing')
    })()
    return () => {
      live = false
    }
  }, [id])
  if (lesson === null) return <div className="min-h-dvh bg-canvas" />
  if (lesson === 'missing' || !lesson.reading)
    return (
      <div className="min-h-dvh bg-canvas text-ink">
        <TopBar />
        <main className="mx-auto max-w-2xl px-4 pt-10">
          <p className="text-ink-soft">
            {lesson === 'missing'
              ? 'This lesson is not in your library.'
              : 'This lesson was saved before the move review existed, so its page text is not kept.'}
          </p>
          <Link
            to={lesson === 'missing' ? '/library' : lessonPath(id, { back: lessonBack() })}
            className={`${BTN} mt-4 inline-block`}
          >
            {lesson === 'missing' ? 'Go to the library' : 'Open the lesson'}
          </Link>
        </main>
      </div>
    )
  return <Review initial={lesson} />
}

function Review({ initial }: { initial: Lesson }) {
  const [lesson, setLesson] = useState(initial)
  const [history, setHistory] = useState<Lesson[]>([])
  const [sel, setSel] = useState<Selection>(() => firstProblem(initial))
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [news, setNews] = useState<{ text: string; good: boolean } | null>(null)
  const tree = useMemo(() => indexTree(lesson), [lesson])
  const parts = useMemo(() => pieces(lesson), [lesson])
  const problems = problemNotes(lesson)
  const urls = reviewImages(lesson.id)
  const noMoves = (lesson.readingNotes ?? []).some((n) => n.kind === 'noMainLine')
  const left = problems.length + (noMoves ? 1 : 0)

  const keep = async (l: Lesson) => {
    if (!isMemoryLesson(l.id)) await saveLesson(l)
  }

  /** Check every move of the changed text again; the lesson as it now reads replaces this
   *  one and is saved. `edited` = the user's own text for a paragraph, already saved.
   *  `startFen` = the position with the other side to move. */
  const apply = async (
    paragraphs: TextRun[][],
    { edited, startFen = lesson.startFen }: { edited?: Lesson; startFen?: string } = {},
  ) => {
    setBusy(true)
    setNews(null)
    try {
      const next = mergeReread(lesson, await reread(startFen, paragraphs))
      const gained = countMoves(next) - countMoves(lesson)
      const remaining = problemNotes(next).length
      // An edited paragraph went into the history when it was saved.
      if (!edited) setHistory((h) => [...h, lesson])
      setLesson(next)
      setSel(firstProblem(next))
      setNews({
        good: remaining < problems.length || gained > 0,
        text:
          (edited ? 'Your paragraph is saved. ' : '') +
          (startFen !== lesson.startFen ? `${sideName(sideOf(startFen))} to move. ` : '') +
          (gained > 0
            ? `${gained} more move${gained === 1 ? '' : 's'} read. `
            : gained < 0
              ? `${-gained} move${gained === -1 ? '' : 's'} fewer. `
              : '') +
          (remaining === 0 && !next.readingNotes.length
            ? 'Every move on the page is read now.'
            : remaining > problems.length
              ? startFen !== lesson.startFen
                ? 'The book’s moves fit less well this way: check the side, or undo.'
                : 'That made another move unreadable: check it, or undo.'
              : remaining === problems.length && gained === 0
                ? 'The same moves are read as before.'
                : `${remaining} left to check.`),
      })
      await keep(next)
    } catch (e) {
      const why = e instanceof ApiError ? e.message : 'The change could not be saved. Try again.'
      setNews({
        good: false,
        text: edited ? `Your paragraph is saved, but its moves couldn’t be checked: ${why}` : why,
      })
    } finally {
      setBusy(false)
    }
  }

  /** The user's text for paragraph `p`: saved into the lesson first, then its moves checked. */
  const saveParagraph = async (p: number, text: string) => {
    const edited = withEditedParagraph(lesson, p, text)
    setBusy(true)
    setNews(null)
    try {
      await keep(edited)
    } catch (e) {
      setBusy(false)
      setNews({
        good: false,
        text: `Your paragraph couldn’t be saved: ${e instanceof Error ? e.message : String(e)}`,
      })
      return
    }
    setHistory((h) => [...h, lesson])
    setLesson(edited)
    await apply(edited.reading!.paragraphs, { edited })
  }

  const setTurn = (side: Side) => {
    const startFen = withTurn(lesson.startFen, side)
    if (startFen) void apply(lesson.reading!.paragraphs, { startFen })
  }

  /** Read the page's images once more; the new reading replaces this one unless it is worse. */
  const readAgain = async () => {
    const images = rereadImages(lesson.id)
    if (!images.length) return
    setBusy(true)
    setReading(true)
    setNews(null)
    try {
      const [page, ...more] = await Promise.all(images.map(downscale))
      const job = await extractAndWait(
        () => startExtract(page, 'figurine-wb', lesson.startFen, undefined, more, lesson.id),
        () => undefined,
        undefined,
        { resend: false },
      )
      if (job.status !== 'done' || !job.lesson)
        throw new ApiError(job.error?.code ?? 'UNKNOWN', job.error?.message ?? 'Reading failed.')
      setReread(lesson.id)
      const next = mergeReread(lesson, job.lesson)
      if (worseReading(next, lesson)) {
        setNews({
          good: false,
          text: 'The new reading was no better, so the text stays as it was. Fix the moves here.',
        })
        return
      }
      const remaining = problemNotes(next).length
      setHistory((h) => [...h, lesson])
      setLesson(next)
      setSel(firstProblem(next))
      setNews({
        good: !next.readingNotes.length || remaining < problems.length,
        text: next.readingNotes.length
          ? `The page was read again: ${remaining} left to check. Undo brings the first reading back.`
          : 'The page was read again, and every move on it is read now.',
      })
      await keep(next)
    } catch (e) {
      const err = e instanceof ApiError ? e : null
      if (err?.code === 'REREAD_USED') setReread(lesson.id)
      if (err?.code === 'NO_ACCESS') onNoAccess(err, 'lesson')
      setNews({
        good: false,
        text: err?.message ?? 'The page couldn’t be read again. Try again in a moment.',
      })
    } finally {
      setBusy(false)
      setReading(false)
    }
  }

  const undo = () => {
    const prev = history.at(-1)
    if (!prev) return
    setHistory((h) => h.slice(0, -1))
    setLesson(prev)
    setSel(firstProblem(prev))
    setNews({ good: true, text: 'Undone.' })
    if (!isMemoryLesson(prev.id)) void saveLesson(prev).catch(() => undefined)
  }

  const start = () => navigate(lessonPath(lesson.id, { mode: 'study', back: lessonBack() }))
  const problemIndex =
    sel?.kind === 'problem' ? problems.findIndex((p) => p.index === sel.note) : -1

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-7xl px-4 pt-5 pb-10 sm:px-5" data-testid="move-review">
        <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="min-w-[min(100%,18rem)] flex-1">
            <p className="text-sm font-medium text-ink-soft">{lesson.title}</p>
            <h1 className="font-book text-3xl font-semibold tracking-tight">Check the moves</h1>
            <p className="mt-1 max-w-2xl text-ink-soft">
              Some moves on this page couldn’t be read. Compare them with the book and fix them
              here: every move is checked again after each change.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill left={left} />
            <button className={BTN} onClick={undo} disabled={!history.length || busy}>
              ↶ Undo
            </button>
            <button className={left ? BTN : PRIMARY} onClick={start} data-testid="review-start">
              {left ? 'Start anyway' : 'Start the lesson →'}
            </button>
          </div>
        </header>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <section
            aria-label="The page"
            className="h-[42dvh] lg:sticky lg:top-20 lg:h-[calc(100dvh-7rem)]"
          >
            <PageCarousel urls={urls} />
          </section>

          <section aria-label="Moves" className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <TurnSwitch startFen={lesson.startFen} busy={busy} onChange={setTurn} />
              {(reading || rereadImages(lesson.id).length > 0) && (
                <button
                  className={BTN}
                  onClick={() => void readAgain()}
                  disabled={busy}
                  title="The AI reads the page once more. It works once, and counts as a page."
                  data-testid="review-reread"
                >
                  {reading ? 'Reading the page… up to a minute' : '⟳ Read the text again (once)'}
                </button>
              )}
            </div>
            <TurnNote lesson={lesson} busy={busy} onSwitch={setTurn} />
            {problems.length > 0 && (
              <ProblemRail
                tree={tree}
                lesson={lesson}
                current={problemIndex}
                onPick={(i) => setSel({ kind: 'problem', note: problems[i].index })}
              />
            )}
            <FixCard
              key={JSON.stringify(sel) + lesson.reading?.paragraphs.length + history.length}
              lesson={lesson}
              tree={tree}
              sel={sel}
              busy={busy}
              news={news}
              onApply={(paragraphs) => apply(paragraphs)}
              onSaveParagraph={saveParagraph}
              onSelect={setSel}
              onStart={start}
            />
            <ReadText
              parts={parts}
              tree={tree}
              sel={sel}
              onSelect={(s) => {
                setNews(null)
                setSel(s)
              }}
            />
          </section>
        </div>
      </main>
    </div>
  )
}

const sideOf = (fen: string): Side => (turnOf(fen) === 'black' ? 'b' : 'w')
const sideName = (side: Side) => (side === 'w' ? 'White' : 'Black')

/** Whose move it is on the diagram. Switching it checks every move again. */
function TurnSwitch({
  startFen,
  busy,
  onChange,
}: {
  startFen: string
  busy: boolean
  onChange: (side: Side) => void
}) {
  const now = sideOf(startFen)
  return (
    <div className="flex items-center gap-2.5 text-sm">
      <span className="font-semibold">To move</span>
      <div
        className="inline-flex rounded-full border border-line bg-surface p-0.5"
        role="radiogroup"
        aria-label="Who is to move"
      >
        {(['w', 'b'] as const).map((side) => {
          const on = side === now
          const legal = on || withTurn(startFen, side) !== null
          return (
            <label
              key={side}
              title={
                legal
                  ? undefined
                  : `${sideName(now)} is in check, so it can’t be ${sideName(side)}’s move`
              }
              className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink ${on ? 'bg-primary text-on-primary' : 'text-ink-soft'} ${legal ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
            >
              <input
                type="radio"
                name="review-turn"
                className="absolute inset-0 cursor-[inherit] appearance-none rounded-full opacity-0"
                checked={on}
                disabled={!legal || busy}
                onChange={() => onChange(side)}
              />
              <span
                aria-hidden="true"
                className={`h-3 w-3 rounded-full ring-1 ring-ink/40 ${side === 'w' ? 'bg-white' : 'bg-[#1b2236]'}`}
              />
              {sideName(side)}
            </label>
          )
        })}
      </div>
    </div>
  )
}

/** What the book's own moves say about whose move it is. */
function TurnNote({
  lesson,
  busy,
  onSwitch,
}: {
  lesson: Lesson
  busy: boolean
  onSwitch: (side: Side) => void
}) {
  const turn = lesson.reading?.turn
  const first = turn?.firstMove
  if (turn?.suggested) {
    const side = turn.suggested
    return (
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950"
        data-testid="turn-suggestion"
      >
        <p className="min-w-[min(100%,14rem)] flex-1">
          The book’s moves fit better with <b>{sideName(side)}</b> to move
          {first ? `: they start with ${first}` : ''}.
        </p>
        <button className={BTN} disabled={busy} onClick={() => onSwitch(side)}>
          Switch to {sideName(side)}
        </button>
      </div>
    )
  }
  if (!turn?.switched) return null
  return (
    <p className="-mt-1 text-sm text-ink-soft" data-testid="turn-switched">
      Set to {sideName(sideOf(lesson.startFen))} from the book’s moves
      {first ? `, which start with ${first}` : ''}.
    </p>
  )
}

function firstProblem(lesson: Lesson): Selection {
  const p = problemNotes(lesson)[0]
  return p ? { kind: 'problem', note: p.index } : null
}

function StatusPill({ left }: { left: number }) {
  return left ? (
    <span
      className="review-pill rounded-full bg-red-50 px-3 py-1 text-sm font-semibold text-red-800 ring-1 ring-red-200"
      data-testid="review-left"
    >
      {left} to check
    </span>
  ) : (
    <span
      className="rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-800 ring-1 ring-green-200"
      data-testid="review-left"
    >
      ✓ All moves read
    </span>
  )
}

/** One stop per problem, in page order: the problems as a row of numbered chips. */
function ProblemRail({
  tree,
  lesson,
  current,
  onPick,
}: {
  tree: TreeIndex
  lesson: Lesson
  current: number
  onPick: (i: number) => void
}) {
  const problems = problemNotes(lesson)
  return (
    <nav aria-label="Moves to check" className="flex items-center gap-2">
      <button
        className={BTN}
        aria-label="Previous move to check"
        onClick={() => onPick((Math.max(current, 0) - 1 + problems.length) % problems.length)}
      >
        ‹
      </button>
      <ol className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1">
        {problems.map(({ note }, i) => (
          <li key={i}>
            <button
              onClick={() => onPick(i)}
              aria-current={i === current ? 'step' : undefined}
              className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${i === current ? 'bg-red-600 text-surface ring-red-600' : 'bg-red-50 text-red-800 ring-red-200 hover:bg-red-100'}`}
            >
              {i + 1}. {note.move ?? where(tree, note.nodeId)}
            </button>
          </li>
        ))}
      </ol>
      <button
        className={BTN}
        aria-label="Next move to check"
        onClick={() => onPick((current + 1) % problems.length)}
      >
        ›
      </button>
    </nav>
  )
}

const where = (tree: TreeIndex, nodeId: string) => {
  const n = tree.byId.get(nodeId)
  return n && n !== tree.root ? `after ${moveLabel(tree, n, true)}` : 'at the start'
}

/** The board and the controls for what is selected. */
function FixCard({
  lesson,
  tree,
  sel,
  busy,
  news,
  onApply,
  onSaveParagraph,
  onSelect,
  onStart,
}: {
  lesson: Lesson
  tree: TreeIndex
  sel: Selection
  busy: boolean
  news: { text: string; good: boolean } | null
  onApply: (paragraphs: TextRun[][]) => Promise<void>
  onSaveParagraph: (p: number, text: string) => Promise<void>
  onSelect: (s: Selection) => void
  onStart: () => void
}) {
  const reading = lesson.reading!
  const note = sel?.kind === 'problem' ? lesson.readingNotes[sel.note] : null
  const target = sel?.kind === 'move' ? tree.byId.get(sel.nodeId) : null
  // The position the move is played from, when there is one to check it in.
  const fen = note
    ? note.kind === 'illegalMove' && tree.byId.get(note.nodeId)?.fenAfter
    : target
      ? parentOf(tree, target.id)?.fenAfter
      : null
  const span =
    note?.span ??
    (target ? reading.moves.find((m) => m.nodeId === target.id)?.span : null) ??
    (sel?.kind === 'unread' ? sel.span : null)
  const printed = span
    ? reading.paragraphs[span.paragraph][span.run].text.slice(span.start, span.end)
    : ''
  const [typed, setTyped] = useState(printed)
  const [problem, setProblem] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  // A line that fits no move is fixed in its paragraph (its number is often the misread part).
  const [editing, setEditing] = useState<number | null>(
    sel?.kind === 'paragraph'
      ? sel.p
      : note?.kind === 'unanchoredLine' && note.span
        ? note.span.paragraph
        : null,
  )

  const fix = (san: string) => {
    if (!span) return
    if (san === printed) {
      setProblem('That is the move already there.')
      return
    }
    void onApply(replaceSpan(reading, span, san))
  }
  const submit = () => {
    const t = typed.trim()
    if (!t) return
    if (fen) {
      const san = legalTyped(fen, t)
      if (!san) {
        setProblem(`“${t}” isn’t a legal move here.`)
        return
      }
      fix(san)
    } else fix(t)
  }
  const played = (uci: string) => {
    if (!fen) return
    const m = playUci(fen, uci)
    if (!m) return setResetKey((k) => k + 1)
    setTyped(m.san)
    fix(m.san)
  }

  const shapes: DrawShape[] =
    target && fen
      ? [
          {
            orig: target.uci.slice(0, 2) as Key,
            dest: target.uci.slice(2, 4) as Key,
            brush: 'blue',
          },
        ]
      : []
  const boardFen = fen || (target?.fenAfter ?? lesson.startFen)
  const line = fen ? pathTo(tree, note ? note.nodeId : parentOf(tree, target!.id)!.id) : []
  const suggestions = fen && note ? likelyMoves(fen, printed) : []

  let heading: ReactNode
  let help: ReactNode
  if (note) {
    heading = noteTitle(note)
    help =
      note.kind === 'illegalMove'
        ? 'The move as read isn’t legal here, so the line stops. Play the move from the book on the board, or type it.'
        : 'Its move number doesn’t fit the moves before it: the number or the move was probably misread. Fix them in the paragraph.'
  } else if (target) {
    heading = `${moveLabel(tree, target, true)} as read`
    help =
      'If the book has another move here, play it or type it. The moves after it are read again.'
  } else if (sel?.kind === 'unread') {
    heading = `${sel.text} wasn’t read`
    help =
      'A move before it on this line couldn’t be read, so the rest of the line is kept as text. Fix that move first, or correct this one’s text.'
  } else if (sel?.kind === 'paragraph') {
    heading = `Paragraph ${sel.p + 1}`
    help = 'Fix the text as it is printed. Moves in **bold** are the game’s main line.'
  } else if ((lesson.readingNotes ?? []).length) {
    heading = noteTitle(lesson.readingNotes[0])
    help =
      'No moves in bold were found. Mark the game’s main moves with **bold** in a paragraph (✎ beside it) to read them.'
  } else {
    heading = 'Every move is read'
    help = 'Click any move in the text to check it against the book.'
  }

  return (
    <div
      className="fix-card z-10 rounded-2xl border border-line bg-surface p-3 shadow-lift sm:p-4 lg:sticky lg:top-20"
      data-testid="review-fix"
      aria-busy={busy}
    >
      <div className="flex gap-3 sm:gap-4">
        <div className="w-36 shrink-0 sm:w-52">
          <Board
            fen={boardFen}
            orientation={turnOf(lesson.startFen)}
            movableColor={fen && span && !busy ? turnOf(fen) : null}
            shapes={shapes}
            onMove={played}
            resetKey={resetKey}
          />
          {line.length > 1 && (
            <p className="mt-1.5 line-clamp-2 text-xs text-ink-faint" title="The line up to here">
              {line
                .slice(1)
                .map((n) => moveLabel(tree, n, false))
                .join(' ')}
            </p>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-book text-lg leading-snug font-semibold">{heading}</h2>
          <p className="mt-0.5 text-sm text-ink-soft">{help}</p>

          {span && sel?.kind !== 'paragraph' && (
            <form
              className="mt-3 flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                submit()
              }}
            >
              <label className="sr-only" htmlFor="review-move">
                The move
              </label>
              <input
                id="review-move"
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value)
                  setProblem(null)
                }}
                autoComplete="off"
                spellCheck={false}
                className="w-28 rounded-full border border-line bg-canvas px-3 py-1.5 font-mono text-sm"
                data-testid="review-input"
              />
              <button className={PRIMARY} disabled={busy}>
                {busy ? 'Checking…' : 'Fix'}
              </button>
              {note && (
                <button
                  type="button"
                  className={BTN}
                  onClick={() => setEditing(span.paragraph)}
                  disabled={busy}
                >
                  ✎ Edit the paragraph
                </button>
              )}
            </form>
          )}
          {suggestions.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-ink-faint">Did the book say</span>
              {suggestions.map((s) => (
                <button
                  key={s}
                  disabled={busy}
                  onClick={() => fix(s)}
                  data-testid="review-suggestion"
                  className="rounded-md bg-marker/30 px-2 py-0.5 font-semibold hover:bg-marker/60 dark:hover:bg-marker/40"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {sel?.kind === 'unread' && (
            <button
              className={`${BTN} mt-2`}
              onClick={() => onSelect({ kind: 'paragraph', p: sel.span.paragraph })}
            >
              ✎ Edit the paragraph
            </button>
          )}
          {problem && (
            <p className="mt-2 text-sm text-red-800" role="alert">
              {problem}
            </p>
          )}
          {news && (
            <p
              role="status"
              className={`review-news mt-2 rounded-lg px-2.5 py-1.5 text-sm ${news.good ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-950'}`}
            >
              {news.text}
            </p>
          )}
          {!sel && !(lesson.readingNotes ?? []).length && (
            <button className={`${PRIMARY} mt-3`} onClick={onStart}>
              Start the lesson →
            </button>
          )}
        </div>
      </div>
      {editing !== null && reading.paragraphs[editing] && (
        <ParagraphEditor
          runs={reading.paragraphs[editing]}
          busy={busy}
          onSave={(text) => void onSaveParagraph(editing, text)}
          onCancel={() => (sel?.kind === 'paragraph' ? onSelect(null) : setEditing(null))}
        />
      )}
    </div>
  )
}

function ParagraphEditor({
  runs,
  busy,
  onSave,
  onCancel,
}: {
  runs: TextRun[]
  busy: boolean
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState(() => paragraphMarkdown(runs))
  return (
    <form
      className="mt-3 border-t border-line-soft pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(text)
      }}
    >
      <label htmlFor="review-paragraph" className="text-sm font-semibold">
        The paragraph: fix it to match the book
      </label>
      <textarea
        id="review-paragraph"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(10, Math.max(3, Math.ceil(text.length / 60)))}
        className="mt-1 w-full rounded-xl border border-line bg-canvas p-2.5 font-book text-[0.95rem] leading-relaxed"
        data-testid="review-paragraph"
        autoFocus
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className={PRIMARY} disabled={busy}>
          {busy ? 'Checking…' : 'Recheck moves'}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          Cancel
        </button>
        <span className="text-xs text-ink-faint">**bold** = main line. Empty it to drop it.</span>
      </div>
    </form>
  )
}

/** The page text as read, with every move marked: read, not legal, or not read. */
function ReadText({
  parts,
  tree,
  sel,
  onSelect,
}: {
  parts: Piece[][]
  tree: TreeIndex
  sel: Selection
  onSelect: (s: Selection) => void
}) {
  // Bring the selected move into view when it changes (not when the page opens).
  const opened = useRef(false)
  useEffect(() => {
    if (!opened.current) {
      opened.current = true
      return
    }
    document
      .querySelector('.read-text [data-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [sel])
  return (
    <section
      aria-label="The text as read"
      className="read-text rounded-2xl border border-line bg-surface p-4 font-book text-[1.02rem] leading-[1.9]"
    >
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-sans text-xs text-ink-faint">
        <span className="font-semibold tracking-wide text-ink-soft uppercase">
          The text as read
        </span>
        <span>
          <i className="rv-key rv-move" /> read
        </span>
        <span>
          <i className="rv-key rv-problem" /> can’t be played
        </span>
        <span>
          <i className="rv-key rv-unread" /> not read yet
        </span>
      </div>
      {parts.map((ps, p) => (
        <p key={p} className="group relative mb-3 pr-7 last:mb-0">
          {ps.map((x, i) => {
            const b = x.bold ? 'font-bold' : ''
            if (x.kind === 'text')
              return (
                <span key={i} className={b}>
                  {x.text}
                </span>
              )
            if (x.kind === 'move') {
              const n = tree.byId.get(x.nodeId)
              const on = sel?.kind === 'move' && sel.nodeId === x.nodeId
              return (
                <button
                  key={i}
                  className={`rv-move ${b}`}
                  data-selected={on}
                  data-preview-fen={n?.fenAfter}
                  data-preview-move={n?.uci}
                  onClick={() => onSelect({ kind: 'move', nodeId: x.nodeId })}
                >
                  {x.text}
                </button>
              )
            }
            if (x.kind === 'problem') {
              const on = sel?.kind === 'problem' && sel.note === x.note
              return (
                <button
                  key={i}
                  className={`rv-problem ${b}`}
                  data-selected={on}
                  data-testid="review-problem"
                  onClick={() => onSelect({ kind: 'problem', note: x.note })}
                >
                  {x.text}
                </button>
              )
            }
            const on =
              sel?.kind === 'unread' &&
              sel.span.paragraph === x.span.paragraph &&
              sel.span.run === x.span.run &&
              sel.span.start === x.span.start
            return (
              <button
                key={i}
                className={`rv-unread ${b}`}
                data-selected={on}
                onClick={() => onSelect({ kind: 'unread', span: x.span, text: x.text })}
              >
                {x.text}
              </button>
            )
          })}
          <button
            className="absolute top-0 right-0 rounded-md px-1.5 font-sans text-sm text-ink-faint opacity-60 group-hover:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
            aria-label={`Edit paragraph ${p + 1}`}
            title="Edit this paragraph"
            onClick={() => onSelect({ kind: 'paragraph', p })}
          >
            ✎
          </button>
        </p>
      ))}
    </section>
  )
}
