// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { listLessons } from '../../lib/library'
import { nextLesson } from '../../lib/nextLesson'
import { navigate } from '../../lib/router'
import { atLessonEnd, guessScore, useLesson } from '../../store/lessonStore'
import { usePlay } from '../../store/playStore'
import type { Lesson } from '../../types/lesson'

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
  if (!atEnd) return null

  const score = guessScore(log)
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
    </div>
  )
}
