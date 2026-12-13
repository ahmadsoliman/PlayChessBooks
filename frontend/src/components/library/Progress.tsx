// SPDX-License-Identifier: GPL-3.0-or-later
import type { LessonProgress } from '../../lib/progress'

/** New, started, or finished (with the best Guess the move score) on a lesson card. */
export function ProgressPill({ progress }: { progress?: LessonProgress }) {
  if (!progress)
    return (
      <span
        data-testid="progress-pill"
        className="rounded-full bg-marker px-2 py-0.5 text-xs font-semibold text-on-marker"
      >
        New
      </span>
    )
  if (progress.status === 'started')
    return (
      <span
        data-testid="progress-pill"
        className="rounded-full border border-line-strong px-2 py-0.5 text-xs font-semibold text-ink-soft"
      >
        Started
      </span>
    )
  const best = progress.best
  return (
    <span
      data-testid="progress-pill"
      title={best ? `Best Guess the move score: ${best.found} of ${best.asked}` : undefined}
      className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900"
    >
      ✓ Done{best ? ` · ${best.found}/${best.asked}` : ''}
    </span>
  )
}

/** "3 of 8 done" with a thin bar, for a group or a book. */
export function ProgressBar({ done, total }: { done: number; total: number }) {
  if (!total) return null
  const pct = Math.round((done / total) * 100)
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-soft">
      <span
        role="progressbar"
        aria-label="Lessons done"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        className="h-1.5 w-20 overflow-hidden rounded-full bg-hover"
      >
        <span className="block h-full rounded-full bg-green-600" style={{ width: `${pct}%` }} />
      </span>
      {done} of {total} done
    </span>
  )
}
