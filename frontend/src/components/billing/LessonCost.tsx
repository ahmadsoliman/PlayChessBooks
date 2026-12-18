// SPDX-License-Identifier: GPL-3.0-or-later
// What making a lesson costs a free account, on the buttons that make one ("Turn into a
// lesson", "Read the text too", "Next lesson in the book"): a premium mark with the free
// lessons left, or a lock once they're used (the button then opens the offer,
// lib/paywall.ts). Nothing shows with the plan (the free week included), signed out, or with
// billing off. The database refuses a lesson past the free ones either way.
import { freeLessonsText } from '../../lib/billing'
import type { LessonCost } from '../../hooks/useLessonCost'
import { LockIcon } from './LockBadge'

/** The mark itself, inline at the end of a button's label. `tone` 'onPrimary' for a filled
 * button. */
export function LessonCostMark({
  cost,
  tone = 'plain',
}: {
  cost: LessonCost
  tone?: 'plain' | 'onPrimary'
}) {
  if (cost.locked)
    return (
      <span
        data-testid="lesson-lock"
        className={`ml-1.5 inline-grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full align-[-3px] ${
          tone === 'onPrimary' ? 'bg-on-primary/20' : 'border border-line bg-surface text-ink-soft'
        }`}
      >
        <LockIcon />
        <span className="sr-only"> (comes with the free week)</span>
      </span>
    )
  if (cost.left === null || cost.left <= 0) return null
  return (
    <span
      data-testid="free-lessons-mark"
      title={`Uses one of your ${freeLessonsText(cost.left)} left`}
      className="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-full bg-marker px-1.5 py-px align-[1px] text-[11px] leading-4 font-semibold whitespace-nowrap text-on-marker"
    >
      <CrownIcon />
      <span aria-hidden="true">{cost.left} free left</span>
      <span className="sr-only">(uses one of your {freeLessonsText(cost.left)} left)</span>
    </span>
  )
}

function CrownIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-[11px] w-[11px]" fill="currentColor">
      <path d="M2 5l3.2 2.6L8 3l2.8 4.6L14 5l-1.2 7H3.2z" />
    </svg>
  )
}
