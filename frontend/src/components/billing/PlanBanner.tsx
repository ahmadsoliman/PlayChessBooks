// SPDX-License-Identifier: GPL-3.0-or-later
// On the library, for an account without the plan: what is free, how many free lessons are
// left, and once they're used (or a plan has ended) the free week one tap away.
import {
  CARD_NOTE,
  FREE_LESSONS,
  freeLessonsText,
  isLapsed,
  RETURNING_NOTE,
  startLabel,
} from '../../lib/billing'
import { openPaywall, useLocks } from '../../lib/paywall'
import { Link } from '../TopBar'

export function PlanBanner() {
  const { access, freeLeft } = useLocks()
  if (!access || freeLeft === null) return null
  const lapsed = isLapsed(access)
  const used = freeLeft <= 0
  return (
    <section
      aria-label="Your free account"
      data-testid="plan-banner"
      className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm"
    >
      <p className="min-w-0 flex-1 basis-72 text-ink-soft">
        {lapsed ? (
          <>
            <strong className="text-ink">Your plan has ended.</strong> Your lessons and books are
            safe, and PDFs, Explore, Play vs computer and Set up stay free.{' '}
            {used ? '' : `You can still make ${freeLessonsText(freeLeft)}. `}Start again to make
            lessons, study them all and use the AI coach.
          </>
        ) : used ? (
          <>
            <strong className="text-ink">You’ve made your {FREE_LESSONS} free lessons.</strong>{' '}
            {startLabel(access)} to keep turning pages into lessons, study them all with Guess the
            move and ask the AI coach. PDFs, Explore, Play vs computer and Set up stay free.
          </>
        ) : (
          <>
            <strong className="text-ink">
              You have {freeLessonsText(freeLeft)} to make, with Study mode.
            </strong>{' '}
            Try it on a page from your own book. Opening PDFs, Explore, Play vs computer and Set up
            are free, always.{' '}
            <Link to="/pricing" className="text-link underline">
              What the plan adds
            </Link>
          </>
        )}
      </p>
      {(used || lapsed) && (
        <div className="flex flex-col items-start gap-1">
          <button
            type="button"
            onClick={() => openPaywall(used ? 'lesson' : 'plan')}
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            {startLabel(access)}
          </button>
          {access.status !== 'past_due' && (
            <span className="text-xs text-ink-faint">
              {access.free_week_used ? RETURNING_NOTE : CARD_NOTE}
            </span>
          )}
        </div>
      )}
    </section>
  )
}
