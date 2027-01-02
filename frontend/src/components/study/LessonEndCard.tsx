// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { listLessons } from '../../lib/library'
import { lessonBack, lessonPath } from '../../lib/lessonPath'
import { nextLesson } from '../../lib/nextLesson'
import { anyLineHidden } from '../../lib/sideLines'
import { navigate } from '../../lib/router'
import { analyse, type CoachRequest } from '../../lib/coach'
import { lessonText, missedMoves } from '../../lib/lessonSummary'
import { atLessonEnd, guessScore, retryTargets, useLesson } from '../../store/lessonStore'
import { usePlay } from '../../store/playStore'
import type { FreeBook, FreeLesson } from '../../content/freeBooks'
import type { Lesson } from '../../types/lesson'
import { CoachCard } from '../coach/CoachCard'
import { FREE_LESSONS } from '../../lib/billing'
import { useCoachOn } from '../../hooks/useCoachOn'
import { useAuth } from '../../lib/auth'
import { freeLessonPath, freeLessonPlace, isFreeLesson } from '../../lib/freeLessons'
import { isPublicLesson } from '../../lib/unsaved'
import { findBook, nextRegion } from '../../lib/books'
import { openPaywall } from '../../lib/paywall'
import { useLessonCost } from '../../hooks/useLessonCost'
import { LessonCostMark } from '../billing/LessonCost'
import { StudyEndLine } from './StudyRecord'

/** A free book's position with text and no moves: there is no last move to reach. */
const atTextOnly = (s: ReturnType<typeof useLesson.getState>) =>
  s.mode === 'study' &&
  !s.temp &&
  !!s.lesson &&
  isFreeLesson(s.lesson.id) &&
  s.tree?.mainLine.length === 1

/** Opened from the book's pages: on to the next border on them, as in the reader's own books. */
function nextInPdf(back: string | null): string | null {
  const url = back && new URL(back, window.location.origin)
  const region = url && url.pathname.startsWith('/book/') && url.searchParams.get('region')
  if (!region) return null
  const q = new URLSearchParams({ page: url.searchParams.get('page') ?? '', after: region })
  return `${url.pathname}?${q}`
}

/** A free lesson's book, and the lesson after it; null for any other lesson. */
function useFreePlace(id: string) {
  const [place, setPlace] = useState<{ book: FreeBook; next: FreeLesson | null } | null>(null)
  useEffect(() => {
    if (!isFreeLesson(id)) return
    let live = true
    void import('../../content/freeBooks')
      .then(({ freeBookBySlug, nextFreeLesson }) => {
        const book = freeBookBySlug(freeLessonPlace(id).book)
        if (live && book) setPlace({ book, next: nextFreeLesson(id) })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [id])
  return place
}

/**
 * At the end of the main line in Study: the Guess the move score, then what to do next (play
 * the final position out against the computer, go on to the next lesson, or start again). A free
 * book's position that has text and no moves shows it at once.
 */
export function LessonEndCard() {
  const atEnd = useLesson((s) => (atLessonEnd(s) && !s.retry) || atTextOnly(s))
  const lesson = useLesson((s) => s.lesson)!
  const log = useLesson((s) => s.guessLog)
  const guessing = useLesson((s) => s.guess.enabled)
  // A reminder that the author gives more than what is on the screen.
  const linesHidden = useLesson((s) => atEnd && anyLineHidden(s))
  const [next, setNext] = useState<Lesson | null>(null)
  const free = useFreePlace(atEnd ? lesson.id : '')
  // A lesson from a PDF book goes on with the next lesson on the book's pages, made into a
  // lesson if it isn't one yet (the book viewer finds it and opens its board review).
  const book = lesson.source.book
  useEffect(() => {
    if (!atEnd || book || isFreeLesson(lesson.id)) return
    let live = true
    // Lessons open from memory (the sample, a share link) have no library around them.
    void Promise.resolve()
      .then(listLessons)
      .then(
        (all) => live && all.some((l) => l.id === lesson.id) && setNext(nextLesson(lesson, all)),
      )
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [atEnd, lesson, book])
  // Whether the next lesson in the book is already made: going on to it then makes nothing,
  // so it shows no free lessons left and no lock. Unknown (a page not looked at yet) counts
  // as a new lesson.
  const [nextMade, setNextMade] = useState(false)
  useEffect(() => {
    if (!atEnd || !book) return
    let live = true
    void Promise.resolve()
      .then(() => findBook(book.bookId))
      .then((b) => {
        const next = b && nextRegion(b, book.regionId, (p) => !!b.pages[p])
        if (live) setNextMade(!!next && 'region' in next && !!b.lessons[next.region.id])
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [atEnd, book])
  const lessonCost = useLessonCost()
  const cost = nextMade ? { locked: false, left: null } : lessonCost
  const coachOn = useCoachOn()
  const signedIn = useAuth().status === 'signedIn'
  if (!atEnd) return null

  const score = guessScore(log)
  const tree = useLesson.getState().tree!
  const missed = missedMoves(tree, log)
  const retries = retryTargets(tree, log)
  const summary = async (): Promise<CoachRequest> => {
    const last = tree.mainLine[tree.mainLine.length - 1]
    return {
      kind: 'summary',
      positions: [
        { id: 'start', fen: lesson.startFen, label: 'the lesson’s first position', engine: [] },
        {
          id: 'end',
          fen: last.fenAfter,
          label: 'the end of the lesson',
          engine: await analyse(last.fenAfter),
        },
      ],
      focus: 'end',
      bookText: [],
      lessonText: lessonText(lesson, tree),
      missed: missed.map((n) => n.san),
    }
  }
  // From the lesson's first position: play the whole thing out against the computer.
  const playOut = () => {
    const s = useLesson.getState()
    usePlay.getState().openSetup(lesson.startFen, s.tree!.root.id)
    s.setMode('play')
  }
  return (
    <div
      data-testid="lesson-end"
      className="flex flex-col gap-2 border-t border-green-300 bg-green-50 px-4 py-3 text-sm"
    >
      <p>
        {tree.mainLine.length > 1 ? (
          <strong>End of the lesson.</strong>
        ) : (
          <strong>Now try it on the board.</strong>
        )}{' '}
        {guessing && score.asked > 0 && (
          <span data-testid="lesson-score">
            You found {score.found} of {score.asked} move{score.asked === 1 ? '' : 's'} on the first
            try{score.hinted ? ` (${score.hinted} more with a hint)` : ''}.
          </span>
        )}
      </p>
      {tree.mainLine.length > 1 && <StudyEndLine lessonId={lesson.id} />}
      <div className="flex flex-wrap gap-2">
        {book && (
          <button
            onClick={() =>
              // Without the plan and with the free lessons used: the offer.
              cost.locked
                ? openPaywall('lesson')
                : navigate(
                    `/book/${encodeURIComponent(book.bookId)}?page=${book.page}&after=${encodeURIComponent(book.regionId)}` +
                      // The next lesson's back button goes where this one's does.
                      (lessonBack() ? '' : '&from=library'),
                  )
            }
            className="inline-flex items-center rounded-full bg-primary px-3 py-1.5 font-medium text-on-primary hover:bg-primary-hover"
          >
            Next lesson in the book →
            <LessonCostMark cost={cost} tone="onPrimary" />
          </button>
        )}
        {free?.next && (
          <button
            onClick={() =>
              navigate(nextInPdf(lessonBack()) ?? freeLessonPath(free.book.slug, free.next!.slug))
            }
            className="flex min-w-0 max-w-full items-baseline gap-1 rounded-full bg-primary px-3 py-1.5 font-medium text-on-primary hover:bg-primary-hover"
          >
            <span className="shrink-0">Next lesson:</span>
            <span className="truncate font-semibold">{free.next.label}</span>
            <span aria-hidden="true">→</span>
          </button>
        )}
        {next && !book && (
          <button
            onClick={() => navigate(lessonPath(next.id))}
            className="flex min-w-0 max-w-full items-baseline gap-1 rounded-full bg-primary px-3 py-1.5 font-medium text-on-primary hover:bg-primary-hover"
          >
            <span className="shrink-0">Next lesson:</span>
            <span className="truncate font-semibold">{next.title}</span>
            <span aria-hidden="true">→</span>
          </button>
        )}
        {linesHidden && (
          <button
            onClick={() => useLesson.getState().setHideSideLines(false)}
            className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium hover:bg-hover"
            title="This lesson has side lines, and Hide side lines is on"
          >
            Show side lines
          </button>
        )}
        <button
          onClick={playOut}
          className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium hover:bg-hover"
          title="Play this lesson from its first position against the computer"
        >
          Play it out vs the computer
        </button>
        {retries.length > 0 && (
          <button
            onClick={useLesson.getState().startRetry}
            data-testid="retry-mistakes"
            title="Guess the moves you didn’t find again, one after another"
            className="rounded-full border border-violet-300 bg-violet-50 px-3 py-1.5 font-medium text-violet-900 hover:bg-violet-100"
          >
            Retry {retries.length} mistake{retries.length === 1 ? '' : 's'}
          </button>
        )}
        {tree.mainLine.length > 1 && (
          <button
            onClick={useLesson.getState().restart}
            className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium hover:bg-hover"
            title="Back to the start of the lesson, with the text hidden again"
          >
            ↺ Start over
          </button>
        )}
      </div>
      {coachOn && (
        <CoachCard label="Summarize this lesson" build={summary} testid="coach-summary" />
      )}
      {!signedIn && isPublicLesson(lesson.id) && !isFreeLesson(lesson.id) && <OwnBooksOffer />}
    </div>
  )
}

/** For a visitor without an account who has played a public lesson through. */
function OwnBooksOffer() {
  return (
    <div
      data-testid="own-books-offer"
      className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-3 py-2.5"
    >
      <span className="min-w-0 flex-1 basis-60">
        <strong>Do this with your own chess books.</strong> A free account opens your PDFs, analyzes
        any position and turns {FREE_LESSONS} pages into lessons like this one. No card needed.
      </span>
      <button
        onClick={() => navigate('/signup?next=%2Flibrary')}
        className="rounded-full bg-primary px-3 py-1.5 font-semibold text-on-primary hover:bg-primary-hover"
      >
        Create a free account
      </button>
    </div>
  )
}

/**
 * Under the last words of a free book's lesson: whose words they are, and the offer. In the text
 * and not in the card, which on a phone would leave no room to read.
 */
export function FreeBookNote() {
  const lesson = useLesson((s) => s.lesson)!
  const atEnd = useLesson((s) => (atLessonEnd(s) && !s.retry) || atTextOnly(s))
  const free = useFreePlace(atEnd ? lesson.id : '')
  const auth = useAuth().status
  if (!atEnd || !free) return null
  return (
    <div className="mt-6 space-y-3 border-t border-line-soft pt-3 font-sans text-sm">
      <p className="text-ink-soft" data-testid="free-book-credit">
        From {free.book.title} by {free.book.author} ({free.book.year}). The words are the author’s,
        with the moves in today’s notation.
      </p>
      {auth === 'signedOut' && <OwnBooksOffer />}
    </div>
  )
}
