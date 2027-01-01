// SPDX-License-Identifier: GPL-3.0-or-later
// The one plan: yearly or monthly, what it adds to the free account, and the button that
// starts the free week (with the card line under it). Used on /pricing.
import { useState } from 'react'
import {
  BILLING_ENABLED,
  FAIR_USE_NOTE,
  INTERVALS,
  PLAN_FEATURES,
  TRIAL_DAYS,
  per,
  price,
  startCheckout,
  startLabel,
  startNote,
  useLocalPrices,
  yearlySaving,
  type Access,
  type Interval,
} from '../../lib/billing'
import { useAuth } from '../../lib/auth'
import { navigate } from '../../lib/router'

const PRIMARY =
  'w-full rounded-full bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover disabled:opacity-60'

/** `access`: the signed-in reader's, once known. A reader who has had the free week is offered
 * the plan without it. */
export function PlanCard({ access = null }: { access?: Access | null }) {
  const trial = !access?.free_week_used
  const signedIn = useAuth().status === 'signedIn'
  const local = useLocalPrices()
  const [interval, setInterval] = useState<Interval>('year')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = async () => {
    if (!signedIn) return navigate(`/signup?next=${encodeURIComponent('/pricing')}`)
    setBusy(true)
    setError(null)
    try {
      await startCheckout(interval)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-6 shadow-lift sm:p-8">
      <div
        role="radiogroup"
        aria-label="Billing period"
        className="inline-flex rounded-full border border-line bg-sunken p-1"
      >
        {INTERVALS.map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            onClick={() => setInterval(i)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium ${
              interval === i ? 'bg-surface text-ink shadow-lift' : 'text-ink-soft hover:text-ink'
            }`}
          >
            {i === 'year' ? 'Yearly' : 'Monthly'}
            {i === 'year' && (
              <span className="ml-1.5 rounded-full bg-marker px-1.5 py-0.5 text-xs font-semibold text-on-marker">
                save {yearlySaving(local)}%
              </span>
            )}
          </button>
        ))}
      </div>

      <p
        data-testid="plan-price"
        className="mt-6 font-book text-5xl font-semibold tracking-tight text-ink"
      >
        {price(interval, local)}
        <span className="ml-1 font-sans text-base font-normal text-ink-soft">
          / {per(interval)}
        </span>
      </p>
      <p className="mt-1 text-sm text-ink-soft" data-testid="plan-note">
        {interval === 'year' ? `${price('year', local)} billed once a year` : 'Billed monthly'}
        {trial ? `, after ${TRIAL_DAYS} free days.` : '.'} Tax included. Checkout shows the price in
        your currency.
      </p>

      <ul className="mt-6 space-y-2.5">
        {PLAN_FEATURES.map((f) => (
          <li key={f} className="flex gap-3 text-ink">
            <span aria-hidden="true" className="mt-0.5 font-semibold text-primary">
              ✓
            </span>
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-ink-soft" data-testid="fair-use-note">
        {FAIR_USE_NOTE}
      </p>

      <div className="mt-8">
        {BILLING_ENABLED ? (
          <button type="button" className={PRIMARY} disabled={busy} onClick={start}>
            {busy ? 'Opening checkout…' : startLabel(access)}
          </button>
        ) : (
          <button type="button" className={PRIMARY} disabled>
            Coming soon
          </button>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <p className="mt-3 text-center text-sm text-ink-soft" data-testid="plan-card-note">
          {trial
            ? startNote(access, interval, local)
            : `${startNote(access, interval, local)} You keep access until the end of the period you paid for.`}
        </p>
      </div>
    </div>
  )
}
