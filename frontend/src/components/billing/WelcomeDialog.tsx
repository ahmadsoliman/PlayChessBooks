// SPDX-License-Identifier: GPL-3.0-or-later
// The thank-you after a finished checkout: opens over the library once the plan has arrived
// from Paddle's webhook, says what the plan is and when the free week ends, and offers the two
// ways to start.
import { useEffect, useRef } from 'react'
import {
  closeWelcome,
  longDate,
  per,
  price,
  repeatTrialText,
  useAccess,
  useLocalPrices,
  useWelcome,
  type Access,
  type LocalPrices,
} from '../../lib/billing'
import { navigate } from '../../lib/router'

const PRIMARY =
  'rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover'
const SECONDARY =
  'rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-ink hover:border-ink-soft'

function summary(a: Access | null, local: LocalPrices | null): { title: string; body: string } {
  if (!a || (a.status !== 'trialing' && a.status !== 'active')) {
    return {
      title: 'Thank you for subscribing',
      body: 'Your payment went through. Your plan can take a minute to appear: if lessons or the coach still show a lock, reload the page.',
    }
  }
  const interval = a.interval ?? 'month'
  if (a.status === 'trialing' && a.trial_ends_at) {
    return {
      title: 'Your free week has started',
      body: `Everything is open until ${longDate(a.trial_ends_at)}, then ${price(interval, local)} a ${per(interval)}. Cancel before then in Account settings and you pay nothing.`,
    }
  }
  return {
    title: 'Welcome back',
    body: `Your ${interval === 'year' ? 'yearly' : 'monthly'} plan is active${a.current_period_end ? ` until ${longDate(a.current_period_end)}, and renews by itself` : ''}. Thank you for supporting PlayChessBooks.`,
  }
}

export function WelcomeDialog() {
  const welcome = useWelcome()
  const access = useAccess()
  const dialog = useRef<HTMLDialogElement>(null)
  const open = welcome?.status === 'ready'

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  const go = (path: string) => {
    closeWelcome()
    navigate(path)
  }
  const a =
    welcome?.status === 'ready' && welcome.confirmed && access.status === 'ready'
      ? access.access
      : null
  const local = useLocalPrices()
  // The checkout started a second free week: no plan, and a charge to come.
  const repeat =
    welcome?.status === 'ready' && welcome.repeat && access.status === 'ready'
      ? access.access
      : null
  const { title, body } = repeat
    ? {
        title: 'You’ve already had your free week',
        body: `So this second one doesn’t open the plan. ${repeatTrialText(repeat, local)}`,
      }
    : summary(a, local)

  return (
    <dialog
      ref={dialog}
      aria-labelledby="welcome-title"
      onClose={closeWelcome}
      onClick={(e) => e.target === dialog.current && closeWelcome()}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-black/40"
    >
      {open && (
        <div className="relative p-6 sm:p-7">
          <button
            type="button"
            onClick={closeWelcome}
            aria-label="Close"
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-lg text-ink-soft hover:bg-hover"
          >
            ✕
          </button>
          <div
            aria-hidden="true"
            className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-marker font-book text-3xl text-on-marker"
          >
            ♔
          </div>
          <h2 id="welcome-title" className="font-book text-2xl font-semibold tracking-tight">
            {title}
          </h2>
          <p className="mt-3 leading-relaxed text-ink-soft">{body}</p>
          {repeat ? (
            <button type="button" className={`${PRIMARY} mt-5`} onClick={() => go('/account')}>
              Cancel it on your account page
            </button>
          ) : (
            <>
              <p className="mt-5 text-sm font-medium text-ink">Start with a book you own:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={PRIMARY} onClick={() => go('/book')}>
                  Open a PDF book
                </button>
                <button type="button" className={SECONDARY} onClick={() => go('/import')}>
                  Upload a book page
                </button>
              </div>
            </>
          )}
          <p className="mt-5 border-t border-line-soft pt-4 text-sm text-ink-soft">
            Your plan, receipts and card are in{' '}
            <button
              type="button"
              className="font-medium text-link underline"
              onClick={() => go('/account')}
            >
              Account settings
            </button>
            .
          </p>
        </div>
      )}
    </dialog>
  )
}
