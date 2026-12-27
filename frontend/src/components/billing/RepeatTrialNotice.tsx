// SPDX-License-Identifier: GPL-3.0-or-later
// For an account where a second free week was started (an old page, two tabs): it doesn't open
// the plan, but Paddle will charge when it ends. Says so, and cancels it. On the library and
// the account page (docs/billing.md, "One free week").
import { useState } from 'react'
import { cancelRepeatTrial, repeatTrialText, useAccess, useLocalPrices } from '../../lib/billing'

export function RepeatTrialNotice({ className = '' }: { className?: string }) {
  const access = useAccess()
  const local = useLocalPrices()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const a = access.status === 'ready' ? access.access : null
  if (!a?.repeat_trial_ends_at) return null
  const cancel = async () => {
    setBusy(true)
    setError(null)
    try {
      await cancelRepeatTrial()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section
      aria-label="Second free week"
      data-testid="repeat-trial"
      className={`rounded-xl border border-line bg-sunken p-4 text-sm ${className}`}
    >
      <p className="text-ink-soft">
        <strong className="text-ink">
          You’ve already had your free week, so the second one doesn’t open the plan.
        </strong>{' '}
        {repeatTrialText(a, local)}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void cancel()}
        className="mt-3 rounded-full border border-line bg-surface px-4 py-2 font-medium text-ink hover:bg-hover disabled:opacity-60"
      >
        {busy ? 'Cancelling…' : 'Cancel it and pay nothing'}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
    </section>
  )
}
