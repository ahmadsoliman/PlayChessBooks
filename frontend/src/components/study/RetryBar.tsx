// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { useLesson } from '../../store/lessonStore'

/** How long the found move stays on the board before the next mistake comes up. */
export const RETRY_NEXT_MS = 1200

/**
 * Retry mistakes: which mistake this is, a way out, and the step to the next mistake once the
 * move is found (on its own after a moment, or at once with the button).
 */
export function RetryBar() {
  const retry = useLesson((s) => s.retry)
  const mode = useLesson((s) => s.mode)
  const { nextRetry, stopRetry } = useLesson.getState()
  const solved = !!retry?.solved
  useEffect(() => {
    if (!solved) return
    const t = window.setTimeout(nextRetry, RETRY_NEXT_MS)
    return () => window.clearTimeout(t)
  }, [solved, retry?.at, nextRetry])
  if (!retry || mode !== 'study') return null
  const last = retry.at + 1 >= retry.targets.length
  return (
    <div
      data-testid="retry-bar"
      className="flex flex-wrap items-center gap-2 border-t border-violet-300 bg-violet-50 px-3 py-2 text-sm lg:px-4"
    >
      <span className="flex-1">
        <strong>Retry mistakes</strong>{' '}
        <span className="text-ink-soft" data-testid="retry-count">
          {retry.at + 1} of {retry.targets.length}
        </span>
      </span>
      {solved ? (
        <button
          onClick={nextRetry}
          className="rounded-full bg-primary px-3 py-1 font-medium text-on-primary hover:bg-primary-hover"
        >
          {last ? 'Back to the end →' : 'Next mistake →'}
        </button>
      ) : (
        <button
          onClick={stopRetry}
          className="rounded-full border border-line bg-surface px-3 py-1 font-medium hover:bg-hover"
        >
          Stop
        </button>
      )}
    </div>
  )
}
