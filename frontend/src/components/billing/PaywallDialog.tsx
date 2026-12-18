// SPDX-License-Identifier: GPL-3.0-or-later
// The offer that opens when a free account taps something the plan adds (lib/paywall.ts): what
// it unlocks, and the free week's checkout straight from here, with the card line under it.
import { useEffect, useRef, useState } from 'react'
import {
  CARD_NOTE,
  FREE_LESSONS,
  INTERVALS,
  TRIAL_DAYS,
  isLapsed,
  per,
  price,
  startCheckout,
  useAccess,
  useLocalPrices,
  type Interval,
} from '../../lib/billing'
import { closePaywall, usePaywall, type PaywallReason } from '../../lib/paywall'
import { navigate } from '../../lib/router'
import { LockIcon } from './LockBadge'

const PRIMARY =
  'w-full rounded-full bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover disabled:opacity-60'

const TEXT: Record<PaywallReason, { title: string; body: string }> = {
  coach: {
    title: 'The AI coach comes with the free week',
    body: 'Ask why a move works, why your guess doesn’t, or what the author means, and get a summary at the end of each lesson. Explanations are checked against the engine.',
  },
  study: {
    title: 'Study mode comes with the free week',
    body: 'Guess the author’s moves and get feedback on every lesson in your library. Explore and Play vs computer stay free on all of them.',
  },
  plan: {
    title: 'Make lessons from all your books',
    body: 'Turn pages into lessons, study every one with Guess the move, and ask the AI coach why moves work. Opening books, analysis and play stay free.',
  },
  lesson: {
    title: `You’ve made your ${FREE_LESSONS} free lessons`,
    body: 'Keep turning pages from your books into lessons, with Study mode and the AI coach. Opening books, analysis and play stay free.',
  },
}

export function PaywallDialog() {
  const reason = usePaywall()
  const access = useAccess()
  const local = useLocalPrices()
  const dialog = useRef<HTMLDialogElement>(null)
  const [interval, setInterval] = useState<Interval>('year')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = reason !== null

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal?.()
    if (!open && d.open) d.close()
  }, [open])

  const a = access.status === 'ready' ? access.access : null
  const lapsed = !!a && isLapsed(a)
  const pastDue = a?.status === 'past_due'
  const text = reason ? TEXT[reason] : null

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      await startCheckout(interval)
      closePaywall()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const go = (path: string) => {
    closePaywall()
    navigate(path)
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="paywall-title"
      data-testid="paywall"
      onClose={() => {
        setError(null)
        closePaywall()
      }}
      onClick={(e) => e.target === dialog.current && closePaywall()}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-black/40"
    >
      {open && text && (
        <div className="relative p-6 sm:p-7">
          <button
            type="button"
            onClick={closePaywall}
            aria-label="Close"
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-lg text-ink-soft hover:bg-hover"
          >
            ✕
          </button>
          <div
            aria-hidden="true"
            className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-marker text-on-marker"
          >
            <LockIcon className="h-6 w-6" />
          </div>
          <h2 id="paywall-title" className="pr-8 font-book text-2xl font-semibold tracking-tight">
            {lapsed
              ? text.title.replace('comes with the free week', 'comes with the plan')
              : text.title}
          </h2>
          <p className="mt-3 leading-relaxed text-ink-soft">{text.body}</p>

          {pastDue ? (
            <div className="mt-6">
              <button type="button" className={PRIMARY} onClick={() => go('/account')}>
                Update your card
              </button>
              <p className="mt-2 text-center text-sm text-ink-soft">
                Your last payment didn’t go through.
              </p>
            </div>
          ) : (
            <div className="mt-6">
              <div role="radiogroup" aria-label="Billing period" className="grid grid-cols-2 gap-2">
                {INTERVALS.map((i) => (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={interval === i}
                    onClick={() => setInterval(i)}
                    className={`rounded-xl border px-3 py-2 text-left text-sm ${
                      interval === i
                        ? 'border-primary bg-primary/10 text-ink'
                        : 'border-line text-ink-soft hover:bg-hover'
                    }`}
                  >
                    <span className="block font-semibold">
                      {i === 'year' ? 'Yearly' : 'Monthly'}
                    </span>
                    {price(i, local)} / {per(i)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`${PRIMARY} mt-4`}
                disabled={busy}
                onClick={start}
                data-testid="paywall-start"
              >
                {busy ? 'Opening checkout…' : lapsed ? 'Start again' : 'Start your free week'}
              </button>
              <p className="mt-2 text-center text-sm text-ink-soft" data-testid="paywall-card-note">
                {lapsed
                  ? `${price(interval, local)} a ${per(interval)}. Cancel any time.`
                  : `${TRIAL_DAYS} days free, then ${price(interval, local)} a ${per(interval)}. ${CARD_NOTE}`}
              </p>
              {error && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {error}
                </p>
              )}
            </div>
          )}
          <p className="mt-5 border-t border-line-soft pt-4 text-center text-sm text-ink-soft">
            <button
              type="button"
              className="font-medium text-link underline"
              onClick={() => go('/pricing')}
            >
              See what’s free and what’s in the plan
            </button>
          </p>
        </div>
      )}
    </dialog>
  )
}
