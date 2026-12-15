// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { listLessons } from '../../lib/library'
import { nextLesson } from '../../lib/nextLesson'
import { navigate } from '../../lib/router'
import { analyse, type CoachRequest } from '../../lib/coach'
import { moveLabel } from '../../lib/display'
import { lessonText, missedMoves } from '../../lib/lessonSummary'
import { atLessonEnd, guessScore, moverOf, useLesson } from '../../store/lessonStore'
import { usePlay } from '../../store/playStore'
import type { Lesson, MoveNode } from '../../types/lesson'
import { CoachCard } from '../coach/CoachCard'
import { useCoachOn } from '../../hooks/useCoachOn'
import { useAuth } from '../../lib/auth'
import { isPublicLesson } from '../../lib/unsaved'

/**
 * At the end of the main line in Study: the Guess the move score, then what to do next (play
 * the final position out against the computer, go on to the next lesson, or start again).
 */
export function LessonEndCard() {
  const atEnd = useLesson(atLessonEnd)
  const lesson = useLesson((s) => s.lesson)!
  const log = useLesson((s) => s.guessLog)
  const guessing = useLesson((s) => s.guess.enabled)
  const [next, setNext] = useState<Lesson | null>(null)
  // A lesson from a PDF book goes on with the next lesson on the book's pages, made into a
  // lesson if it isn't one yet (the book viewer finds it and opens its board review).
  const book = lesson.source.book
  useEffect(() => {
    if (!atEnd || book) return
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
  const coachOn = useCoachOn()
  const signedIn = useAuth().status === 'signedIn'
  if (!atEnd) return null

  const score = guessScore(log)
  const tree = useLesson.getState().tree!
  const missed = missedMoves(tree, log)
  // Back to the position before a missed move, with Guess the move on for its side: the
  // board waits for the guess again (the text already read stays shown).
  const retry = (n: MoveNode) => {
    const s = useLesson.getState()
    const parent = s.tree!.parent.get(n.id)
    if (!parent) return
    if (!s.guess.enabled || s.guess.side !== moverOf(n))
      s.setGuess({ enabled: true, side: moverOf(n) })
    s.goTo(parent.id)
  }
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
        <strong>End of the lesson.</strong>{' '}
        {guessing && score.asked > 0 && (
          <span data-testid="lesson-score">
            You found {score.found} of {score.asked} move{score.asked === 1 ? '' : 's'} on the first
            try{score.hinted ? ` (${score.hinted} more with a hint)` : ''}.
          </span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {book && (
          <button
            onClick={() =>
              navigate(
                `/book/${encodeURIComponent(book.bookId)}?page=${book.page}&after=${encodeURIComponent(book.regionId)}`,
              )
            }
            className="rounded-full bg-primary px-3 py-1.5 font-medium text-on-primary hover:bg-primary-hover"
          >
            Next lesson in the book →
          </button>
        )}
        {next && !book && (
          <button
            onClick={() => navigate(`/lesson/${encodeURIComponent(next.id)}`)}
            className="flex min-w-0 max-w-full items-baseline gap-1 rounded-full bg-primary px-3 py-1.5 font-medium text-on-primary hover:bg-primary-hover"
          >
            <span className="shrink-0">Next lesson:</span>
            <span className="truncate font-semibold">{next.title}</span>
            <span aria-hidden="true">→</span>
          </button>
        )}
        <button
          onClick={playOut}
          className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium hover:bg-hover"
          title="Play this lesson from its first position against the computer"
        >
          Play it out vs the computer
        </button>
        <button
          onClick={useLesson.getState().restart}
          className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium hover:bg-hover"
        >
          ↺ Try again
        </button>
      </div>
      {missed.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="retry-missed">
          <span className="text-ink-soft">Try again:</span>
          {missed.map((n) => (
            <button
              key={n.id}
              onClick={() => retry(n)}
              title="Go back to this position and guess the move again"
              className="rounded-full border border-line bg-surface px-2.5 py-1 font-semibold hover:bg-hover"
            >
              {moveLabel(tree, n, true)}
            </button>
          ))}
        </div>
      )}
      {coachOn && (
        <CoachCard label="Summarize this lesson" build={summary} testid="coach-summary" />
      )}
      {!signedIn && isPublicLesson(lesson.id) && (
        <div
          data-testid="own-books-offer"
          className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-3 py-2.5"
        >
          <span className="min-w-0 flex-1 basis-60">
            <strong>Do this with your own chess books.</strong> Open a PDF or photograph a page and
            play through it like this.
          </span>
          <button
            onClick={() => navigate('/signup?next=%2Flibrary')}
            className="rounded-full bg-primary px-3 py-1.5 font-semibold text-on-primary hover:bg-primary-hover"
          >
            Start your free week
          </button>
        </div>
      )}
    </div>
  )
}
